import type { ResolvedProcedure as Procedure } from '@/types/navigation';

export interface GroupedProcedure {
  name: string;
  /** One per runway and transition pairing the procedure is published for. */
  variants: Procedure[];
}

/** The procedures by name, in the order they first appear. */
export function groupProcedures(procedures: Procedure[]): GroupedProcedure[] {
  const groups = new Map<string, Procedure[]>();
  for (const proc of procedures) {
    const variants = groups.get(proc.name);
    if (variants) variants.push(proc);
    else groups.set(proc.name, [proc]);
  }
  return Array.from(groups, ([name, variants]) => ({ name, variants }));
}

/**
 * How many transitions and runways a procedure's variants cover. A STAR with six transitions
 * into two runways has twelve variants, but it is still six transitions (GitHub #402).
 */
export function variantSpread(variants: Procedure[]): { transitions: number; runways: number } {
  const distinct = (values: (string | null | undefined)[]) => new Set(values.filter(Boolean)).size;
  return {
    transitions: distinct(variants.map((v) => v.transition)),
    runways: distinct(variants.map((v) => v.runway)),
  };
}

export interface VariantBranch {
  /** The runway or transition the variants share; null for a variant that has none. */
  key: string | null;
  variants: Procedure[];
}

/**
 * A procedure's variants in two levels, so a long list opens one step at a time: a SID by
 * runway, then its transitions; a STAR by transition, then its runways (GitHub #528). Order
 * is the order of first appearance. A variant without that side stands alone.
 */
export function branchVariants(
  variants: Procedure[],
  by: 'runway' | 'transition'
): VariantBranch[] {
  const branches: VariantBranch[] = [];
  const byKey = new Map<string, VariantBranch>();
  for (const variant of variants) {
    const key = variant[by] || null;
    const known = key === null ? undefined : byKey.get(key);
    if (known) {
      known.variants.push(variant);
      continue;
    }
    const branch = { key, variants: [variant] };
    branches.push(branch);
    if (key !== null) byKey.set(key, branch);
  }
  return branches;
}

/** Legs that reverse course onto the final, so the approach can be flown without vectors. */
const COURSE_REVERSALS = new Set(['PI', 'HF', 'HA', 'HM']);

/** ARINC 424 route types of the ILS and the localizer approach. */
const LOCALIZER_APPROACHES = new Set(['I', 'L']);

/**
 * Whether an ILS or localizer approach can only be joined on radar vectors: it is published
 * with no transition, and nothing before its missed approach is an initial approach fix or
 * a course reversal (KEWR ILS 11 starts at JARIT, an intermediate fix; GitHub #457). The fix
 * it starts at is not somewhere to navigate to directly. Other approach types are left
 * alone: an NDB or VOR approach coded with no IAF is often flown from overhead the station
 * where there is no radar at all.
 */
export function needsRadarVectors(variants: Procedure[]): boolean {
  if (
    variants.length === 0 ||
    variants.some(
      (v) =>
        v.type !== 'APPROACH' || v.transition || !LOCALIZER_APPROACHES.has(v.approachType ?? '')
    )
  ) {
    return false;
  }
  return !variants.some((v) =>
    v.waypoints.some(
      (wp) =>
        !wp.isMissedApproach && (wp.isInitialApproachFix || COURSE_REVERSALS.has(wp.pathTerminator))
    )
  );
}
