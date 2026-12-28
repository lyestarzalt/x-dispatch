/**
 * Which model of the installed packages stands for an aircraft seen online, by its type and
 * the airline its callsign names.
 */

/** A model as the matcher needs it: its id and what it stands for. */
export interface MatchableModel {
  id: string;
  matches: { type: string; airline: string | null }[];
}

export interface ModelMatch {
  /** The model's id in the packages. */
  id: string;
  /** True when the model is in this airline's paint; false for the shape alone. */
  painted: boolean;
}

/**
 * Aircraft types that look alike from the outside, each line ordered so that neighbours are the
 * closest: a type the packages lack is drawn as the nearest one they have. The packages stop
 * around 2018 (no A20N, B38M or B789), and a pilot client fills the gaps the same way.
 */
export const MODEL_FAMILIES: readonly (readonly string[])[] = [
  ['A318', 'A319', 'A19N', 'A320', 'A20N', 'A321', 'A21N'],
  ['A3ST', 'A30B', 'A306', 'A310'],
  ['A332', 'A338', 'A333', 'A339', 'A359', 'A35K'],
  ['A342', 'A343', 'A345', 'A346'],
  ['A388'],
  ['BCS1', 'BCS3'],
  [
    'B732',
    'B735',
    'B736',
    'B733',
    'B737',
    'B37M',
    'B734',
    'B738',
    'P8',
    'B38M',
    'B739',
    'B39M',
    'B3XM',
  ],
  ['B741', 'B742', 'B743', 'B74S', 'B74R', 'B74D', 'B744', 'B74F', 'BLCF', 'B748'],
  ['B752', 'B753'],
  ['B762', 'B763', 'B764'],
  ['B772', 'B77L', 'B773', 'B77W', 'B778', 'B779'],
  ['B788', 'B789', 'B78X'],
  ['DC93', 'DC95', 'B712', 'MD87', 'MD81', 'MD82', 'MD83', 'MD88', 'MD90'],
  ['DC10', 'MD11'],
  ['B461', 'B462', 'B463', 'RJ70', 'RJ85', 'RJ1H'],
  ['E170', 'E175', 'E75S', 'E75L', 'E190', 'E290', 'E195', 'E295'],
  ['E135', 'E140', 'E145', 'E45X'],
  ['CRJ1', 'CRJ2', 'CRJ7', 'CRJ9', 'CRJX'],
  ['F70', 'F100'],
  ['F27', 'F50'],
  ['AT43', 'AT44', 'AT45', 'AT46', 'AT72', 'AT73', 'AT75', 'AT76'],
  ['DH8A', 'DH8B', 'DH8C', 'DH8D'],
  ['SF34', 'SB20'],
  ['JS31', 'JS32', 'JS41'],
  ['D328', 'J328'],
  ['C150', 'C152', 'C172', 'C182', 'C206'],
  ['P28A', 'P28B', 'P28R', 'P28T'],
  ['SR20', 'SR22', 'S22T'],
  ['DA40', 'DA42', 'DA62'],
  ['TBM7', 'TBM8', 'TBM9'],
  ['BE9L', 'BE20', 'B350'],
  ['C510', 'C525', 'C25A', 'C25B', 'C25C', 'C550', 'C560', 'C56X'],
  ['CL30', 'CL35', 'CL60'],
  ['F2TH', 'F900', 'FA7X', 'FA8X'],
  ['GLF4', 'GLF5', 'GLF6', 'GL5T', 'GLEX', 'GL7T'],
];

/** The types that look like this one, the closest first; none for a type in no family. */
export function lookAlikes(type: string): string[] {
  const family = MODEL_FAMILIES.find((members) => members.includes(type));
  if (!family) return [];
  const at = family.indexOf(type);
  return family
    .map((member, i) => ({ member, away: Math.abs(i - at) }))
    .filter(({ away }) => away > 0)
    .sort((a, b) => a.away - b.away)
    .map(({ member }) => member);
}

/** The airline a callsign names: its three leading letters when a flight number follows. */
export function airlineOfCallsign(callsign: string): string | null {
  return /^([A-Z]{3})\d/.exec(callsign.trim().toUpperCase())?.[1] ?? null;
}

export interface ModelIndex {
  /** `type/airline` to model id. */
  painted: Map<string, string>;
  /** Type to the id of a model of that shape. */
  shapes: Map<string, string>;
}

/** Sorts the models for lookup. The first model named for a type or a paint is the one kept. */
export function indexModels(models: readonly MatchableModel[]): ModelIndex {
  const painted = new Map<string, string>();
  const shapes = new Map<string, string>();
  for (const model of models) {
    for (const { type, airline } of model.matches) {
      if (airline && !painted.has(`${type}/${airline}`))
        painted.set(`${type}/${airline}`, model.id);
      if (!shapes.has(type)) shapes.set(type, model.id);
    }
  }
  return { painted, shapes };
}

/**
 * The model for an aircraft type and airline, the first of: that airline's paint on the type,
 * its paint on a look-alike, the type's shape unpainted, a look-alike's shape unpainted. Null
 * when the packages have neither the type nor anything like it.
 */
export function matchModel(
  index: ModelIndex,
  type: string,
  airline: string | null
): ModelMatch | null {
  const candidates = [type, ...lookAlikes(type)];
  if (airline) {
    for (const candidate of candidates) {
      const paint = index.painted.get(`${candidate}/${airline}`);
      if (paint) return { id: paint, painted: true };
    }
  }
  for (const candidate of candidates) {
    const shape = index.shapes.get(candidate);
    if (shape) return { id: shape, painted: false };
  }
  return null;
}
