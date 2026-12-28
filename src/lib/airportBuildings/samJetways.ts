/**
 * Jet bridges of add-on airports that the SAM plugin (or openSAM) moves. The pack places each
 * as an ordinary object whose moving parts read the plugin's datarefs (`sam/jetway/rotate1`,
 * or `sam/jetway/<model>/rotate1` for a model from the SAM library), and lists in `sam.xml`
 * or `opensam.xml` where each stands and how it is parked. Without the plugin running every
 * dataref is 0, which folds the bridge away: this gives each its parked pose.
 */
import type { Degrees, Meters, TrueDegrees } from '@/types/units';

/** The pack files that list SAM jet bridges, the newer format first. */
export const SAM_FILES = ['opensam.xml', 'sam.xml'] as const;

/** How a jet bridge is parked, as the plugin's datarefs give it. */
export interface SamPark {
  /** The tunnel against the way the object was placed. */
  rotate1: Degrees;
  /** The cabin against the tunnel. */
  rotate2: Degrees;
  /** The tunnel against level. */
  rotate3: Degrees;
  /** How far the tunnel is drawn out. */
  extent: Meters;
}

export interface SamJetway extends SamPark {
  latitude: Degrees;
  longitude: Degrees;
  heading: TrueDegrees;
}

/**
 * How openSAM parks a library jet bridge the pack's file does not list: drawn out a little,
 * the cabin turned five degrees.
 */
export const SAM_UNLISTED: SamPark = { rotate1: 0, rotate2: -5, rotate3: 0, extent: 0.3 };

/** A park the same for bridges parked nearly alike, so they are drawn as one model. */
export function sharedSamPark(park: SamPark): SamPark {
  const turn = (angle: Degrees) => Math.round(angle / 5) * 5;
  return {
    rotate1: turn(park.rotate1),
    rotate2: turn(park.rotate2),
    rotate3: turn(park.rotate3),
    extent: Math.round(park.extent * 2) / 2,
  };
}

/**
 * The jet bridges a pack's `sam.xml` or `opensam.xml` lists. The two write the same things
 * under different names (`initialRot1`, `initial_rot1`). One without a position is left out.
 */
export function parseSamJetways(xml: string): SamJetway[] {
  const jetways: SamJetway[] = [];
  for (const [, body] of xml.matchAll(/<jetway\s([^>]*)>/g)) {
    const given = new Map<string, string>();
    for (const [, name, value] of (body ?? '').matchAll(/([\w-]+)\s*=\s*"([^"]*)"/g)) {
      if (name) given.set(name.toLowerCase().replace(/_/g, ''), value ?? '');
    }
    const number = (name: string): number => {
      const value = parseFloat(given.get(name) ?? '');
      return Number.isFinite(value) ? value : 0;
    };
    if (!given.has('latitude') || !given.has('longitude')) continue;
    jetways.push({
      latitude: number('latitude'),
      longitude: number('longitude'),
      heading: ((number('heading') % 360) + 360) % 360,
      rotate1: number('initialrot1'),
      rotate2: number('initialrot2'),
      rotate3: number('initialrot3'),
      extent: number('initialextent'),
    });
  }
  return jetways;
}

const SAM_DATAREF = /sam\/jetway\/(?:([^/\s]+)\/)?(rotate1|rotate2|rotate3|extent)(?![\w/])/g;

/**
 * What an object's moving parts are set to so it stands parked: a value for each SAM dataref
 * its text names. Empty for an object SAM does not move. `park` is the pack's entry for this
 * bridge; without one, a library model is parked as openSAM parks it and any other is left as
 * the plugin leaves it, at 0.
 */
export function samPose(objText: string, park: SamPark | null): Record<string, number> {
  const pose: Record<string, number> = {};
  for (const [name, model, part] of objText.matchAll(SAM_DATAREF)) {
    const from = park ?? (model ? SAM_UNLISTED : null);
    if (from && part) pose[name] = from[part as keyof SamPark];
  }
  return pose;
}
