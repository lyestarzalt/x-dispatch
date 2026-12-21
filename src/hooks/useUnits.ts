import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Degrees, Feet, NauticalMiles } from '@/lib/utils/geomath';
import {
  type FeetPerMinute,
  type Knots,
  type Translate,
  convertAltitude,
  convertDistance,
  convertLength,
  convertSpeed,
  convertVerticalSpeed,
  convertWeight,
  formatAltitude,
  formatCoordinates,
  formatCourse,
  formatCourseWithVariation,
  formatDistance,
  formatLength,
  formatShortDistance,
  formatSpeed,
  formatVerticalSpeed,
  formatWeight,
  formatWeightExact,
} from '@/lib/utils/units';
import { useSettingsStore } from '@/stores/settingsStore';
import type { Pounds, TrueDegrees } from '@/types/units';

type UnitPreferences = ReturnType<typeof useSettingsStore.getState>['map']['units'];

/**
 * Pure builder behind `useUnits()` — kept separate from the hook so it's
 * testable without a React renderer (this repo has no @testing-library/react
 * dependency; the hook wrapper below is thin, untested glue, same pattern as
 * other thin pass-throughs in the codebase).
 */
export function buildUnitFormatters(units: UnitPreferences, t: Translate) {
  return {
    distance: (nm: NauticalMiles, fractionDigits: 0 | 1 = 1) =>
      formatDistance(nm, units.distance, t, fractionDigits),
    altitude: (ft: Feet) => formatAltitude(ft, units.altitude, t),
    // Runway lengths and other ground lengths, apart from altitude (Settings → Units).
    length: (ft: Feet, fractionDigits: 0 | 1 | 2 = 0) =>
      formatLength(ft, units.length, t, fractionDigits),
    // Taxi distances and gate widths: the length unit, rounded for a glance.
    shortDistance: (ft: Feet) => formatShortDistance(ft, units.length, t),
    speed: (kts: Knots) => formatSpeed(kts, units.speed, t),
    verticalSpeed: (fpm: FeetPerMinute) => formatVerticalSpeed(fpm, units.verticalSpeed, t),
    weight: (lbs: Pounds) => formatWeight(lbs, units.weight),
    // Full digits for dispatch figures (fuel, takeoff weight), where "50k lbs" is not enough.
    weightExact: (lbs: Pounds) => formatWeightExact(lbs, units.weight),
    coordinates: (lat: number, lon: number) => formatCoordinates(lat, lon, units.coordinates, t),
    course: (trueDeg: TrueDegrees, lat: number, lon: number, date?: Date) =>
      formatCourse(trueDeg, units.course, lat, lon, t, date),
    // For sources with their own published variation (e.g. an ILS record) —
    // more accurate than a WMM lookup, and skips it entirely.
    courseWithVariation: (trueDeg: TrueDegrees, variationDeg: Degrees) =>
      formatCourseWithVariation(trueDeg, units.course, variationDeg, t),
    // Raw converted numbers, for charts/axes that need a value, not a string.
    distanceF: (nm: NauticalMiles) => convertDistance(nm, units.distance),
    altitudeF: (ft: Feet) => convertAltitude(ft, units.altitude),
    lengthF: (ft: Feet) => convertLength(ft, units.length),
    speedF: (kts: Knots) => convertSpeed(kts, units.speed),
    verticalSpeedF: (fpm: FeetPerMinute) => convertVerticalSpeed(fpm, units.verticalSpeed),
    weightF: (lbs: Pounds) => convertWeight(lbs, units.weight),
  };
}

/**
 * Bound unit formatters for the seven quantities (distance, altitude, length,
 * speed, vertical speed, weight, coordinates), following the user's settingsStore
 * preference. Components call this instead of reading
 * `settingsStore.map.units` directly and formatting by hand — see the
 * CLAUDE.md "unit display" rule.
 */
export function useUnits() {
  const { t } = useTranslation();
  const units = useSettingsStore((s) => s.map.units);
  return useMemo(() => buildUnitFormatters(units, t), [units, t]);
}
