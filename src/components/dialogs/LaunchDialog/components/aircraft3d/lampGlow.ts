import type { AircraftLight, AircraftLightKind } from '@/types/aircraftModel';
import type { Candela, Meters, Seconds } from '@/types/units';

/**
 * What a lamp is taken to give when its declaration does not say (the older light forms): the
 * figures Laminar's Cessna 172 declares for its own, and for the beacon the middle of what
 * X-Plane's aircraft declare.
 */
const TYPICAL_INTENSITY: Record<AircraftLightKind, Candela> = {
  navigation: 250,
  beacon: 15000,
  strobe: 5000,
  taxi: 50000,
  landing: 200000,
};

/**
 * The lens a lamp shines through, by kind: about the size of the fittings on an airliner. A lamp
 * is drawn as a disc this size at its own candela (see `POINT_LAMP_GLSL`).
 */
const LENS_RADIUS: Record<AircraftLightKind, Meters> = {
  navigation: 0.03,
  beacon: 0.05,
  strobe: 0.04,
  taxi: 0.08,
  landing: 0.1,
};
/** Lamps of one kind this close together are the diodes of one LED lamp. */
const ONE_LAMP: Meters = 0.3;
/** Diodes of one lamp point the same way: within about 25° of each other. */
const SAME_AIM = 0.9;
/** A diode is a point of light a few millimetres across, behind a lens about this size. */
const DIODE_RADIUS: Meters = 0.01;

function sameLamp(a: AircraftLight, b: AircraftLight): boolean {
  if (a.kind !== b.kind || (a.direction === null) !== (b.direction === null)) return false;
  const apart = Math.hypot(...a.position.map((value, axis) => value - (b.position[axis] ?? 0)));
  if (apart > ONE_LAMP) return false;
  if (!a.direction || !b.direction) return true;
  const [x, y, z] = a.direction;
  return x * b.direction[0] + y * b.direction[1] + z * b.direction[2] >= SAME_AIM;
}

/**
 * Anticollision lights flash 40 to 100 times a minute (14 CFR 25.1401); these flash 60. The red
 * beacon and the white strobes take turns, half a second apart, the strobe the shorter.
 */
const FLASH_PERIOD_S: Seconds = 1;
const BEACON_FLASH_S: [Seconds, Seconds] = [0, 0.12];
const STROBE_FLASH_S: [Seconds, Seconds] = [0.5, 0.56];

/** Which flashing lamps are lit at a time, and how long until that next changes. */
export function flashAt(timeS: Seconds): { beacon: boolean; strobe: boolean; forS: Seconds } {
  const phase = ((timeS % FLASH_PERIOD_S) + FLASH_PERIOD_S) % FLASH_PERIOD_S;
  const edges = [...BEACON_FLASH_S, ...STROBE_FLASH_S, FLASH_PERIOD_S];
  const next = edges.find((edge) => edge > phase) ?? FLASH_PERIOD_S;
  return {
    beacon: phase >= BEACON_FLASH_S[0] && phase < BEACON_FLASH_S[1],
    strobe: phase >= STROBE_FLASH_S[0] && phase < STROBE_FLASH_S[1],
    forS: next - phase,
  };
}

/** One lamp as it is drawn: a disc of light the size of its lens, facing the camera. */
export interface LampCard {
  kind: AircraftLightKind;
  /** Candela of the lamp, in its beam. */
  intensity: Candela;
  position: [Meters, Meters, Meters];
  color: [number, number, number];
  direction: [number, number, number] | null;
  coneCos: number;
  /** The lens's radius. */
  radius: Meters;
  /** The moving part that carries the lamp, if one does (see `AircraftLight.part`). */
  part?: number;
}

/**
 * A landing or taxi light aimed more steeply than this at the ground is a retractable one folded
 * away (the 737's, under its wing roots, face the floor until they swing out). The preview does
 * not swing them out, and a folded lamp is dark.
 */
const STOWED_AIM_Y = -0.85;

/** Whether a lamp is folded away, facing the ground (see `STOWED_AIM_Y`). */
export function isStowed({ kind, direction }: AircraftLight): boolean {
  return (kind === 'landing' || kind === 'taxi') && !!direction && direction[1] < STOWED_AIM_Y;
}

/** The lamps of an aircraft, each a list of its diodes (one for an ordinary lamp). */
function groupLamps(lights: AircraftLight[]): AircraftLight[][] {
  const lamps: AircraftLight[][] = [];
  for (const light of lights) {
    if (isStowed(light)) continue;
    const lamp = lamps.find((diodes) => diodes[0] && sameLamp(diodes[0], light));
    if (lamp) lamp.push(light);
    else lamps.push([light]);
  }
  return lamps;
}

const intensityOf = (light: AircraftLight): Candela =>
  light.intensity ?? TYPICAL_INTENSITY[light.kind];

/**
 * What to draw for the lamps: every lamp where the aircraft puts it at the candela it declares,
 * and every diode of an LED lamp on its own (the RV-10's landing lights are fifteen a side, 2 to
 * 5 cm apart), each at its own candela. The glare round a bright lamp is the camera's, drawn over
 * the whole picture, so thirty diodes glare as much as the one lamp they make.
 */
export function lampCards(lights: AircraftLight[]): LampCard[] {
  return groupLamps(lights).flatMap((diodes) =>
    diodes.map((light) => ({
      kind: light.kind,
      intensity: intensityOf(light),
      position: light.position,
      color: light.color,
      direction: light.direction,
      coneCos: light.coneCos,
      radius: diodes.length > 1 ? DIODE_RADIUS : LENS_RADIUS[light.kind],
      part: light.part,
    }))
  );
}

/** The beam a landing or taxi lamp throws ahead: one per lamp, its diodes' candela together. */
export interface LampBeam {
  intensity: Candela;
  position: [Meters, Meters, Meters];
  color: [number, number, number];
  direction: [number, number, number];
  coneCos: number;
  /** The moving part that carries the lamp, if one does (see `AircraftLight.part`). */
  part?: number;
}

/** The beams of the aircraft's landing and taxi lamps, the strongest first. */
export function lampBeams(lights: AircraftLight[]): LampBeam[] {
  const beams: LampBeam[] = [];
  for (const diodes of groupLamps(lights)) {
    const [first] = diodes;
    if (!first?.direction || (first.kind !== 'landing' && first.kind !== 'taxi')) continue;
    const middle = [0, 1, 2].map(
      (axis) => diodes.reduce((sum, d) => sum + (d.position[axis] ?? 0), 0) / diodes.length
    );
    beams.push({
      intensity: diodes.reduce((sum, d) => sum + intensityOf(d), 0),
      position: [middle[0] ?? 0, middle[1] ?? 0, middle[2] ?? 0],
      color: first.color,
      direction: first.direction,
      coneCos: first.coneCos,
      part: first.part,
    });
  }
  return beams.sort((a, b) => b.intensity - a.intensity);
}
