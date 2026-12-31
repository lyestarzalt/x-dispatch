/**
 * The view from the open airport's control tower: the camera flies to the cab and stays there.
 * A drag turns the head and the wheel works as binoculars; the map's own gestures, which would
 * move the camera away, are off meanwhile. Escape ends it and the map goes back to the view it
 * had. Given an aircraft to watch (`aimTowerView`), the head follows it until a drag takes
 * the view back.
 *
 * The map's camera stays an ordinary one that looks at the ground (`towerViewPose`), as in the
 * close view of an aircraft (`aircraftView.ts`, which says why).
 */
import * as maplibregl from 'maplibre-gl';
import { isMapSeen } from '@/lib/map/mapSeen';
import {
  TOWER_FOV_RANGE,
  TOWER_PITCH,
  TOWER_PITCH_RANGE,
  towerViewPose,
} from '@/lib/towerView/towerView';
import { calculateBearing, haversineDistance } from '@/lib/utils/geomath';
import { toDegrees } from '@/lib/utils/geomath/sphere';
import { clamp, signedAngleDelta } from '@/lib/utils/math';
import type { Degrees, Meters, Milliseconds, TrueDegrees } from '@/types/units';
import { MAP_GESTURES, stopAircraftView } from './aircraftView';

const FLY_IN_MS: Milliseconds = 2500;
const VIEW_PIXEL_RATIO = 1;
const FLY_BACK_MS: Milliseconds = 1500;
/** A drag across a 1,200 px map turns the head through 120 degrees at the map's own lens. */
const TURN_DEG_PER_PX = 0.1;
const TILT_DEG_PER_PX = 0.06;
/** A wheel notch (100 units) narrows or opens the view by 10%. */
const WHEEL_STEP = 0.001;

/** Where the tower's eye is. */
export interface TowerViewpoint {
  latitude: Degrees;
  longitude: Degrees;
  /** Above the ground under the tower. */
  eyeM: Meters;
  /** The way the view opens: towards the middle of the airport. */
  bearing: TrueDegrees;
}

/** Where the thing to watch is at a moment; null once it is gone. */
export type TowerAim = (atMs: Milliseconds) => {
  latitude: Degrees;
  longitude: Degrees;
  /** Above the ground under the tower. */
  heightM: Meters;
} | null;

/** Each frame the head turns this share of the way to what it follows: no jump when it starts. */
const FOLLOW_SHARE = 0.18;
/** The view kept clear around a followed aircraft the camera cannot tilt up to. */
const FOLLOW_MARGIN: Degrees = 3;

interface Viewing {
  stop: () => void;
  aim: (aim: TowerAim | null, onLost?: () => void) => void;
}

const viewing = new WeakMap<maplibregl.Map, Viewing>();

/** Ends the view from the tower. Nothing to do when none is running. */
export function stopTowerView(map: maplibregl.Map): void {
  viewing.get(map)?.stop();
}

/**
 * Has the tower's head follow something, or stop following (null). `onLost` hears when the
 * pilot takes the view back with a drag or the thing is gone. Nothing happens outside the view
 * from the tower.
 */
export function aimTowerView(map: maplibregl.Map, aim: TowerAim | null, onLost?: () => void): void {
  viewing.get(map)?.aim(aim, onLost);
}

/**
 * Flies to the tower and looks out from it until Escape or `stopTowerView`. `onStop` hears
 * when it has ended.
 */
