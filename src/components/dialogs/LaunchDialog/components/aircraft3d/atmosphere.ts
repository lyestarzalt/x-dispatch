import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Degrees, Meters } from '@/types/units';

/**
 * Sunlight on its way through the Earth's air, worked out once per hour shown and never per
 * pixel. Air scatters blue out of the beam (Rayleigh), haze scatters all colours forward (Mie)
 * and ozone takes some orange: together they give the blue of the day, the red of the low sun
 * and the dark blue of dusk. The coefficients are the ones of Bruneton and Neyret, "Precomputed
 * Atmospheric Scattering" (2008), with the ozone layer of Hillaire, "A Scalable and Production
 * Ready Sky and Atmosphere Rendering Technique" (2020).
 *
 * All light here is relative to the sun above the air, which is 1 in every colour. Light
 * scattered once is followed exactly; what is scattered again and again, which keeps the sky
 * blue-grey opposite a setting sun, is added the way Hillaire does: as if it came evenly from
 * all round (see `bounced`).
 */

/** Linear red, green, blue. */
export type Rgb = [number, number, number];
/** A direction as x, y, z with y up, of length 1. */
export type Direction = [number, number, number];

const PLANET_RADIUS: Meters = 6_360_000;
const AIR_TOP: Meters = 6_460_000;
/** Where the eye is: on the apron. */
const EYE_HEIGHT: Meters = 2;
/** Scattered per metre of sea-level air, by colour, thinning with this scale height. */
const RAYLEIGH = { scattering: [5.802e-6, 13.558e-6, 33.1e-6] as Rgb, scaleHeight: 8000 };
/** Haze: scattered and absorbed per metre at sea level, and how strongly it throws forward. */
const MIE = { scattering: 3.996e-6, absorption: 4.4e-6, scaleHeight: 1200, forward: 0.8 };
/** Ozone only absorbs, in a layer centred here that fades out linearly to either side. */
const OZONE = { absorption: [0.65e-6, 1.881e-6, 0.085e-6] as Rgb, centre: 25_000, reach: 15_000 };

/** Half the angle the sun's disc takes up in the sky. */
export const SUN_RADIUS: Degrees = 0.267;

/** Steps along a line of sight, and along the way to the sun from each of them. */
const VIEW_STEPS = 16;
const SUN_STEPS = 8;

/** The sky-view table: bearing from the sun across (0 to 180 degrees), height above the horizon up. */
export const SKY_VIEW = { width: 32, height: 24 } as const;

function lengthOf(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z);
}

/** How far along a ray from `(0, r, 0)` a sphere of this radius is met; null when it is missed. */
function reach(r: Meters, dy: number, radius: Meters, near: boolean): Meters | null {
  const b = r * dy;
  const disc = b * b - (r * r - radius * radius);
  if (disc < 0) return null;
  const t = near ? -b - Math.sqrt(disc) : -b + Math.sqrt(disc);
  return t > 0 ? t : null;
}

/** Air, haze and ozone met along a ray, each as its sea-level equivalent in metres. */
interface Depth {
  air: number;
  haze: number;
  ozone: number;
}

function densities(height: Meters): Depth {
  return {
    air: Math.exp(-height / RAYLEIGH.scaleHeight),
    haze: Math.exp(-height / MIE.scaleHeight),
    ozone: Math.max(0, 1 - Math.abs(height - OZONE.centre) / OZONE.reach),
  };
}

/**
 * What lies between a point and the top of the air in one direction. Steps grow with distance:
 * most of the air is near the ground. Null when the planet is in the way.
 */
function depthTowards(
  x: number,
  y: number,
  z: number,
  direction: Direction,
  steps: number
): Depth | null {
  const r = lengthOf(x, y, z);
  // Turned so the point is straight up: only the angle to the vertical matters.
  const dy = (x * direction[0] + y * direction[1] + z * direction[2]) / r;
  if (reach(r, dy, PLANET_RADIUS, true) !== null) return null;
  const far = reach(r, dy, AIR_TOP, false);
  if (far === null) return { air: 0, haze: 0, ozone: 0 };
  const depth: Depth = { air: 0, haze: 0, ozone: 0 };
  let before = 0;
  for (let i = 0; i < steps; i++) {
    const after = far * ((i + 1) / steps) ** 2;
    const t = (before + after) / 2;
    const height = Math.sqrt(r * r + t * t + 2 * r * t * dy) - PLANET_RADIUS;
    const here = densities(Math.max(0, height));
    depth.air += here.air * (after - before);
    depth.haze += here.haze * (after - before);
    depth.ozone += here.ozone * (after - before);
    before = after;
  }
  return depth;
}

