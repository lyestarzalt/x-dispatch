import type { AircraftModel } from '@/types/aircraftModel';

/**
 * Add-on parts: objects an aircraft hides by a dataref of its own (`AircraftModelPart.hiddenBy`).
 * Only its plugin knows the value, and add-ons use the same words both ways: the Zibo 737 sets
 * `airstairs_hide` to 1 at flight start, while the UH-60 leaves `uh60m/kill/gears` at 0. So the
 * preview draws them all and lets the pilot switch each off, and starts with hidden only those
 * whose start value was read off the add-on's own scripts (`HIDDEN_AT_START`).
 */

/** Each dataref the shown models hide parts by, once, in the order they come. */
export function addonPartSwitches(models: readonly (AircraftModel | null | undefined)[]): string[] {
  const seen = new Set<string>();
  for (const model of models) {
    for (const part of model?.parts ?? []) {
      if (part.hiddenBy) seen.add(part.hiddenBy);
    }
  }
  return [...seen];
}

/** Words that only say the dataref hides something. */
const HIDING_WORD = /^(hide|kill|disable|obj|effects?)(\d*)$/i;

/**
 * A name for the part from its dataref, as the add-on's author wrote it: the last path segment
 * less the words that only say it hides, with the segment before it when nothing else is left
 * (`arrow_3d/kill2` is "Arrow 3d 2"). It is the add-on's own word, not translated.
 */
export function addonPartLabel(dataref: string): string {
  const segments = dataref.split('/');
  // An array index (`custom_slider_on[22]`) is a word of its own.
  const words = (segment: string) => segment.replace(/\[/g, '_[').split('_').filter(Boolean);
  const kept = (segment: string) => {
    const left: string[] = [];
    const numbers: string[] = [];
    for (const word of words(segment)) {
      const hiding = HIDING_WORD.exec(word);
      if (!hiding) left.push(word);
      else if (hiding[2]) numbers.push(hiding[2]);
    }
    return { left, numbers };
  };
  const last = kept(segments.at(-1) ?? dataref);
  let label = last.left;
  if (label.length === 0) {
    const before = segments.length > 1 ? kept(segments.at(-2) ?? '').left : [];
    label = [...before, ...last.numbers];
  }
  const text = (label.length > 0 ? label : [dataref]).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The parts known add-ons start a flight with hidden, read off their own scripts. Keyed by the
 * full dataref, so it reaches no other aircraft.
 *
 * Zibo 737 (B737-800X 4.05, `plugins/xlua/scripts`): `flight_start` sets `airstairs_hide`,
 * `arrow_3d/kill` and `kill2` to 1; the default config sets `hud_disable` to 1 and `old_mcp` to
 * 0, which sets `kill_old_mcp` to 1; the default cabin (`pax_layout` 4) hides layout 1 and its
 * passengers; the ice objects are hidden while there is no ice. The rest it starts at 0.
 */
const HIDDEN_AT_START: ReadonlySet<string> = new Set([
  'laminar/B738/airstairs_hide',
  'laminar/B738/arrow_3d/kill',
  'laminar/B738/arrow_3d/kill2',
  'laminar/B738/hud_disable',
  'laminar/B738/kill_old_mcp',
  'laminar/B738/layout_1_hide',
  'laminar/B738/effects/passengers_1_hide',
  'laminar/B738/effects/eng_ice_hide',
  'laminar/B738/effects/wing_ice_hide',
]);

/**
 * Of an aircraft's add-on parts, those kept out of sight: as the pilot switched each, and as the
 * add-on starts a flight for the rest.
 */
export function hiddenParts(
  switches: readonly string[],
  chosen: Readonly<Record<string, boolean>> = {}
): string[] {
  return switches.filter((dataref) => chosen[dataref] ?? HIDDEN_AT_START.has(dataref));
}
