import { z } from 'zod';

/**
 * The optional inputs of a SimBrief generation beyond the route and the load: flight
 * identity, fuel policy, profiles, and what goes into the briefing package. Each key is the
 * parameter SimBrief reads (`POST /v2/plan/generate`) and its pattern is what main accepts for
 * it, so nothing else can be put in the form. Anything left out is SimBrief's own default.
 */
const WEIGHT = /^\d{1,7}$/;
const MINUTES = /^\d{1,3}$/;
const PROFILE = /^[A-Z0-9/.]{1,24}$/;
const ON_OFF = /^[01]$/;

export const DISPATCH_OPTION_PATTERNS = {
  airline: /^[A-Z0-9]{2,3}$/,
  fltnum: /^[A-Z0-9]{1,5}$/,
  callsign: /^[A-Z0-9]{2,8}$/,
  reg: /^[A-Z0-9-]{2,8}$/,
  cpt: /^[A-Z][A-Z .'-]{0,39}$/,
  manualrmk: /^[A-Z0-9 /.,-]{1,200}$/,
  climb: PROFILE,
  descent: PROFILE,
  /** IFR, VFR, IFR then VFR, VFR then IFR. */
  flightrules: /^[ivyz]$/,
  /** Scheduled, non-scheduled, general aviation, military, training. */
  flighttype: /^[sngmx]$/,
  taxiout: MINUTES,
  taxiin: MINUTES,
  /** A share of the burn (`0.05`), minutes (`15`), or the greater of both (`0.05/15`). */
  contpct: /^\d{1,2}(\.\d{1,2})?(\/\d{1,2})?$/,
  /** Minutes, or a rule name (`faa`, `b343`). */
  resvrule: /^(\d{1,3}|[a-z][a-z0-9]{1,5})$/,
  taxifuel: WEIGHT,
  addedfuel: WEIGHT,
  tankering: WEIGHT,
  minfod: WEIGHT,
  manualzfw: WEIGHT,
  fuelfactor: /^[01]\.\d{2}$/,
  planformat: /^[a-z0-9_-]{2,16}$/,
  /** None, a simple route map, a nicer one, the full set. */
  maps: /^(-1|0|0\.5|1)$/,
  etops: ON_OFF,
  stepclimbs: ON_OFF,
  notams: ON_OFF,
  firnot: ON_OFF,
  tlr: ON_OFF,
  /** Find SIDs and STARs for the route: RNAV or conventional. */
  find_sidstar: /^[RC]$/,
} as const;

export type DispatchOption = keyof typeof DISPATCH_OPTION_PATTERNS;
export type DispatchOptions = Partial<Record<DispatchOption, string>>;

export const DISPATCH_OPTION_KEYS = Object.keys(DISPATCH_OPTION_PATTERNS) as DispatchOption[];

export function isDispatchOption(key: string): key is DispatchOption {
  return Object.prototype.hasOwnProperty.call(DISPATCH_OPTION_PATTERNS, key);
}

/** Every option is optional text matching its pattern; a key that is not an option is refused. */
export const dispatchOptionsSchema = z
  .strictObject(
    Object.fromEntries(
      DISPATCH_OPTION_KEYS.map((key) => [key, z.string().regex(DISPATCH_OPTION_PATTERNS[key])])
    ) as Record<DispatchOption, z.ZodString>
  )
  .partial();

/** The options as main accepts them from the window; null when one is unknown or malformed. */
export function validateDispatchOptions(raw: unknown): DispatchOptions | null {
  if (raw === undefined) return {};
  const parsed = dispatchOptionsSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** The options as form fields. Fuel amounts are weights in the plan's units, never minutes. */
export function dispatchOptionFields(options: DispatchOptions): Record<string, string> {
  const form: Record<string, string> = { ...options };
  if (options.addedfuel) {
    form.addedfuel_units = 'wgt';
    form.addedfuel_label = 'extra';
  }
  if (options.tankering) form.tankering_units = 'wgt';
  if (options.minfod) form.minfod_units = 'wgt';
  return form;
}
