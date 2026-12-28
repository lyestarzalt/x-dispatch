/**
 * The close view of one aircraft on the map: the camera flies to it, looks at it from the side
 * and circles it slowly, moving along with it, until the pilot touches the map.
 */
import type * as maplibregl from 'maplibre-gl';
import { isMapSeen } from '@/lib/map/mapSeen';
import {
  type AircraftMotion,
  type AircraftReport,
  glidedPosition,
} from '@/lib/trafficModels/glide';
import { type AircraftViewPose, aircraftViewPose } from '@/lib/trafficModels/viewPose';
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
 * 20 km off; over one second of turn a straight stretch strays 12 m from that circle.
 */
const STRETCH_MS: Milliseconds = 1000;
const STRETCH_OVERLAP_MS: Milliseconds = 150;
/** What the pilot does to take the map back. */
const TOUCHES = ['mousedown', 'touchstart', 'wheel'] as const;

/** The aircraft to view: where it was last reported and how it moves on from there. */
export interface AircraftViewTarget {
  report: AircraftReport;
  motion: AircraftMotion;
  /** Above sea level; null for one on the ground. */
  altitudeM: Meters | null;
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

/** Flies to an aircraft, on the ground or in the air, and circles it. */
export function viewAircraft(map: maplibregl.Map, target: AircraftViewTarget): void {
  stopAircraftView(map);
  let on = true;
  let stretches: ReturnType<typeof setInterval> | null = null;
  // With motion reduced the map jumps in place of easing, and a circle would be a strobe.
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const startedAtMs = Date.now();
  const startBearing = map.getBearing();
  const pitch = Math.min(VIEW_PITCH, map.getMaxPitch());

  /** The camera `aheadMs` from now: on the aircraft where it will be, a little further round. */
  const poseIn = (aheadMs: Milliseconds): AircraftViewPose => {
    const { report, motion, altitudeM } = held.target;
    const atMs = Date.now() + aheadMs;
    const aircraft = glidedPosition(report, motion, atMs);
    const groundM = map.queryTerrainElevation([aircraft.longitude, aircraft.latitude]) ?? 0;
    return aircraftViewPose(
      aircraft,
      altitudeM === null ? 0 : altitudeM - groundM,
      VIEW_DISTANCE_M,
      startBearing + (still ? 0 : (ORBIT_DEG_PER_S * (atMs - startedAtMs)) / 1000),
      pitch,
      map.getContainer().clientHeight,
      map.getVerticalFieldOfView()
    );
  };
  const stretch = () => {
    if (!on || !map.getStyle() || !isMapSeen()) return;
    const ms = STRETCH_MS + STRETCH_OVERLAP_MS;
    map.easeTo({ ...poseIn(ms), duration: ms, easing: (t) => t });
  };
  const onArrive = () => {
    if (!on || still) return;
    // A camera call from inside `moveend` cancels a callback of the move that is ending.
    setTimeout(() => {
      if (!on) return;
      stretch();
      stretches = setInterval(stretch, STRETCH_MS);
    }, 0);
  };
  const stop = () => {
    if (!on) return;
    on = false;
    viewing.delete(map);
    if (stretches) clearInterval(stretches);
    map.off('moveend', onArrive);
    for (const touch of TOUCHES) map.off(touch, stop);
    if (map.getStyle() && map.isMoving()) map.stop();
  };
  const held: Viewing = { target, stop };
  viewing.set(map, held);
  map.once('moveend', onArrive);
  for (const touch of TOUCHES) map.on(touch, stop);

  map.flyTo({ ...poseIn(FLY_IN_MS), duration: FLY_IN_MS });
}
