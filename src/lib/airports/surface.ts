/**
 * apt.dat surface codes (rows 100, 102 and 110, and a runway's shoulder), as the 12.00
 * specification lists them. X-Plane 12 added shades of asphalt (20–38) and of concrete (50–57)
 * beside the nine older codes; each of them is still asphalt or concrete.
 */

export type SurfaceKind =
  | 'asphalt'
  | 'concrete'
  | 'grass'
  | 'dirt'
  | 'gravel'
  | 'lakebed'
  | 'water'
  | 'snow'
  | 'transparent';

const OLDER_CODES: Readonly<Record<number, SurfaceKind>> = {
  1: 'asphalt',
  2: 'concrete',
  3: 'grass',
  4: 'dirt',
  5: 'gravel',
  12: 'lakebed',
  13: 'water',
  14: 'snow',
  15: 'transparent',
};

/** What a surface code is made of; null for a code the specification does not list. */
export function surfaceKind(code: number): SurfaceKind | null {
  if (code >= 20 && code <= 38) return 'asphalt';
  if (code >= 50 && code <= 57) return 'concrete';
  return OLDER_CODES[code] ?? null;
}

/**
 * The asphalt codes of each shade, lightest first, and the concrete ones. Within a shade the
 * specification lists the looks in this order: for asphalt seamed, patched, plain, worn; for
 * concrete uniform, dirty, worn. Codes 1 and 2 are the first look of the middle shade.
 */
const ASPHALT_SHADES = [
  [20, 21, 22, 23],
  [1, 24, 25, 26],
  [27, 28, 29, 30],
  [31, 32, 33, 34],
  [35, 36, 37, 38],
] as const;
const CONCRETE_SHADES = [
  [50, 51, 52],
  [2, 53, 54],
  [55, 56, 57],
] as const;
/** The letter X-Plane's pavement files give each look, in the specification's order. */
const ASPHALT_LOOKS = ['b', 'd', 'a', 'c'] as const;
const CONCRETE_LOOKS = ['a', 'c', 'b'] as const;

const PAVEMENT_BY_CODE = new Map<number, string>();
ASPHALT_SHADES.forEach((codes, shade) =>
  codes.forEach((code, look) =>
    PAVEMENT_BY_CODE.set(code, `asphalt_${shade + 1}${ASPHALT_LOOKS[look]}`)
  )
);
CONCRETE_SHADES.forEach((codes, shade) =>
  codes.forEach((code, look) =>
    PAVEMENT_BY_CODE.set(code, `concrete_${shade + 1}${CONCRETE_LOOKS[look]}`)
  )
);

/**
 * The name X-Plane gives the pavement a hard surface code is drawn with (`asphalt_2b`,
 * `concrete_1a`): the stem of its files under `sim objects/apt_pavement`. Null for a surface
 * that is not asphalt or concrete.
 */
export function pavementName(code: number): string | null {
  return PAVEMENT_BY_CODE.get(code) ?? null;
}

const SOFT_GRAIN: ReadonlySet<SurfaceKind> = new Set([
  'grass',
  'dirt',
  'gravel',
  'lakebed',
  'snow',
]);

/**
 * The ground texture a surface code is drawn with: a pavement's name, or the kind of a soft
 * surface that X-Plane has a texture for. Null for water, the transparent surface and unknown
 * codes.
 */
export function surfaceTextureName(code: number): string | null {
  const pavement = pavementName(code);
  if (pavement) return pavement;
  const kind = surfaceKind(code);
  return kind && SOFT_GRAIN.has(kind) ? kind : null;
}

/**
 * The pavements X-Plane has a second picture of for runways. Every other hard surface is the
 * same picture on a runway and a taxiway; the grass, dirt, gravel and snow runway pictures are
 * strips that run along the runway, which a tiled map pattern cannot follow, so those keep
 * the taxiway one.
 */
const RUNWAY_TEXTURES: Readonly<Record<string, string>> = { concrete_3a: 'concrete_3a_rwy' };

/** The ground texture of a surface code on a runway, its overruns and blast pads. */
export function runwayTextureName(code: number): string | null {
  const name = surfaceTextureName(code);
  return name === null ? null : (RUNWAY_TEXTURES[name] ?? name);
}

/** Every name `surfaceTextureName` and `runwayTextureName` give. */
export const SURFACE_TEXTURE_NAMES: readonly string[] = [
  ...new Set(PAVEMENT_BY_CODE.values()),
  ...SOFT_GRAIN,
  ...Object.values(RUNWAY_TEXTURES),
].sort();

const RANK: readonly (SurfaceKind | null)[] = [
  'asphalt',
  'concrete',
  'grass',
  'dirt',
  'gravel',
  'lakebed',
  'water',
  'snow',
  'transparent',
  null,
];

/** Orders surfaces from the best to land on to the worst: a lower figure is a better surface. */
export function surfaceRank(code: number): number {
  return RANK.indexOf(surfaceKind(code));
}
