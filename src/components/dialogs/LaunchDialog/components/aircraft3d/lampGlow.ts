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

/** The eye reads brightness by its order of magnitude; a position light gives about this. */
const FAINTEST_MAGNITUDE = 2.3;
/** The glow of the faintest lamp, and what each tenfold of candela adds to it. */
const RADIUS: { faintest: Meters; perMagnitude: Meters } = { faintest: 0.3, perMagnitude: 0.2 };
/** The same for how far above white the lamp's heart is drawn, which is what makes it bloom. */
const STRENGTH = { faintest: 4, perMagnitude: 3 };
/** Lamps of one kind this close together are the diodes of one LED lamp. */
const ONE_LAMP: Meters = 0.3;
/** Diodes of one lamp point the same way: within about 25° of each other. */
const SAME_AIM = 0.9;
/** A diode is a point of light a few centimetres across: the card its heart is drawn on. */
const DIODE_RADIUS: Meters = 0.15;

/** How large a lamp's glow is drawn and how bright its heart, from the candela it gives. */
export function glowOf(light: AircraftLight): { radius: Meters; strength: number } {
  const intensity = light.intensity ?? TYPICAL_INTENSITY[light.kind];
  const above = Math.max(0, Math.log10(Math.max(1, intensity)) - FAINTEST_MAGNITUDE);
  return {
    radius: RADIUS.faintest + above * RADIUS.perMagnitude,
    strength: STRENGTH.faintest + above * STRENGTH.perMagnitude,
  };
}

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

/** One card of light: a lamp's bright heart, the glare round it, or both. */
export interface LampCard {
  kind: AircraftLightKind;
  /** Candela of the lamp the card stands for. */
  intensity: Candela;
  position: [Meters, Meters, Meters];
  color: [number, number, number];
  direction: [number, number, number] | null;
  coneCos: number;
  radius: Meters;
  /** How far above white the heart is drawn; 0 for a card that is glare alone. */
  heart: number;
  /** The same for the glare; 0 for a diode, whose glare its lamp draws once. */
  glare: number;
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

/**
 * What to draw for the lamps. A lamp declared on its own is one card, heart and glare. An LED
 * lamp is declared diode by diode (the RV-10's landing lights are fifteen a side, 2 to 5 cm
 * apart): every diode keeps its own heart where the aircraft puts it, and the lamp gets one
 * glare in their midst for the candela of all of them, as the eye sees it. Thirty glares, one
 * per diode, would add up to thirty lamps' worth.
 */
export function lampCards(lights: AircraftLight[]): LampCard[] {
  const lamps: AircraftLight[][] = [];
  for (const light of lights) {
    if (isStowed(light)) continue;
    const lamp = lamps.find((diodes) => diodes[0] && sameLamp(diodes[0], light));
    if (lamp) lamp.push(light);
    else lamps.push([light]);
  }
  const cards: LampCard[] = [];
  for (const diodes of lamps) {
    const [first] = diodes;
    if (!first) continue;
    const { color, direction, coneCos } = first;
    if (diodes.length === 1) {
      const { radius, strength } = glowOf(first);
      const intensity = first.intensity ?? TYPICAL_INTENSITY[first.kind];
      cards.push({ ...first, intensity, radius, heart: strength, glare: strength });
      continue;
    }
    for (const diode of diodes) {
      const heart = glowOf(diode).strength;
      const intensity = diode.intensity ?? TYPICAL_INTENSITY[diode.kind];
      cards.push({ ...diode, intensity, radius: DIODE_RADIUS, heart, glare: 0 });
    }
    const all = diodes.reduce((sum, d) => sum + (d.intensity ?? TYPICAL_INTENSITY[d.kind]), 0);
    const whole = glowOf({ ...first, intensity: all });
    const middle = [0, 1, 2].map(
      (axis) => diodes.reduce((sum, d) => sum + (d.position[axis] ?? 0), 0) / diodes.length
    );
    cards.push({
      kind: first.kind,
      intensity: all,
      position: [middle[0] ?? 0, middle[1] ?? 0, middle[2] ?? 0],
      color,
      direction,
      coneCos,
      radius: whole.radius,
      heart: 0,
      glare: whole.strength,
    });
  }
  return cards;
}
