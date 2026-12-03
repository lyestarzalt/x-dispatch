import type { SimBriefFix } from '@/types/simbrief';
import type { Feet } from '@/types/units';

/** A planned change of cruise level: where it starts and the level it goes to. */
export interface StepClimb {
  /** The fix the change starts at, as the OFP names it. */
  fix: string;
  altitudeFt: Feet;
  /** True when the new level is below the one before it. */
  descent: boolean;
}

/**
 * The steps in SimBrief's `stepclimb_string`, which reads `OTHH/0340/BODSO/0360/LIMRI/0370`:
 * fix and flight level in turn. The first pair is the departure with the initial cruise level,
 * so it is not a step.
 */
export function parseStepClimbs(stepString: string | undefined | null): StepClimb[] {
  if (!stepString) return [];
  const tokens = stepString.trim().split('/');
  const steps: StepClimb[] = [];
  let previousFt: Feet | null = null;
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const fix = tokens[i]?.trim();
    const level = tokens[i + 1]?.trim() ?? '';
    if (!fix || !/^\d{3,4}$/.test(level)) break;
    const altitudeFt: Feet = parseInt(level, 10) * 100;
    if (previousFt !== null && altitudeFt !== previousFt) {
      steps.push({ fix, altitudeFt, descent: altitudeFt < previousFt });
    }
    previousFt = altitudeFt;
  }
  return steps;
}

/**
 * The navlog row each step belongs to, by row index. A step sits on the row of its own fix;
 * when the navlog has no such row, on the first later cruise row already at the new level.
 * A step that fits neither is left out.
 */
export function locateStepClimbs(
  fixes: readonly Pick<SimBriefFix, 'ident' | 'stage' | 'altitude_feet'>[],
  steps: readonly StepClimb[]
): Map<number, StepClimb> {
  const located = new Map<number, StepClimb>();
  let from = 0;
  for (const step of steps) {
    let index = -1;
    for (let i = from; i < fixes.length; i++) {
      if (fixes[i]?.ident === step.fix) {
        index = i;
        break;
      }
    }
    if (index < 0) {
      for (let i = from; i < fixes.length; i++) {
        const fix = fixes[i];
        if (!fix || fix.stage !== 'CRZ') continue;
        const altitude = parseInt(fix.altitude_feet, 10);
        if (step.descent ? altitude <= step.altitudeFt : altitude >= step.altitudeFt) {
          index = i;
          break;
        }
      }
    }
    if (index < 0) continue;
    located.set(index, step);
    from = index + 1;
  }
  return located;
}
