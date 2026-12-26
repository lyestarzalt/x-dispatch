import type { AchievementGroup, AchievementId } from '@/types/achievements';

/** One drawn element of a medal. `paint` picks stroke or fill in the metal's engraving colour. */
export interface MedalMark {
  tag: 'path' | 'circle' | 'ellipse' | 'rect' | 'polygon' | 'text';
  attrs: Record<string, string | number>;
  paint: 'stroke' | 'fill';
  /** Stroke width when not the default 2.4. */
  width?: number;
  text?: string;
}

export interface MedalMetal {
  face: string;
  edge: string;
  ink: string;
}

/** Bronze, silver, gold. */
export const MEDAL_METALS: readonly MedalMetal[] = [
  { face: 'oklch(0.62 0.09 58)', edge: 'oklch(0.43 0.08 52)', ink: 'oklch(0.3 0.06 50)' },
  { face: 'oklch(0.8 0.012 250)', edge: 'oklch(0.56 0.018 250)', ink: 'oklch(0.34 0.02 250)' },
  { face: 'oklch(0.83 0.13 92)', edge: 'oklch(0.62 0.12 78)', ink: 'oklch(0.38 0.08 70)' },
];

/** A medal not earned yet: a dark blank. */
export const MEDAL_UNLIT: MedalMetal = {
  face: 'oklch(0.2 0.02 250)',
  edge: 'oklch(0.26 0.02 250)',
  ink: 'oklch(0.3 0.02 250)',
};

/** Ribbon hue per group, from the app's category ring. */
export const MEDAL_GROUP_HUE: Record<AchievementGroup, number> = {
  milestones: 227,
  skill: 85,
  places: 150,
  feats: 325,
};

export const MEDAL_VIEWBOX = { width: 72, height: 100 } as const;
/** Centre of the medallion under the ribbon. */
export const MEDAL_CENTRE = { x: 36, y: 68 } as const;
export const MEDAL_RIBBON = 'M19,0H53V30L36,42L19,30Z';

/** The lighter stripes on the ribbon: four patterns, so neighbours differ. */
export function medalRibbonStripes(variant: number): string[] {
  switch (((variant % 4) + 4) % 4) {
    case 0:
      return ['M30,0h12V38l-6,4l-6,-4Z'];
    case 1:
      return ['M33.5,0h5V39l-2.5,4l-2.5,-4Z'];
    case 2:
      return ['M19,0h6V34l-6,-4ZM47,0h6V30l-6,4Z'];
    default:
      return ['M31,0h10V39l-5,4l-5,-4Z'];
  }
}

const star = Array.from({ length: 16 }, (_, n) => {
  const r = n % 2 ? 22 : 27;
  const a = (Math.PI / 8) * n;
  return `${(r * Math.sin(a)).toFixed(2)},${(-r * Math.cos(a)).toFixed(2)}`;
}).join(' ');

/** The medal's outline says its group: round, star, shield, hexagon. */
export function medalOutline(group: AchievementGroup): Pick<MedalMark, 'tag' | 'attrs'> {
  switch (group) {
    case 'milestones':
      return { tag: 'circle', attrs: { r: 25 } };
    case 'skill':
      return { tag: 'polygon', attrs: { points: star } };
    case 'places':
      return { tag: 'path', attrs: { d: 'M-22,-24H22V4C22,16 12,23 0,28C-12,23 -22,16 -22,4Z' } };
    case 'feats':
      return {
        tag: 'polygon',
        attrs: { points: '0,-27 23.4,-13.5 23.4,13.5 0,27 -23.4,13.5 -23.4,-13.5' },
      };
  }
}

const stroke = (d: string, width?: number): MedalMark => ({
  tag: 'path',
  attrs: { d },
  paint: 'stroke',
  width,
});
const fill = (d: string): MedalMark => ({ tag: 'path', attrs: { d }, paint: 'fill' });
const ring = (r: number, width?: number, cx = 0, cy = 0): MedalMark => ({
  tag: 'circle',
  attrs: { r, cx, cy },
  paint: 'stroke',
  width,
});
const dot = (r: number, cx = 0, cy = 0): MedalMark => ({
  tag: 'circle',
  attrs: { r, cx, cy },
  paint: 'fill',
});
const bar = (x: number, y: number, width: number, height: number): MedalMark => ({
  tag: 'rect',
  attrs: { x, y, width, height },
  paint: 'fill',
});
const label = (text: string, y: number, fontSize: number): MedalMark => ({
  tag: 'text',
  attrs: { y, fontSize, fontWeight: 700, textAnchor: 'middle' },
  paint: 'fill',
  text,
});

