/**
 * The code X-Plane knows an airport by.
 *
 * An apt.dat airport has two names. The ID on its header row (rows 1, 16, 17)
 * is internal: it keys the airport across scenery packs and on the Scenery
 * Gateway. What the simulator shows, what its GPS and FMS accept and what its
 * navigation data is filed under comes from the `1302` rows: `icao_code`, else
 * `faa_code`, else `local_code`, else the header ID (X-Plane 11.40 and later).
 * Port McNeill is `AT5` on its header and `CAT5` to the pilot; `CIFP/CAT5.dat`
 * exists and `AT5.dat` does not (GitHub #523).
 *
 * The app keeps the header ID as its key and shows the code. A code two
 * airports share, or one that is another airport's header ID, cannot name one
 * airport, so those airports keep their header ID as before. So does an airport
 * the navigation data files under its header ID and not under the code (`PABP`,
 * whose apt.dat says `faa_code 78K`: 39 airports in X-Plane 12.4's own data).
 */

/** The identifiers an apt.dat gives one airport. */
export interface AirportIds {
  /** The ID on the airport's header row: the key. */
  header: string;
  icaoCode?: string | null;
  faaCode?: string | null;
  localCode?: string | null;
}

/** An airport ID can only be this: letters, digits, at most seven of them. */
const VALID_CODE = /^[A-Z0-9]{2,7}$/;

function clean(value: string | null | undefined): string | null {
  const code = (value ?? '').trim().toUpperCase();
  return VALID_CODE.test(code) ? code : null;
}

/** X-Plane's code for an airport: `icao_code`, else `faa_code`, else `local_code`, else its header ID. */
export function xplaneCode(ids: AirportIds): string {
  return (
    clean(ids.icaoCode) ?? clean(ids.faaCode) ?? clean(ids.localCode) ?? ids.header.toUpperCase()
  );
}

/** Both ways between header IDs and the codes shown for them, for one set of airports. */
export interface AirportCodes {
  /** The code to show for the airport with this header ID (the ID itself when it has no other). */
  shown(header: string): string;
  /** The header ID of the airport an ID names, whether it is a header ID or a shown code. */
  header(id: string): string;
  /** The ID as X-Plane's navigation data may file it: the shown code first, then the header ID. */
  forms(id: string): string[];
  /** Airports whose shown code is not their header ID. */
  readonly renamed: number;
}

/**
 * Works out the code shown for every airport of a set. An airport takes
 * X-Plane's code only when no other airport has it as a code or as a header ID,
 * and when `filedUnder` (is there navigation data under this ID?) does not
 * answer yes for its header ID and no for the code.
 */
export function buildAirportCodes(
  airports: Iterable<AirportIds>,
  filedUnder: (id: string) => boolean = () => false
): AirportCodes {
  const headers = new Set<string>();
  const wanted = new Map<string, string>();
  const claims = new Map<string, number>();
  for (const airport of airports) {
    const header = airport.header.toUpperCase();
    headers.add(header);
    const code = xplaneCode(airport);
    if (code === header) continue;
    wanted.set(header, code);
    claims.set(code, (claims.get(code) ?? 0) + 1);
  }

  const shownByHeader = new Map<string, string>();
  const headerByShown = new Map<string, string>();
  for (const [header, code] of wanted) {
    if (headers.has(code) || claims.get(code) !== 1) continue;
    if (filedUnder(header) && !filedUnder(code)) continue;
    shownByHeader.set(header, code);
    headerByShown.set(code, header);
  }

  const shown = (header: string) => {
    const key = header.toUpperCase();
    return shownByHeader.get(key) ?? key;
  };
  const header = (id: string) => {
    const key = id.toUpperCase();
    return headerByShown.get(key) ?? key;
  };
  return {
    shown,
    header,
    forms(id) {
      const key = header(id);
      const code = shown(key);
      return code === key ? [key] : [code, key];
    },
    renamed: shownByHeader.size,
  };
}

/** Codes for an empty set: every ID stands for itself. */
export const NO_AIRPORT_CODES: AirportCodes = buildAirportCodes([]);

/** The parts of a flight X-Plane is asked to start that name an airport. */
interface AirportStarts {
  ramp_start?: { airport_id: string };
  runway_start?: { airport_id: string };
}

/**
 * A flight as X-Plane is asked to start it, with each start airport under its
 * apt.dat header ID. That is the ID every launch has sent so far, and the one
 * X-Plane is known to start at; the app's own screens carry the shown code.
 */
export function withHeaderAirportIds<T extends AirportStarts>(flight: T, codes: AirportCodes): T {
  const next = { ...flight };
  if (flight.ramp_start) {
    next.ramp_start = {
      ...flight.ramp_start,
      airport_id: codes.header(flight.ramp_start.airport_id),
    };
  }
  if (flight.runway_start) {
    next.runway_start = {
      ...flight.runway_start,
      airport_id: codes.header(flight.runway_start.airport_id),
    };
  }
  return next;
}

interface PlanAirports {
  departure?: { icao: string } | null;
  arrival?: { icao: string } | null;
  alternate?: { icao: string } | null;
}

/**
 * A plan draft with each airport under the code it is shown by. A draft or a
 * recent plan saved before the codes were shown still names the header ID,
 * which X-Plane's FMS refuses in a saved plan (GitHub #523).
 */
export function withShownPlanAirports<T extends PlanAirports>(draft: T, codes: AirportCodes): T {
  const next = { ...draft };
  for (const key of ['departure', 'arrival', 'alternate'] as const) {
    const endpoint = draft[key];
    if (!endpoint) continue;
    const shown = codes.shown(codes.header(endpoint.icao));
    if (shown !== endpoint.icao) next[key] = { ...endpoint, icao: shown };
  }
  return next;
}

/**
 * The airport an ID names in a list handed out by the app: by the code it is
 * shown under, else by its apt.dat header ID, which saved favourites, old plan
 * files and links made before the codes were shown still carry.
 */
export function findAirport<T extends { icao: string; aptId?: string }>(
  airports: readonly T[],
  id: string | null | undefined
): T | undefined {
  if (!id) return undefined;
  const wanted = id.trim().toUpperCase();
  return (
    airports.find((airport) => airport.icao === wanted) ??
    airports.find((airport) => airport.aptId === wanted)
  );
}

/**
 * Saved airport IDs (favourites, a home airport) under the codes the app shows
 * now: an ID saved as a header ID becomes its airport's shown code, one the
 * list does not know stays as it is. The same array comes back when nothing changed.
 */
export function shownAirportIds(
  saved: readonly string[],
  airports: readonly { icao: string; aptId?: string }[]
): readonly string[] {
  const shownByHeader = new Map<string, string>();
  const shown = new Set<string>();
  for (const airport of airports) {
    shown.add(airport.icao);
    if (airport.aptId) shownByHeader.set(airport.aptId, airport.icao);
  }
  if (shownByHeader.size === 0) return saved;
  const next = saved.map((id) => (shown.has(id) ? id : (shownByHeader.get(id) ?? id)));
  if (next.every((id, i) => id === saved[i])) return saved;
  return [...new Set(next)];
}
