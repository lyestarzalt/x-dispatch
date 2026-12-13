/**
 * A final the pilot sets where no published approach fits: a fix on the extended runway
 * centreline, crossed at a height above the airport, and a straight leg from it to the
 * threshold. It is built as an ordinary two-leg approach, so the map, the profile and the
 * nav log treat it like a published one.
 */
import { clamp, normalize360 } from '@/lib/utils/math';
import { FEET_PER_METER, METERS_PER_NM } from '@/lib/utils/units/constants';
import type { RunwayEnd } from '@/types/fms';
import type { AltitudeConstraint, ResolvedProcedure } from '@/types/navigation';
import type { Degrees, Feet, NauticalMiles, TrueDegrees } from '@/types/units';
import { destinationPoint } from './geometry';
import type { CustomFinal } from './types';

/** The name the custom final goes by as a procedure choice; no coded approach is called this. */
export const CUSTOM_FINAL_NAME = 'FINAL';

export const CUSTOM_FINAL_DEFAULT: CustomFinal = { distanceNm: 3, heightFt: 1000, offsetDeg: 0 };

/** What each figure may be set to, and the step its field moves by. */
export const CUSTOM_FINAL_LIMITS = {
  distanceNm: { min: 0.5, max: 20, step: 0.5 },
  heightFt: { min: 100, max: 10000, step: 100 },
  offsetDeg: { min: -90, max: 90, step: 5 },
} as const;

/** The figures held inside their limits. */
export function clampCustomFinal(final: CustomFinal): CustomFinal {
  const { distanceNm, heightFt, offsetDeg } = CUSTOM_FINAL_LIMITS;
  return {
    distanceNm: clamp(final.distanceNm, distanceNm.min, distanceNm.max),
    heightFt: clamp(final.heightFt, heightFt.min, heightFt.max),
    offsetDeg: clamp(final.offsetDeg, offsetDeg.min, offsetDeg.max),
  };
}

/** The true course flown to the threshold: the runway heading turned by the offset, [0, 360). */
export function customFinalCourse(runwayEnd: RunwayEnd, final: CustomFinal): TrueDegrees {
  return normalize360(runwayEnd.headingDeg + final.offsetDeg);
}

/** The descent angle from the start of the final to the threshold, degrees. */
export function customFinalSlope(final: CustomFinal): Degrees {
  const runFt = final.distanceNm * METERS_PER_NM * FEET_PER_METER;
  return (Math.atan2(final.heightFt, runFt) * 180) / Math.PI;
}

/** The ident of the fix the final starts at: the runway and the distance out, `RW27L+3`. */
export function customFinalFixId(runway: string, distanceNm: NauticalMiles): string {
  return `RW${runway}+${Math.round(distanceNm)}`;
}

const at = (altitudeFt: Feet): AltitudeConstraint => ({
  descriptor: '@',
  altitude1: altitudeFt,
  altitude2: null,
});

const LEG = {
  fixRegion: '',
  course: null,
  distance: null,
  speed: null,
  speedDescriptor: null,
  turnDirection: null,
  recNavaid: null,
  recNavaidRegion: null,
  theta: null,
  rho: null,
  arcRadius: null,
  centerFix: null,
  centerFixRegion: null,
  verticalAngle: null,
  rnp: null,
  holdTimeMin: null,
  isMissedApproach: false,
  resolved: true,
} as const;

/**
 * The custom final to a runway as an approach. The start fix is crossed at the height above
 * the airport elevation rounded to ten feet, the threshold at the airport elevation; without
 * an elevation neither carries an altitude.
 */
export function customApproach(runwayEnd: RunwayEnd, final: CustomFinal): ResolvedProcedure {
  const { distanceNm, heightFt } = clampCustomFinal(final);
  const threshold = { latitude: runwayEnd.latitude, longitude: runwayEnd.longitude };
  const outbound = normalize360(customFinalCourse(runwayEnd, final) + 180);
  const start = destinationPoint(threshold, outbound, distanceNm);
  const elevationFt = runwayEnd.elevationFt;
  return {
    type: 'APPROACH',
    name: CUSTOM_FINAL_NAME,
    runway: `RW${runwayEnd.name}`,
    transition: null,
    custom: true,
    waypoints: [
      {
        ...LEG,
        fixId: customFinalFixId(runwayEnd.name, distanceNm),
        fixType: 'P',
        pathTerminator: 'IF',
        altitude:
          elevationFt === undefined ? null : at(Math.round(elevationFt / 10) * 10 + heightFt),
        ...start,
      },
      {
        ...LEG,
        fixId: `RW${runwayEnd.name}`,
        // As a coded approach's runway fix is read from the navigation data.
        fixType: 'E',
        pathTerminator: 'TF',
        altitude: elevationFt === undefined ? null : at(elevationFt),
        ...threshold,
      },
    ],
  };
}
