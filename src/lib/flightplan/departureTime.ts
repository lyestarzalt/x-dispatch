/**
 * The planned takeoff time: reading a typed clock time, placing it on the next day it can
 * still happen, and the moment each stretch of the route is flown.
 */
import tzLookup from 'tz-lookup';
import type { Milliseconds, Minutes } from '@/types/units';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** The time zone at a place; UTC where the lookup has none. */
export function timeZoneAt(latitude: number, longitude: number): string {
  try {
    return tzLookup(latitude, longitude);
  } catch {
    return 'UTC';
  }
}

/** "1430", "14:30" or "930" as hours and minutes on a 24-hour clock; null when it is not one. */
export function parseClockTime(text: string): { hours: number; minutes: number } | null {
  const match = /^(\d{1,2}):?(\d{2})$/.exec(text.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours > 23 || minutes > 59 ? null : { hours, minutes };
}

/** The clock time in a zone, hours and minutes, at a moment. */
export function clockInZone(
  ms: Milliseconds,
  timeZone: string
): { hours: number; minutes: number } {
  const text = new Date(ms).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
    hour12: false,
  });
  const [h, m] = text.split(':').map(Number);
  return { hours: (h ?? 0) % 24, minutes: m ?? 0 };
}

/**
 * The next moment, from `nowMs` on, at which a zone's clock reads the time given: later
 * today, or tomorrow when that time has passed. The current minute counts as not passed.
 */
export function nextClockTime(
  nowMs: Milliseconds,
  timeZone: string,
  hours: number,
  minutes: number
): Milliseconds {
  const nowMinute = Math.floor(nowMs / MINUTE_MS) * MINUTE_MS;
  const now = clockInZone(nowMinute, timeZone);
  const ahead = (hours - now.hours) * 60 + (minutes - now.minutes);
  // A change of clocks in between moves the result by the hour changed; planning does not mind.
  return nowMinute + ahead * MINUTE_MS + (ahead < 0 ? DAY_MS : 0);
}

/** A stored takeoff time while it is still ahead (or this minute); null once it has passed. */
export function upcomingTakeoff(
  storedMs: Milliseconds | null,
  nowMs: Milliseconds
): Milliseconds | null {
  if (storedMs === null) return null;
  return storedMs >= Math.floor(nowMs / MINUTE_MS) * MINUTE_MS ? storedMs : null;
}

/**
 * When each of `count` points spread evenly along the route is reached, for a flight that
 * takes off at `takeoffMs` and lasts `tripMinutes`.
 */
export function timesAlongRoute(
  takeoffMs: Milliseconds,
  tripMinutes: Minutes,
  count: number
): Milliseconds[] {
  return Array.from({ length: count }, (_, k) =>
    Math.round(takeoffMs + (count > 1 ? k / (count - 1) : 0) * tripMinutes * MINUTE_MS)
  );
}