/** The share of each colour that gets through this much air, haze and ozone. */
function passing(depth: Depth): Rgb {
  const haze = (MIE.scattering + MIE.absorption) * depth.haze;
  return [0, 1, 2].map((c) =>
    Math.exp(
      -(RAYLEIGH.scattering[c] as number) * depth.air -
        haze -
        (OZONE.absorption[c] as number) * depth.ozone
    )
  ) as Rgb;
}

/** Scattered per metre at this height by air and haze together, by colour. */
function scattering(here: Depth): Rgb {
  return RAYLEIGH.scattering.map((air) => air * here.air + MIE.scattering * here.haze) as Rgb;
}

/** Evenly spread directions over the whole sphere (a Fibonacci spiral). */
function allRound(count: number): Direction[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count;
    const ring = Math.sqrt(1 - y * y);
    return [ring * Math.cos(golden * i), y, ring * Math.sin(golden * i)];
  });
}

/**
 * The table of light scattered more than once: by height (rows crowd towards the ground) and
 * by the sun's height seen from there, from `BOUNCED.lowestSun` up to overhead.
 */
const BOUNCED = { heights: 12, suns: 24, lowestSun: -0.35, directions: 32, steps: 10 } as const;
let bouncedTable: Float32Array | null = null;

function bouncedAt(height: Meters, sunCosine: number): Rgb {
  const r = PLANET_RADIUS + height;
  const sun: Direction = [Math.sqrt(1 - sunCosine * sunCosine), sunCosine, 0];
  const twice: Rgb = [0, 0, 0];
  const again: Rgb = [0, 0, 0];
  for (const direction of allRound(BOUNCED.directions)) {
    const far =
      reach(r, direction[1], PLANET_RADIUS, true) ?? reach(r, direction[1], AIR_TOP, false) ?? 0;
    const behind: Depth = { air: 0, haze: 0, ozone: 0 };
    let before = 0;
    for (let i = 0; i < BOUNCED.steps; i++) {
      const after = far * ((i + 1) / BOUNCED.steps) ** 2;
      const step = after - before;
      const t = (before + after) / 2;
      before = after;
      const x = direction[0] * t;
      const y = r + direction[1] * t;
      const z = direction[2] * t;
      const here = densities(Math.max(0, lengthOf(x, y, z) - PLANET_RADIUS));
      behind.air += (here.air * step) / 2;
      behind.haze += (here.haze * step) / 2;
      behind.ozone += (here.ozone * step) / 2;
      const through = passing(behind);
      const toSun = depthTowards(x, y, z, sun, SUN_STEPS);
      const lit = toSun ? passing(toSun) : [0, 0, 0];
      const scatters = scattering(here);
      for (let c = 0; c < 3; c++) {
        const reaching = (scatters[c] as number) * (through[c] as number) * step;
        twice[c] = (twice[c] as number) + (reaching * (lit[c] as number)) / (4 * Math.PI);
        again[c] = (again[c] as number) + reaching;
      }
      behind.air += (here.air * step) / 2;
      behind.haze += (here.haze * step) / 2;
      behind.ozone += (here.ozone * step) / 2;
    }
  }
  // Each further scattering returns the same share again: a geometric series.
  return twice.map(
    (value, c) => value / BOUNCED.directions / (1 - (again[c] as number) / BOUNCED.directions)
  ) as Rgb;
}

/**
 * Light that has already been scattered at least once and is scattered again at this height,
 * per unit of scattering there. It depends only on the height and on how high the sun stands,
 * so it is worked out once and kept.
 */
