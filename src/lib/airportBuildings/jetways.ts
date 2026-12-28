/**
 * The jet bridges an airport's apt.dat places (row 1500, X-Plane 12): the moving part, from
 * the rotunda at the terminal out to the cabin at the aircraft door. The fixed tunnel behind
 * it is a facade in the scenery tile.
 */
import { clamp, normalize180 } from '@/lib/utils/math';
import type { Degrees, Meters, TrueDegrees } from '@/types/units';

export interface AirportJetway {
  /** The foot of the telescoping tunnel. */
  latitude: Degrees;
  longitude: Degrees;
  /** Where the parked tunnel points, [0, 360). */
  heading: TrueDegrees;
  /** 0 light with solid walls, 1 light with glass, 2 dark with solid walls, 3 dark with glass. */
  style: number;
  /** 0 to 3, shortest to longest (`JETWAY_REACH_M`). */
  size: number;
  /** How far the parked tunnel is drawn out. */
  tunnelLengthM: Meters;
  /** Where the parked cabin points, up to 90 degrees left of the tunnel. */
  cabinHeading: TrueDegrees;
}

const JETWAY_ROW = '1500';
/** The shortest and longest tunnel of each size, as X-Plane's models are named after them. */
export const JETWAY_REACH_M: readonly (readonly [Meters, Meters])[] = [
  [11, 23],
  [14, 29],
  [17, 38],
  [20, 47],
];
/** The folder of the airport library the models are in. */
export const JETWAY_MODEL_DIR = 'Ramp_Equipment/jetways';
const DATAREF = 'sim/graphics/animation/jetways/';

/** The jet bridges in one airport's apt.dat rows. A row with a number missing is left out. */
export function parseJetways(aptText: string): AirportJetway[] {
  const jetways: AirportJetway[] = [];
  for (const line of aptText.split(/\r\n|\r|\n/)) {
    const tokens = line.trim().split(/\s+/);
    if (tokens[0] !== JETWAY_ROW) continue;
    const [latitude, longitude, heading, style, size, , tunnelLengthM, cabinHeading] = tokens
      .slice(1)
      .map(Number);
    const read = [latitude, longitude, heading, style, size, tunnelLengthM, cabinHeading];
    if (read.some((value) => value === undefined || !Number.isFinite(value))) continue;
    jetways.push({
      latitude: latitude ?? 0,
      longitude: longitude ?? 0,
      heading: heading ?? 0,
      style: style ?? 0,
      // Sizes 10 to 13 are the same four lengths on a taller rotunda, which has no model of its own.
      size: (size ?? 0) % 10,
      tunnelLengthM: tunnelLengthM ?? 0,
      cabinHeading: cabinHeading ?? 0,
    });
  }
  return jetways;
}

/** The model X-Plane draws a jet bridge with, by its file name in `JETWAY_MODEL_DIR`. */
export function jetwayModelFile(jetway: AirportJetway): string {
  const reach = JETWAY_REACH_M[jetway.size] ?? JETWAY_REACH_M[1];
  const colour = jetway.style >= 2 ? 2 : 1;
  const walls = jetway.style % 2 === 1 ? 'g' : 's';
  return `jetway_${colour}${walls}_3t_${reach?.[0] ?? 14}-${reach?.[1] ?? 29}.obj`;
}

/** What the model's moving parts are set to for a parked jet bridge, by dataref. */
export function jetwayPose(jetway: AirportJetway): Record<string, number> {
  const reach = JETWAY_REACH_M[jetway.size] ?? JETWAY_REACH_M[1];
  return {
    [`${DATAREF}jw_tunnel_extension`]: clamp(
      jetway.tunnelLengthM,
      reach?.[0] ?? 14,
      reach?.[1] ?? 29
    ),
    // The cabin turns left of the tunnel only, a quarter turn at most.
    [`${DATAREF}jw_cabin_rotation`]: clamp(
      normalize180(jetway.cabinHeading - jetway.heading),
      -90,
      0
    ),
  };
}
