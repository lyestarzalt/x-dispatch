import { Vector3 } from 'three';
import type { AircraftLight, AircraftLightKind } from '@/types/aircraftModel';
import type { Obj8Light } from './obj8';

type Rgb = [number, number, number];

const WHITE: Rgb = [1, 1, 1];
const BEACON_RED: Rgb = [1, 0, 0];
/**
 * The colours X-Plane gives the navigation lights that carry none of their own, from the
 * `airplane_nav_*_static` rows of `lights.txt`, brought to a brightest channel of 1.
 */
const NAV_COLOR: Record<'left' | 'right' | 'tail', Rgb> = {
  left: [1, 0.023, 0.009],
  right: [0, 1, 0.257],
  tail: [1, 0.655, 0.554],
};

const KINDS: Record<string, AircraftLightKind> = {
  nav: 'navigation',
  beacon: 'beacon',
  strobe: 'strobe',
  landing: 'landing',
  taxi: 'taxi',
};

/** X-Plane 12's own form: `R G B INDEX INTENSITY DX DY DZ WIDTH`, the intensity in candela. */
const PHOTOMETRIC = /^airplane_(nav|beacon|strobe|landing|taxi)_bb$/;
/** The older navigation lights, coloured by the side they are named for. */
const SIDED_NAV = /^airplane_nav_(left|right|tail)(_size)?$/;
/** The older lamps, one glow each: their `_glow`, `_flare`, `_cone` and `_sp` twins are left out. */
const OLDER: Record<string, { kind: AircraftLightKind; color: Rgb }> = {
  airplane_landing_core: { kind: 'landing', color: WHITE },
  airplane_taxi_core: { kind: 'taxi', color: WHITE },
  airplane_beacon: { kind: 'beacon', color: BEACON_RED },
  airplane_beacon_rotate: { kind: 'beacon', color: BEACON_RED },
  airplane_beacon_strobe: { kind: 'beacon', color: BEACON_RED },
  airplane_strobe: { kind: 'strobe', color: WHITE },
  airplane_strobe_omni: { kind: 'strobe', color: WHITE },
  airplane_strobe_dir: { kind: 'strobe', color: WHITE },
};

/**
 * The lamp an aircraft's light line stands for, in the object's space, or null for a line the
 * preview does not light: the light each lamp throws on its surroundings (`_pm`, `_sp`), which
 * would double the lamp; and the generic, spot and cabin lights, which only the aircraft's own
 * systems know the use of.
 *
 * The older forms say neither how bright a lamp is nor, on their own line, where it points (their
 * three leading values are a colour in some aircraft and a direction in others), so one of those
 * lamps comes out shining all round at no stated intensity. `decodeAircraftLights` aims the ones
 * whose beam the object gives on a line of its own.
 */
export function decodeAircraftLight(light: Obj8Light): AircraftLight | null {
  const photometric = PHOTOMETRIC.exec(light.name);
  if (photometric) {
    const v = light.params.map((value) => parseFloat(value));
    if (v.length < 9 || v.some((value) => !Number.isFinite(value))) return null;
    const at = (i: number) => v[i] ?? 0;
    const axis = new Vector3(at(5), at(6), at(7));
    const aimed = axis.lengthSq() > 0;
    if (aimed) axis.transformDirection(light.orientation);
    return {
      kind: KINDS[photometric[1] ?? ''] ?? 'navigation',
      position: light.position,
      color: [at(0), at(1), at(2)],
      intensity: at(4),
      direction: aimed ? [axis.x, axis.y, axis.z] : null,
      coneCos: aimed ? at(8) : -1,
    };
  }
  const side = SIDED_NAV.exec(light.name)?.[1] as keyof typeof NAV_COLOR | undefined;
  const older = side ? { kind: 'navigation' as const, color: NAV_COLOR[side] } : OLDER[light.name];
  if (!older) return null;
  return { ...older, position: light.position, intensity: null, direction: null, coneCos: -1 };
}

/** The light an older landing or taxi lamp throws: `R G B INDEX SIZE WIDTH`. */
const OLDER_SPILL = /^airplane_(landing|taxi)_sp$/;
/**
 * The axis X-Plane gives that light, in the space of the line itself: the fixed `0 0 -1` of
 * the `SPILL_SW airplane_landing_sp` and `airplane_taxi_sp` rows of `lights.txt`.
 */
const OLDER_SPILL_AXIS = [0, 0, -1] as const;
/** A lamp and the line of its beam are written at the same point; this far apart is the same. */
const SAME_POINT_M = 0.01;

/**
 * The lamps an object's light lines stand for (see `decodeAircraftLight`). An older landing or
 * taxi lamp is aimed along the beam the object gives it on its `_sp` line, at that line's width:
 * the one place the older forms say where a lamp points. One with no such line throws no beam in
 * X-Plane either, and stays shining all round.
 */
export function decodeAircraftLights(lights: Obj8Light[]): AircraftLight[] {
  const lamps: AircraftLight[] = [];
  for (const light of lights) {
    const lamp = decodeAircraftLight(light);
    if (lamp) lamps.push(light.part === null ? lamp : { ...lamp, part: light.part });
  }
  for (const light of lights) {
    const kind = KINDS[OLDER_SPILL.exec(light.name)?.[1] ?? ''];
    const width = parseFloat(light.params[5] ?? '');
    if (!kind || !Number.isFinite(width)) continue;
    const lamp = lamps.find(
      (candidate) =>
        candidate.kind === kind &&
        candidate.direction === null &&
        candidate.position.every(
          (value, axis) => Math.abs(value - (light.position[axis] ?? 0)) < SAME_POINT_M
        )
    );
    if (!lamp) continue;
    const axis = new Vector3(...OLDER_SPILL_AXIS).transformDirection(light.orientation);
    lamp.direction = [axis.x, axis.y, axis.z];
    lamp.coneCos = width;
  }
  return lamps;
}
