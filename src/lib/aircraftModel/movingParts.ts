import type { Obj8Motion } from './obj8';

/** What a pilot moves on an aircraft, as the 3D preview offers it; in the order shown. */
export const MOVING_CONTROLS = [
  'gear',
  'flaps',
  'slats',
  'speedbrakes',
  'reversers',
  'doors',
] as const;
export type MovingControl = (typeof MOVING_CONTROLS)[number];

/**
 * X-Plane's own datarefs for each control, current names and older ones. An aircraft that moves
 * a part by a dataref of its plugin's is not reached: the part stays as it is read.
 */
const DATAREFS: Record<MovingControl, RegExp> = {
  gear: /gear\/deploy_ratio|acf_gear_deploy|movingparts\/gear\d*def\b/,
  flaps:
    /wing\/flap\d_deg|controls\/flap\d?_deploy_ratio|controls\/flap_ratio|flap_handle_deploy_ratio/,
  slats: /controls\/slat\d_deploy_ratio|controls\/slat_ratio/,
  speedbrakes: /wing\/(spoiler|speedbrake)\d_deg|controls\/speedbrake_ratio/,
  reversers: /thrust_reverser_deploy_ratio/,
  doors: /misc\/door_open_ratio|misc\/canopy_open_ratio/,
};

/** The control a dataref belongs to, or null for one the preview does not move. */
export function controlOf(dataref: string): MovingControl | null {
  return MOVING_CONTROLS.find((control) => DATAREFS[control].test(dataref)) ?? null;
}

/** The controls that move something in this chain. */
export function controlsOf(chain: Obj8Motion[]): MovingControl[] {
  const found = new Set<MovingControl>();
  for (const motion of chain) {
    const control = motion.kind === 'fixed' ? null : controlOf(motion.dataref);
    if (control) found.add(control);
  }
  return MOVING_CONTROLS.filter((control) => found.has(control));
}

/** How far each control is out, 0 to 1. The gear is down at 1; all else is at rest at 0. */
export type ControlShares = Record<MovingControl, number>;
export const CONTROLS_AT_REST: ControlShares = {
  gear: 1,
  flaps: 0,
  slats: 0,
  speedbrakes: 0,
  reversers: 0,
  doors: 0,
};

/**
 * For each dataref these chains are driven by, the value farthest from 0 that any of them keys
 * it on: where the dataref stands with its control fully out. A deploy ratio is keyed 0 to 1,
 * a flap in its degrees, and one dataref has one value however many parts read it.
 */
export function drivenExtents(chains: Obj8Motion[][]): Map<string, number> {
  const extents = new Map<string, number>();
  for (const chain of chains) {
    for (const motion of chain) {
      if (motion.kind === 'fixed') continue;
      for (const [value] of motion.keys) {
        if (Math.abs(value) > Math.abs(extents.get(motion.dataref) ?? 0)) {
          extents.set(motion.dataref, value);
        }
      }
    }
  }
  return extents;
}

/** A dataref's value with the controls this far out; 0 for one no control moves. */
export function drivenValue(
  dataref: string,
  extents: Map<string, number>,
  shares: ControlShares
): number {
  const control = controlOf(dataref);
  return control ? (extents.get(dataref) ?? 0) * shares[control] : 0;
}