export function viewFromTower(
  map: maplibregl.Map,
  tower: TowerViewpoint,
  onStop?: () => void
): void {
  stopTowerView(map);
  stopAircraftView(map);
  let on = true;
  let frame: number | null = null;
  let dragFrom: { x: number; y: number } | null = null;
  let following: { aim: TowerAim; onLost?: () => void } | null = null;
  let followFrame: number | null = null;
  /** The flight to the tower has ended: until then the camera is the flight's. */
  let arrived = false;
  const onArrive = () => {
    arrived = true;
  };
  let bearing = tower.bearing;
  let pitch = TOWER_PITCH;
  const before = {
    center: map.getCenter(),
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
    maxPitch: map.getMaxPitch(),
    fieldOfView: map.getVerticalFieldOfView(),
    pixelRatio: map.getPixelRatio(),
  };
  let fieldOfView: Degrees = before.fieldOfView;
  const at: [number, number] = [tower.longitude, tower.latitude];
  const foot = maplibregl.MercatorCoordinate.fromLngLat(at, 0);
  const metre = foot.meterInMercatorCoordinateUnits();

  const pose = () => {
    const lookingFrom = (eyeM: Meters) => {
      const view = towerViewPose(
        foot,
        eyeM * metre,
        bearing,
        pitch,
        map.getContainer().clientHeight,
        fieldOfView
      );
      const center = new maplibregl.MercatorCoordinate(view.center.x, view.center.y, 0).toLngLat();
      return { center, zoom: view.zoom, bearing, pitch };
    };
    const level = lookingFrom(tower.eyeM);
    const footM = map.queryTerrainElevation(at);
    const thereM = map.queryTerrainElevation(level.center);
    if (footM === null || thereM === null || footM === thereM) return level;
    // With 3D terrain the camera looks at ground higher or lower than the tower's foot.
    return lookingFrom(Math.max(1, tower.eyeM + footM - thereM));
  };

  const lose = () => {
    const lost = following;
    following = null;
    if (followFrame !== null) cancelAnimationFrame(followFrame);
    followFrame = null;
    lost?.onLost?.();
  };
  /** Turns the head a step towards what it follows, every frame while it follows. */
  const follow = () => {
    followFrame = null;
    if (!on || !following || !map.getStyle()) return;
    followFrame = requestAnimationFrame(follow);
    // Still flying in, or nobody looking.
    if (!isMapSeen() || !arrived) return;
    const there = following.aim(Date.now());
    if (!there) return lose();
    const awayM = haversineDistance(
      tower.latitude,
      tower.longitude,
      there.latitude,
      there.longitude
    );
    const towards = calculateBearing(
      tower.latitude,
      tower.longitude,
      there.latitude,
      there.longitude
    );
    // 90 is level: under it the head looks down, and an aircraft in the air is above it.
    const level = 90 + toDegrees(Math.atan2(there.heightM - tower.eyeM, Math.max(awayM, 1)));
    const tilt = clamp(level, ...TOWER_PITCH_RANGE);
    bearing += signedAngleDelta(bearing, towards) * FOLLOW_SHARE;
    pitch += (tilt - pitch) * FOLLOW_SHARE;
    // What the camera cannot tilt up to stays in the view by opening the lens.
    const open = 2 * (level - tilt + FOLLOW_MARGIN);
    if (level > tilt && fieldOfView < open) {
      fieldOfView = clamp(open, ...TOWER_FOV_RANGE);
    }
    if (map.getVerticalFieldOfView() !== fieldOfView) map.setVerticalFieldOfView(fieldOfView);
    map.jumpTo(pose());
  };

  /** The pilot moved the view: the camera follows on the next frame. */
  const answer = () => {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      if (!on || !map.getStyle()) return;
      if (map.getVerticalFieldOfView() !== fieldOfView) map.setVerticalFieldOfView(fieldOfView);
      map.jumpTo(pose());
    });
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    fieldOfView = clamp(fieldOfView * Math.exp(e.deltaY * WHEEL_STEP), ...TOWER_FOV_RANGE);
    answer();
  };
  const onPointerDown = (e: PointerEvent) => {
    dragFrom = { x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragFrom) return;
    // The pilot looks elsewhere: the head is theirs again.
    if (following) lose();
    // Through binoculars the same drag turns the head less.
    const lens = fieldOfView / before.fieldOfView;
    // The scene is dragged, so the head turns the other way.
    bearing -= (e.clientX - dragFrom.x) * TURN_DEG_PER_PX * lens;
    pitch = clamp(pitch + (e.clientY - dragFrom.y) * TILT_DEG_PER_PX * lens, ...TOWER_PITCH_RANGE);
    dragFrom = { x: e.clientX, y: e.clientY };
    answer();
  };
  const onPointerUp = () => {
    dragFrom = null;
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') stop();
  };

  const canvas = map.getCanvasContainer();
  const gestures = MAP_GESTURES.filter((name) => map[name].isEnabled());
  for (const name of gestures) map[name].disable();
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('keydown', onKey);

  const stop = () => {
    if (!on) return;
    on = false;
    viewing.delete(map);
    if (frame !== null) cancelAnimationFrame(frame);
    map.off('moveend', onArrive);
    lose();
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('keydown', onKey);
    if (map.getStyle()) {
      if (map.isMoving()) map.stop();
      for (const name of gestures) map[name].enable();
      map.setVerticalFieldOfView(before.fieldOfView);
      map.setPixelRatio(before.pixelRatio);
      // Back down to a tilt the map allows before its limit returns, or the limit would snap it.
      map.jumpTo({ pitch: Math.min(map.getPitch(), before.maxPitch) });
      map.setMaxPitch(before.maxPitch);
      map.flyTo({
        center: before.center,
        zoom: before.zoom,
        bearing: before.bearing,
        pitch: before.pitch,
        duration: FLY_BACK_MS,
      });
    }
    onStop?.();
  };
  viewing.set(map, {
    stop,
    aim: (aim, onLost) => {
      // The one followed before is let go without a word: its owner asked for this.
      following = null;
      if (followFrame !== null) cancelAnimationFrame(followFrame);
      followFrame = null;
      if (!aim || !on) return;
      following = { aim, onLost };
      followFrame = requestAnimationFrame(follow);
    },
  });

  // The level view fills every pixel several times over, out to the horizon: on a dense
  // screen it is drawn at one pixel per point, which halves the work or better.
  map.setPixelRatio(Math.min(before.pixelRatio, VIEW_PIXEL_RATIO));
  map.setMaxPitch(TOWER_PITCH_RANGE[1]);
  map.once('moveend', onArrive);
  map.flyTo({ ...pose(), duration: FLY_IN_MS });
}