function bounced(height: Meters, sunCosine: number): Rgb {
  if (!bouncedTable) {
    bouncedTable = new Float32Array(BOUNCED.heights * BOUNCED.suns * 3);
    for (let row = 0; row < BOUNCED.heights; row++) {
      const at = (AIR_TOP - PLANET_RADIUS) * (row / (BOUNCED.heights - 1)) ** 2;
      for (let column = 0; column < BOUNCED.suns; column++) {
        const cosine = BOUNCED.lowestSun + ((1 - BOUNCED.lowestSun) * column) / (BOUNCED.suns - 1);
        bouncedTable.set(bouncedAt(at, cosine), (row * BOUNCED.suns + column) * 3);
      }
    }
  }
  const row =
    Math.sqrt(Math.min(1, Math.max(0, height / (AIR_TOP - PLANET_RADIUS)))) * (BOUNCED.heights - 1);
  const column =
    Math.min(1, Math.max(0, (sunCosine - BOUNCED.lowestSun) / (1 - BOUNCED.lowestSun))) *
    (BOUNCED.suns - 1);
  const row0 = Math.min(BOUNCED.heights - 2, Math.floor(row));
  const column0 = Math.min(BOUNCED.suns - 2, Math.floor(column));
  const table = bouncedTable;
  const cell = (r: number, k: number, c: number) => table[(r * BOUNCED.suns + k) * 3 + c] ?? 0;
  return [0, 1, 2].map((c) => {
    const low =
      cell(row0, column0, c) +
      (cell(row0, column0 + 1, c) - cell(row0, column0, c)) * (column - column0);
    const high =
      cell(row0 + 1, column0, c) +
      (cell(row0 + 1, column0 + 1, c) - cell(row0 + 1, column0, c)) * (column - column0);
    return low + (high - low) * (row - row0);
  }) as Rgb;
}

/** A direction this many degrees above the horizon, at this bearing clockwise from -z. */
export function directionAt(altitude: Degrees, bearing: Degrees): Direction {
  const up = toRadians(altitude);
  const round = toRadians(bearing);
  return [Math.cos(up) * Math.sin(round), Math.sin(up), -Math.cos(up) * Math.cos(round)];
}

/**
 * Sunlight as it reaches the ground, with the sun this high: white at noon, orange when low,
 * fading out as the disc crosses the horizon.
 */
export function sunlight(altitude: Degrees): Rgb {
  const showing = Math.min(1, Math.max(0, (altitude + SUN_RADIUS) / (2 * SUN_RADIUS)));
  if (showing === 0) return [0, 0, 0];
  const depth = depthTowards(
    0,
    PLANET_RADIUS + EYE_HEIGHT,
    0,
    directionAt(Math.max(altitude, 0), 0),
    VIEW_STEPS * 2
  );
  if (!depth) return [0, 0, 0];
  return passing(depth).map((share) => share * showing) as Rgb;
}

/** Light scattered towards the eye along one line of sight, before the angle to the sun counts. */
export interface Scattered {
  /** By air: goes with `airPhase`. */
  air: Rgb;
  /** By haze, which scatters every colour alike: goes with `hazePhase`. */
  haze: Rgb;
  /** Scattered more than once: the same in every direction, so it has no phase. */
  again: Rgb;
}

/** The light the air sends down a line of sight above the horizon, lit by a sun in `sun`. */
export function scattered(view: Direction, sun: Direction): Scattered {
  const eye = PLANET_RADIUS + EYE_HEIGHT;
  const far = reach(eye, view[1], AIR_TOP, false) ?? 0;
  const air: Rgb = [0, 0, 0];
  const haze: Rgb = [0, 0, 0];
  const again: Rgb = [0, 0, 0];
  const behind: Depth = { air: 0, haze: 0, ozone: 0 };
  let before = 0;
  for (let i = 0; i < VIEW_STEPS; i++) {
    const after = far * ((i + 1) / VIEW_STEPS) ** 2;
    const step = after - before;
    const t = (before + after) / 2;
    before = after;
    const x = view[0] * t;
    const y = eye + view[1] * t;
    const z = view[2] * t;
    const from = lengthOf(x, y, z);
    const here = densities(Math.max(0, from - PLANET_RADIUS));
    // Half of this step lies behind its middle.
    behind.air += (here.air * step) / 2;
    behind.haze += (here.haze * step) / 2;
    behind.ozone += (here.ozone * step) / 2;
    const through = passing(behind);
    const scatters = scattering(here);
    const sunCosine = (x * sun[0] + y * sun[1] + z * sun[2]) / from;
    const fill = bounced(from - PLANET_RADIUS, sunCosine);
    for (let c = 0; c < 3; c++) {
      again[c] =
        (again[c] as number) +
        (fill[c] as number) * (scatters[c] as number) * (through[c] as number) * step;
    }
    const toSun = depthTowards(x, y, z, sun, SUN_STEPS);
    if (toSun) {
      const lit = passing({
        air: behind.air + toSun.air,
        haze: behind.haze + toSun.haze,
        ozone: behind.ozone + toSun.ozone,
      });
      for (let c = 0; c < 3; c++) {
        air[c] = (air[c] as number) + (lit[c] as number) * here.air * step;
        haze[c] = (haze[c] as number) + (lit[c] as number) * here.haze * step;
      }
    }
    behind.air += (here.air * step) / 2;
    behind.haze += (here.haze * step) / 2;
    behind.ozone += (here.ozone * step) / 2;
  }
  return {
    air: air.map((value, c) => value * (RAYLEIGH.scattering[c] as number)) as Rgb,
    haze: haze.map((value) => value * MIE.scattering) as Rgb,
    again,
  };
}

