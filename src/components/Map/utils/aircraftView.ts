/**
 * The close view of one aircraft on the map: the camera flies to it, looks at it from the side
 * and circles it slowly, moving along with it, until the pilot ends it. Meanwhile the wheel and
 * a drag move the camera about the aircraft in place of moving the map.
 *
 * The map's camera stays an ordinary one that looks at the ground (`aircraftViewPose`).
 * Lifting the map's centre to the aircraft (`setCenterClampedToGround(false)`) froze the map
 * at altitude: MapLibre 6.22 then asks for zoom 17 tiles over all the ground in view.
 */
import * as maplibregl from 'maplibre-gl';
import { isMapSeen } from '@/lib/map/mapSeen';
import {
  type AircraftMotion,
  type AircraftReport,
  glidedPosition,
} from '@/lib/trafficModels/glide';
import { aircraftViewPose } from '@/lib/trafficModels/viewPose';
import type { Degrees, Meters, Milliseconds } from '@/types/units';

/** How far the camera stays from the aircraft: an airliner fills a fifth of the view. */
const VIEW_DISTANCE_M: Meters = 400;
const VIEW_PITCH: Degrees = 60;
const FLY_IN_MS: Milliseconds = 2500;
/** A full circle in 90 seconds. */
const ORBIT_DEG_PER_S = 4;
/**
 * The circle is flown in short straight stretches, each started before the last has ended so
 * the camera never rests. Around an aircraft at altitude the point the camera looks at is
 * 20 km off, so the stretches are shorter there: over half a second of turn a straight one
 * strays 3 m from the circle.
 */
const STRETCH_MS: Milliseconds = 1000;
const STRETCH_ALOFT_MS: Milliseconds = 500;
const STRETCH_OVERLAP_MS: Milliseconds = 150;
/** While the pilot turns the view or moves closer, the camera answers within a tenth of a second. */
const STRETCH_HELD_MS: Milliseconds = 100;
const HELD_FOR_MS: Milliseconds = 300;
/** Every stretch carries this name, so each takes over from the last with no stop between. */
const EASE_ID = 'aircraft-view';
/** How close and how far the wheel takes the camera. */
const NEAREST_M: Meters = 60;
const FARTHEST_M: Meters = 5000;
/** A wheel notch (100 units) moves the camera 16% closer or further. */
const WHEEL_STEP = 0.0015;
/** A drag across a 1,200 px map turns the view once round. */
const TURN_DEG_PER_PX = 0.3;
const TILT_DEG_PER_PX = 0.2;
/** Never quite level: the ground point the camera looks at would be at the horizon. */
const FLATTEST_PITCH: Degrees = 80;
/** The map's own gestures, which the view replaces with its own while it runs. */
export const MAP_GESTURES = [
  'scrollZoom',
  'dragPan',
  'dragRotate',
  'touchZoomRotate',
  'touchPitch',
  'doubleClickZoom',
  'boxZoom',
  'keyboard',
] as const;

/** The aircraft to view: where it was last reported and how it moves on from there. */
export interface AircraftViewTarget {
  report: AircraftReport;
  motion: AircraftMotion;
  /** Above sea level; null for one on the ground. */
  altitudeM: Meters | null;
  /**
   * Where the aircraft is drawn at a moment, in the map's world units, when it is drawn in
   * 3D: that slides after a new report, and the camera has to stay on what is on screen.
   */
  drawnAt?: (atMs: Milliseconds) => { x: number; y: number; z: number } | null;
}

interface Viewing {
  target: AircraftViewTarget;
  stop: () => void;
}

const viewing = new WeakMap<maplibregl.Map, Viewing>();

/** Ends the close view, leaving the camera where it is. Nothing to do when none is running. */
export function stopAircraftView(map: maplibregl.Map): void {
  viewing.get(map)?.stop();
}

/** A newer report of the aircraft being viewed: the camera goes on from it. */
export function updateAircraftView(map: maplibregl.Map, target: AircraftViewTarget): void {
  const held = viewing.get(map);
  if (held) held.target = target;
}

/**
 * Flies to an aircraft, on the ground or in the air, and circles it. While it runs the wheel
 * moves the camera closer or further and a drag turns and tilts the view; Escape ends it, and
 * so does `stopAircraftView`. `onStop` hears when it has ended or another view has taken over.
 */
