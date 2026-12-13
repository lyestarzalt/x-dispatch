import { useEffect, useMemo, useState } from 'react';
import {
  clockInZone,
  nextClockTime,
  timeZoneAt,
  upcomingTakeoff,
} from '@/lib/flightplan/departureTime';
import { useLaunchStore } from '@/stores/launchStore';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import type { Milliseconds } from '@/types/units';

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

function minuteNow(): Milliseconds {
  return Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
}

export interface PlanTakeoff {
  /** The current minute, ticking. */
  nowMs: Milliseconds;
  /** When the plan takes off: the time the pilot set, else what Flight setup would fly. */
  takeoffMs: Milliseconds;
  /** True when the pilot set the time. */
  isSet: boolean;
  /** Time zone of the departure airport. */
  departureZone: string;
  /** A clock time in a zone, on the next day it can still happen. */
  setClock: (timeZone: string, hours: number, minutes: number) => void;
  /** An exact moment; null goes back to following Flight setup. */
  setTakeoff: (ms: Milliseconds | null) => void;
}

/**
 * The plan's takeoff time, shared by the times, the winds and the daylight. Until the pilot
 * sets one it is what Flight setup would fly: now for real-world time, else its time of day
 * at the departure airport, so the two screens agree.
 */
export function usePlanTakeoff(
  departure: { latitude: number; longitude: number } | null
): PlanTakeoff {
  const stored = usePlanBuilderStore((s) => s.takeoffTimeMs);
  const setTakeoff = usePlanBuilderStore((s) => s.setTakeoffTime);
  const timeOfDay = useLaunchStore((s) => s.timeOfDay);
  const useRealWorldTime = useLaunchStore((s) => s.useRealWorldTime);
  const [nowMs, setNowMs] = useState(minuteNow);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(minuteNow()), MINUTE_MS);
    return () => window.clearInterval(id);
  }, []);

  const departureZone = useMemo(
    () => (departure ? timeZoneAt(departure.latitude, departure.longitude) : 'UTC'),
    [departure]
  );
  const set = upcomingTakeoff(stored, nowMs);
  const takeoffMs = useMemo(() => {
    if (set !== null) return set;
    if (useRealWorldTime) return nowMs;
    const clock = clockInZone(nowMs, departureZone);
    return nowMs + (timeOfDay - (clock.hours + clock.minutes / 60)) * HOUR_MS;
  }, [set, useRealWorldTime, nowMs, departureZone, timeOfDay]);

  return {
    nowMs,
    takeoffMs,
    isSet: set !== null,
    departureZone,
    setClock: (timeZone, hours, minutes) =>
      setTakeoff(nextClockTime(minuteNow(), timeZone, hours, minutes)),
    setTakeoff,
  };
}