/** What is engraved on each medal, drawn in a 32-unit box around 0,0. */
const EMBLEMS: Record<AchievementId, MedalMark[]> = {
  stripes: [-12, -5, 2, 9].map((y) => bar(-11, y, 22, 4)),
  clearedToLand: [stroke('M-5,-14H5L11,14H-11Z'), stroke('M0,-10V-6M0,-2V4M0,8V13')],
  greatCircle: [ring(13, 1.4), stroke('M-12,5Q0,-17 12,5', 3)],
  stayCurrent: [
    ring(13),
    ...Array.from({ length: 12 }, (_, n): MedalMark => ({
      tag: 'path',
      attrs: { d: 'M0,-13V-10', transform: `rotate(${n * 30})` },
      paint: 'stroke',
      width: 1.4,
    })),
    stroke('M0,-8V0H6'),
  ],
  greaser: [stroke('M-13,10H13'), ring(4.4, undefined, 0, 4.6), stroke('M0,0V-13M-7,-13H7')],
  inTheGroove: [stroke('M-14,0L12,-7L7,0L12,7Z'), stroke('M-14,0H7', 1.4)],
  deadCentre: [ring(8), stroke('M0,-14V-4M0,4V14M-14,0H-4M4,0H14'), dot(2.2)],
  onTheNumbers: [label('27', 4, 19), ...[-10, -5, 0, 5, 10].map((x) => bar(x - 1.4, 8, 2.8, 6))],
  captainsOnly: [stroke('M-14,9L-5,-9L1,1L5,-5L14,9Z'), stroke('M-9,13H9')],
  thinAir: [stroke('M-12,11L0,-13L12,11Z'), stroke('M-5.5,-2L-2,1.5L0,-1.5L2,1.5L5.5,-2', 1.6)],
  passport: [
    ring(13),
    { tag: 'ellipse', attrs: { rx: 5.5, ry: 13 }, paint: 'stroke', width: 1.4 },
    stroke('M-13,0H13M-11,-7H11M-11,7H11', 1.4),
  ],
  pinsOnTheMap: [
    ...(
      [
        [-10, -7],
        [9, -10],
        [11, 7],
        [-6, 10],
      ] as const
    ).flatMap(([x, y]) => [stroke(`M0,0L${x},${y}`, 1.4), dot(2.6, x, y)]),
    dot(3.4),
  ],
  typeRatings: [
    { tag: 'ellipse', attrs: { rx: 2.6, ry: 13.5 }, paint: 'fill' },
    fill('M-14,4L0,-4L14,4V7L0,2L-14,7Z'),
    fill('M-6,13L0,9L6,13V15L0,13L-6,15Z'),
  ],
  nightRating: [fill('M6,-12A12.5,12.5 0 1 0 6,12A15,15 0 0 1 6,-12Z'), dot(1.6, 9, -7)],
  longHaul: [
    stroke('M-13,8Q0,-16 13,8'),
    dot(2.6, -13, 8),
    dot(2.6, 13, 8),
    {
      tag: 'path',
      attrs: { d: 'M-13,13H13', strokeDasharray: '2 3' },
      paint: 'stroke',
      width: 1.4,
    },
  ],
  // A circuit flown back to the runway it left.
  returnToField: [
    bar(-3, 5, 6, 9),
    stroke('M3,5V-4A7,7 0 1 0 -11,-4V9'),
    stroke('M-14,6L-11,10L-8,6', 1.6),
  ],
  // The ground, and a path that touches it twice.
  touchAndGo: [stroke('M-14,11H14', 1.4), stroke('M-14,-8Q-9,11 -4,11Q1,-6 6,11Q10,2 14,-10')],
  // A snowflake.
  arcticChristmas: [0, 60, 120].map((angle): MedalMark => ({
    tag: 'path',
    attrs: {
      d: 'M0,-14V14M-4,-10L0,-6L4,-10M-4,10L0,6L4,10',
      transform: `rotate(${angle})`,
    },
    paint: 'stroke',
    width: 1.8,
  })),
};

const HIDDEN_EMBLEM: MedalMark[] = [label('?', 7, 20)];

/** The engraving for an achievement, or the question mark of one still hidden. */
export function medalEmblem(id: AchievementId | null): MedalMark[] {
  return id === null ? HIDDEN_EMBLEM : EMBLEMS[id];
}

/** Which metal a held level shows. An achievement with a single level is gold. */
export function medalMetal(level: number, levelCount: number): MedalMetal {
  if (level <= 0) return MEDAL_UNLIT;
  const index = levelCount === 1 ? 2 : Math.min(level, MEDAL_METALS.length) - 1;
  return MEDAL_METALS[index]!;
}

/** Index into bronze, silver, gold for a level, with the same single-level rule. */
export function metalIndex(level: number, levelCount: number): 0 | 1 | 2 {
  if (levelCount === 1) return 2;
  return (Math.max(1, Math.min(level, 3)) - 1) as 0 | 1 | 2;
}