export function viewAircraft(
  map: maplibregl.Map,
  target: AircraftViewTarget,
  onStop?: () => void
): void {
  stopAircraftView(map);
  let on = true;
  let next: ReturnType<typeof setTimeout> | null = null;
  let frame: number | null = null;
  let arrived = false;
  let heldAtMs = 0;
  let dragFrom: { x: number; y: number } | null = null;
  // With motion reduced the map jumps in place of easing, and a circle would be a strobe.
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const steepest = Math.min(FLATTEST_PITCH, map.getMaxPitch());
  let distanceM: Meters = VIEW_DISTANCE_M;
  let pitch: Degrees = Math.min(VIEW_PITCH, steepest);
  /** The bearing at `turnedAtMs`; the circle goes on from there. */
  let bearingThen = map.getBearing();
  let turnedAtMs = Date.now();
  const turnRate = still ? 0 : ORBIT_DEG_PER_S;
  const bearingAt = (atMs: number) => bearingThen + (turnRate * (atMs - turnedAtMs)) / 1000;

  /** The camera `aheadMs` from now: on the aircraft where it will be, a little further round. */
  const poseIn = (aheadMs: Milliseconds) => {
    const { report, motion, altitudeM, drawnAt } = held.target;
    const atMs = Date.now() + aheadMs;
    const reported = glidedPosition(report, motion, atMs);
    const at =
      drawnAt?.(atMs) ??
      maplibregl.MercatorCoordinate.fromLngLat(
        [reported.longitude, reported.latitude],
        altitudeM ?? 0
      );
    const metre = maplibregl.MercatorCoordinate.fromLngLat(
      [reported.longitude, reported.latitude],
      0
    ).meterInMercatorCoordinateUnits();
    const bearing = bearingAt(atMs);
    const lookingFrom = (groundM: Meters) => {
      const view = aircraftViewPose(
        at,
        // One on the ground stands on the point the camera looks at.
        altitudeM === null ? 0 : at.z - groundM * metre,
        distanceM * metre,
        bearing,
        pitch,
        map.getContainer().clientHeight,
        map.getVerticalFieldOfView()
      );
      const center = new maplibregl.MercatorCoordinate(view.center.x, view.center.y, 0).toLngLat();
      return { center, zoom: view.zoom, bearing, pitch };
    };
    const overSea = lookingFrom(0);
    if (altitudeM === null) return overSea;
    // With 3D terrain the camera looks at the hill, not at sea level under it.
    const groundM = map.queryTerrainElevation(overSea.center) ?? 0;
    return groundM === 0 ? overSea : lookingFrom(groundM);
  };

  const stretch = () => {
    if (next !== null) clearTimeout(next);
    next = null;
    if (!on || !map.getStyle()) return;
    const beingHeld = Date.now() - heldAtMs < HELD_FOR_MS;
    const every = beingHeld
      ? STRETCH_HELD_MS
      : held.target.altitudeM === null
        ? STRETCH_MS
        : STRETCH_ALOFT_MS;
    next = setTimeout(stretch, every);
    if (!isMapSeen() || (still && !beingHeld)) return;
    const ms = every + (beingHeld ? 0 : STRETCH_OVERLAP_MS);
    map.easeTo({ ...poseIn(ms), duration: ms, easing: (t) => t, easeId: EASE_ID });
  };
  // A camera call from inside `moveend` cancels a callback of the move that is ending.
  const onArrive = () => {
    if (!on || arrived) return;
    arrived = true;
    next = setTimeout(stretch, 0);
  };

  /** The pilot moved the view: the camera answers on the next frame, not the next stretch. */
  const answer = () => {
    heldAtMs = Date.now();
    if (!arrived || frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      stretch();
    });
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    distanceM = Math.min(
      FARTHEST_M,
      Math.max(NEAREST_M, distanceM * Math.exp(e.deltaY * WHEEL_STEP))
    );
    answer();
  };
  const onPointerDown = (e: PointerEvent) => {
    dragFrom = { x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragFrom) return;
    const now = Date.now();
    bearingThen = bearingAt(now) + (e.clientX - dragFrom.x) * TURN_DEG_PER_PX;
    turnedAtMs = now;
    pitch = Math.min(steepest, Math.max(0, pitch - (e.clientY - dragFrom.y) * TILT_DEG_PER_PX));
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
    if (next !== null) clearTimeout(next);
    if (frame !== null) cancelAnimationFrame(frame);
    map.off('moveend', onArrive);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('keydown', onKey);
    if (map.getStyle()) {
      if (map.isMoving()) map.stop();
      for (const name of gestures) map[name].enable();
    }
    onStop?.();
  };
  const held: Viewing = { target, stop };
  viewing.set(map, held);
  map.once('moveend', onArrive);

  map.flyTo({ ...poseIn(FLY_IN_MS), duration: FLY_IN_MS });
}
