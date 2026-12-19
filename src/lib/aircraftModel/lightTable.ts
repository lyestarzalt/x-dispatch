import type { Candela, Hertz, Seconds } from '@/types/units';

/** X-Plane's table of every named light, inside its `Resources` folder. */
export const LIGHT_TABLE_FILE = 'bitmaps/world/lites/lights.txt';

/** How a light flashes, as `lights.txt` describes it (see `flashLevel`). */
export interface LightFlash {
  frequency: Hertz;
  phase: Seconds;
  amplitude: number;
}

/** One thing a named light does: what the eye sees of the lamp, or the light it throws. */
export interface LightEffect {
  /** Linear red, green, blue, as the table gives them (not held to 1). */
  color: [number, number, number];
  /** On the lamp's axis, the table's dimmer applied. */
  intensity: Candela;
  /** Unit vector the lamp points along, in the object's space; null for one that shines all round. */
  direction: [number, number, number] | null;
  /**
   * For a thrown light, the cosine of the beam's half angle. For a lamp as seen, how far off its
   * axis it still shows: its brightness falls in a straight line from the axis to nothing where
   * the cosine of the angle off the axis is this (1 shows all round).
   */
  width: number;
  flash: LightFlash | null;
  /** Lit by day as well; the rest come on at night. */
  byDay: boolean;
}

/** A named light with its values filled in. */
export interface ResolvedLight {
  /** What the eye sees of the lamp itself (`BILLBOARD_HW`). */
  seen: LightEffect[];
  /** The light it throws on what is round it (`SPILL_HW_DIR`, `SPILL_HW_FLA`). */
  thrown: LightEffect[];
}

/** Where each kind of line keeps its values, counted after the light's name. */
const COLUMNS = {
  BILLBOARD_HW: { direction: 8, width: 11, flash: 12, day: 15 },
  SPILL_HW_DIR: { direction: 5, width: 8, flash: -1, day: 9 },
  SPILL_HW_FLA: { direction: -1, width: -1, flash: 5, day: 8 },
} as const;
type Kind = keyof typeof COLUMNS;

export interface LightTable {
  /** The names a light's values go by, in the order an object gives them (`LIGHT_PARAM_DEF`). */
  parameters: Map<string, string[]>;
  lines: Map<string, { kind: Kind; values: string[] }[]>;
}

/**
 * Reads `lights.txt`. Kept: the lamp as seen and the light it throws, steady or flashing. Left
 * out: lights worked by a dataref (`BILLBOARD_SW`, `SPILL_SW`), whose state only the running
 * simulator knows, and the painted ground halos of older versions (`SPILL_GND`).
 */
export function parseLightTable(text: string): LightTable {
  const table: LightTable = { parameters: new Map(), lines: new Map() };
  for (const line of text.split(/\r?\n/)) {
    const [keyword, name, ...values] = line.trim().split(/\s+/);
    if (!keyword || !name || keyword.startsWith('#')) continue;
    if (keyword === 'LIGHT_PARAM_DEF') {
      table.parameters.set(name, values.slice(1));
    } else if (keyword in COLUMNS) {
      const lines = table.lines.get(name) ?? [];
      lines.push({ kind: keyword as Kind, values });
      table.lines.set(name, lines);
    }
  }
  return table;
}

/**
 * What a light an object names does, with the object's own values (`LIGHT_PARAM`) put where
 * the table asks for them. Null for a name the table does not have. A line whose brightness
 * is not in candela (the sizes of lights from before X-Plane 12) is left out: how bright such
 * a light is cannot be told from the table.
 */
export function resolveLight(
  table: LightTable,
  name: string,
  given: string[]
): ResolvedLight | null {
  const lines = table.lines.get(name);
  if (!lines) return null;
  const names = table.parameters.get(name) ?? [];
  const filled = (token: string | undefined): string | undefined => {
    const index = token === undefined ? -1 : names.indexOf(token);
    return index < 0 ? token : given[index];
  };
  const resolved: ResolvedLight = { seen: [], thrown: [] };
  for (const { kind, values } of lines) {
    const at = (column: number) => (column < 0 ? NaN : parseFloat(filled(values[column]) ?? ''));
    const brightness = filled(values[4]) ?? '';
    if (!/cd$/i.test(brightness)) continue;
    const columns = COLUMNS[kind];
    const aim = [0, 1, 2].map((axis) => at(columns.direction < 0 ? -1 : columns.direction + axis));
    const length = Math.hypot(aim[0] ?? NaN, aim[1] ?? NaN, aim[2] ?? NaN);
    const frequency = at(columns.flash);
    const dimmer = at(3);
    const effect: LightEffect = {
      color: [at(0) || 0, at(1) || 0, at(2) || 0],
      intensity: parseFloat(brightness) * (Number.isFinite(dimmer) ? dimmer : 1),
      direction:
        length > 0
          ? [(aim[0] ?? 0) / length, (aim[1] ?? 0) / length, (aim[2] ?? 0) / length]
          : null,
      width: Number.isFinite(at(columns.width)) ? at(columns.width) : 1,
      flash:
        frequency > 0
          ? {
              frequency,
              phase: at(columns.flash + 1) || 0,
              amplitude: at(columns.flash + 2) || 0,
            }
          : null,
      byDay: at(columns.day) > 0,
    };
    if (!(effect.intensity > 0)) continue;
    (kind === 'BILLBOARD_HW' ? resolved.seen : resolved.thrown).push(effect);
  }
  return resolved;
}

/**
 * How bright a flashing light is at a moment, 0 to 1, as `lights.txt` sets it out: a triangle
 * wave at the light's frequency, scaled by the amplitude and cut off at full, so an amplitude of
 * 1 pulses, a large one is a short strobe, and one below 1 never goes fully dark. Over 1000
 * the flash is a square wave, on for (amplitude - 1000) thousandths of each cycle.
 */
export function flashLevel(flash: LightFlash, at: Seconds): number {
  const cycle = ((((at - flash.phase) * flash.frequency) % 1) + 1) % 1;
  if (flash.amplitude > 1000) return cycle < (flash.amplitude - 1000) / 1000 ? 1 : 0;
  const wave = 1 - Math.abs(2 * cycle - 1);
  const level =
    flash.amplitude >= 1
      ? wave * flash.amplitude - (flash.amplitude - 1)
      : 1 - flash.amplitude + wave * flash.amplitude;
  return Math.min(1, Math.max(0, level));
}
