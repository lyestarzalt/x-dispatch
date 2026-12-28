/**
 * Where an aircraft seen online is between two position reports. The networks publish a
 * position every 15 seconds or so; between two of them the aircraft is carried on along its
 * heading at its ground speed, as a pilot client does, so it glides in place of jumping.
 */
import { calculateBearing, destinationPoint, haversineDistance } from '@/lib/utils/geomath';
import { normalize360, signedAngleDelta } from '@/lib/utils/math';
import { KNOTS_PER_MPS } from '@/lib/utils/units/constants';
import type {
  Degrees,
  Knots,
  Meters,
  MetersPerSecond,
  Milliseconds,
  TrueDegrees,
} from '@/types/units';

/** One position report, with the moment it reached this app. */
export interface AircraftReport {
  latitude: Degrees;
  longitude: Degrees;
  heading: TrueDegrees;
  groundspeedKts: Knots;
  atMs: Milliseconds;
}

/** The way an aircraft is carried between reports. */
export interface AircraftMotion {
  track: TrueDegrees;
  speedMps: MetersPerSecond;
}

/** An aircraft is carried no further than this past a report: a feed that stalls stops it. */
export const GLIDE_MAX_MS: Milliseconds = 30_000;
/** Under this an aircraft is standing; its reported speed is noise. */
const STANDING_BELOW_KT: Knots = 1;
/** A move shorter than this between two reports says nothing about direction. */
const MOVED_M: Meters = 3;

/** Whether two reports say the same thing, as two polls of a feed not yet refreshed do. */
export function sameReport(a: AircraftReport, b: AircraftReport): boolean {
  return (
    a.latitude === b.latitude &&
    a.longitude === b.longitude &&
    a.heading === b.heading &&
    a.groundspeedKts === b.groundspeedKts
  );
}

/**
 * How an aircraft moves from its latest report on: along its heading at its ground speed, or
 * tail first when the report before shows it moved backwards (a pushback).
 */
export function motionOf(previous: AircraftReport | null, now: AircraftReport): AircraftMotion {
  if (now.groundspeedKts < STANDING_BELOW_KT) return { track: now.heading, speedMps: 0 };
  const speedMps = now.groundspeedKts / KNOTS_PER_MPS;
  if (
    previous &&
    haversineDistance(previous.latitude, previous.longitude, now.latitude, now.longitude) >= MOVED_M
  ) {
    const moved = calculateBearing(
      previous.latitude,
      previous.longitude,
      now.latitude,
      now.longitude
    );
    if (Math.abs(signedAngleDelta(now.heading, moved)) > 90) {
      return { track: normalize360(now.heading + 180), speedMps };
    }
  }
  return { track: now.heading, speedMps };
}

/** Where the aircraft is taken to be at a moment after its report. */
export function glidedPosition(
  report: AircraftReport,
  motion: AircraftMotion,
  atMs: Milliseconds
): { latitude: Degrees; longitude: Degrees } {
  const seconds = Math.max(0, Math.min(atMs - report.atMs, GLIDE_MAX_MS)) / 1000;
  if (motion.speedMps === 0 || seconds === 0) {
    return { latitude: report.latitude, longitude: report.longitude };
  }
  const [longitude, latitude] = destinationPoint(
    report.latitude,
    report.longitude,
    motion.speedMps * seconds,
    motion.track
  );
  return { latitude, longitude };
}