/** How much air scatters towards an angle whose cosine to the sun is this. */
export function airPhase(cosine: number): number {
  return (3 / (16 * Math.PI)) * (1 + cosine * cosine);
}

/** The same for haze, which throws most of its light close to the sun (Cornette and Shanks). */
export function hazePhase(cosine: number): number {
  const g = MIE.forward;
  const g2 = g * g;
  return (
    ((3 / (8 * Math.PI)) * ((1 - g2) * (1 + cosine * cosine))) /
    ((2 + g2) * (1 + g2 - 2 * g * cosine) ** 1.5)
  );
}

/** The GLSL of the two phase functions, for the shader that reads the table. */
export const PHASE_GLSL = /* glsl */ `
float airPhase( float cosine ) {
	return ${(3 / (16 * Math.PI)).toFixed(6)} * ( 1.0 + cosine * cosine );
}
float hazePhase( float cosine ) {
	const float g = ${MIE.forward.toFixed(2)};
	return ${(3 / (8 * Math.PI)).toFixed(6)} * ( 1.0 - g * g ) * ( 1.0 + cosine * cosine )
		/ ( ( 2.0 + g * g ) * pow( 1.0 + g * g - 2.0 * g * cosine, 1.5 ) );
}
`;

/** The height above the horizon a row of the table stands for: rows crowd towards the horizon. */
export function rowAltitude(row: number): Degrees {
  return 90 * ((row + 0.5) / SKY_VIEW.height) ** 2;
}

/** The sky with the sun this high, as the table a shader reads. */
export interface SkyView {
  /**
   * Row by row from the horizon up, `SKY_VIEW.width` by `SKY_VIEW.height`, four numbers a
   * cell (the fourth unused): the sky's colour there without the haze's glow round the sun.
   */
  air: Float32Array;
  /** The same cells for the light scattered by haze, to be multiplied by `hazePhase`. */
  haze: Float32Array;
  /** The whole sky's light on level ground. */
  onGround: Rgb;
}

/**
 * The clear sky under a sun this high. The haze's light is kept apart and without its phase,
 * so that the shader can put the glow round the sun back at full sharpness from tables this
 * small; everything else changes slowly across the sky.
 */
export function skyView(sunAltitude: Degrees): SkyView {
  const sun = directionAt(sunAltitude, 0);
  const airCells = new Float32Array(SKY_VIEW.width * SKY_VIEW.height * 4);
  const hazeCells = new Float32Array(SKY_VIEW.width * SKY_VIEW.height * 4);
  const onGround: Rgb = [0, 0, 0];
  for (let row = 0; row < SKY_VIEW.height; row++) {
    const altitude = rowAltitude(row);
    const up = toRadians(altitude);
    // The solid angle of one cell, both sides of the sun, weighted by how squarely it lights
    // level ground.
    const rowSpan =
      toRadians(90 * (((row + 1) / SKY_VIEW.height) ** 2 - (row / SKY_VIEW.height) ** 2)) *
      Math.cos(up);
    const columnSpan = Math.PI / (SKY_VIEW.width - 1);
    for (let column = 0; column < SKY_VIEW.width; column++) {
      // The first and the last column sit on the edges, so they stand for half a span.
      const edge = column === 0 || column === SKY_VIEW.width - 1;
      const weight = rowSpan * columnSpan * (edge ? 1 : 2) * Math.sin(up);
      const bearing = (180 * column) / (SKY_VIEW.width - 1);
      const view = directionAt(altitude, bearing);
      const { air, haze, again } = scattered(view, sun);
      const cosine = view[0] * sun[0] + view[1] * sun[1] + view[2] * sun[2];
      const at = (row * SKY_VIEW.width + column) * 4;
      for (let c = 0; c < 3; c++) {
        const steady = (air[c] as number) * airPhase(cosine) + (again[c] as number);
        airCells[at + c] = steady;
        hazeCells[at + c] = haze[c] as number;
        onGround[c] =
          (onGround[c] as number) + (steady + (haze[c] as number) * hazePhase(cosine)) * weight;
      }
    }
  }
  return { air: airCells, haze: hazeCells, onGround };
}
