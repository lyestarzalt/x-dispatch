import { describe, expect, it } from 'vitest';
import {
  clockInZone,
  nextClockTime,
  parseClockTime,
  timesAlongRoute,
  upcomingTakeoff,
} from './departureTime';

const at = (iso: string) => Date.parse(iso);

describe('parseClockTime', () => {
  it('reads a 24-hour time with or without the colon', () => {
    expect(parseClockTime('14:30')).toEqual({ hours: 14, minutes: 30 });
    expect(parseClockTime('1430')).toEqual({ hours: 14, minutes: 30 });
    expect(parseClockTime(' 930 ')).toEqual({ hours: 9, minutes: 30 });
    expect(parseClockTime('0:05')).toEqual({ hours: 0, minutes: 5 });
  });

  it('refuses what is not a time of day', () => {
    for (const text of ['', '24:00', '12:60', '12', 'noon', '1:2:3']) {
      expect(parseClockTime(text)).toBeNull();
    }
  });
});

describe('nextClockTime', () => {
  const now = at('2026-12-13T14:35:20Z');

  it('is later the same day when the time is still ahead', () => {
    expect(nextClockTime(now, 'UTC', 18, 0)).toBe(at('2026-12-13T18:00:00Z'));
  });

  it('is the next day when the time has passed', () => {
    expect(nextClockTime(now, 'UTC', 9, 15)).toBe(at('2026-12-14T09:15:00Z'));
  });

  it('keeps the current minute today', () => {
    expect(nextClockTime(now, 'UTC', 14, 35)).toBe(at('2026-12-13T14:35:00Z'));
  });

  it('reads the clock of the zone given', () => {
    // 14:35 UTC is 23:35 in Tokyo: 08:00 there is the next morning, 23:00 UTC today.
    expect(nextClockTime(now, 'Asia/Tokyo', 8, 0)).toBe(at('2026-12-13T23:00:00Z'));
    expect(clockInZone(at('2026-12-13T23:00:00Z'), 'Asia/Tokyo')).toEqual({ hours: 8, minutes: 0 });
  });
});

describe('upcomingTakeoff', () => {
  const now = at('2026-12-13T14:35:20Z');

  it('keeps a time that is ahead or in the current minute', () => {
    expect(upcomingTakeoff(at('2026-12-13T18:00:00Z'), now)).toBe(at('2026-12-13T18:00:00Z'));
    expect(upcomingTakeoff(at('2026-12-13T14:35:00Z'), now)).toBe(at('2026-12-13T14:35:00Z'));
  });

  it('drops a time that has passed, and has none without a stored one', () => {
    expect(upcomingTakeoff(at('2026-12-13T14:34:00Z'), now)).toBeNull();
    expect(upcomingTakeoff(null, now)).toBeNull();
  });
});

describe('timesAlongRoute', () => {
  it('spreads the points from takeoff to landing', () => {
    const takeoff = at('2026-12-13T10:00:00Z');
    expect(timesAlongRoute(takeoff, 120, 3)).toEqual([
      takeoff,
      at('2026-12-13T11:00:00Z'),
      at('2026-12-13T12:00:00Z'),
    ]);
    expect(timesAlongRoute(takeoff, 120, 1)).toEqual([takeoff]);
  });
});
