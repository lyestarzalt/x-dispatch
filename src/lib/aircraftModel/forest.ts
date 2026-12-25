import type { Meters } from '@/types/units';

/** One tree picture of an X-Plane forest (`.for`), in pixels of the forest's texture. */
export interface ForestTree {
  /** Left edge and bottom edge of the picture, from the texture's bottom left. */
  s: number;
  t: number;
  width: number;
  height: number;
  /** Where the trunk stands, from the picture's left edge. */
  trunk: number;
  /** How often this tree is picked against the others. */
  share: number;
  minHeight: Meters;
  maxHeight: Meters;
}

export interface Forest {
  /** The texture the file names, beside it. */
  texture: string;
  /** The texture's size in the pixels the trees are given in. */
  scale: [number, number];
  trees: ForestTree[];
}

/**
 * The tree pictures of an X-Plane forest file: each `TREE` line is a rectangle of the texture
 * with the range of heights it is drawn at. Null when the file names no texture or no tree.
 */
export function parseForest(text: string): Forest | null {
  let texture: string | null = null;
  const scale: [number, number] = [0, 0];
  const trees: ForestTree[] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    const n = (i: number) => Number(t[i]);
    switch (t[0]) {
      case 'TEXTURE':
        texture = t.slice(1).join(' ').replace(/\\/g, '/');
        break;
      case 'SCALE_X':
        scale[0] = n(1);
        break;
      case 'SCALE_Y':
        scale[1] = n(1);
        break;
      case 'TREE': {
        const tree: ForestTree = {
          s: n(1),
          t: n(2),
          width: n(3),
          height: n(4),
          trunk: n(5),
          share: n(6),
          minHeight: n(7),
          maxHeight: n(8),
        };
        const sound = Object.values(tree).every(Number.isFinite);
        if (sound && tree.width > 0 && tree.height > 0 && tree.share > 0) trees.push(tree);
        break;
      }
    }
  }
  if (!texture || trees.length === 0 || !(scale[0] > 0) || !(scale[1] > 0)) return null;
  return { texture, scale, trees };
}

/** A tree standing somewhere: which picture, how tall, and how it is turned. */
export interface PlantedTree {
  tree: ForestTree;
  x: Meters;
  z: Meters;
  height: Meters;
  /** Radians. */
  turned: number;
}

/** Numbers from 0 up to 1 that are the same every time for the same seed (mulberry32). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Picks one of `items` by its share, with numbers from 0 up to 1. */
export function pickByShare<T extends { share: number }>(
  items: readonly T[],
  random: () => number
): T {
  const total = items.reduce((sum, item) => sum + item.share, 0);
  let left = random() * total;
  for (const item of items) {
    left -= item.share;
    if (left <= 0) return item;
  }
  return items[items.length - 1] as T;
}

/** Picks a tree by its share. */
export function pickTree(forest: Forest, random: () => number): ForestTree {
  return pickByShare(forest.trees, random);
}

/**
 * A planted tree as two upright cards crossed at the trunk, the way X-Plane draws a forest from
 * afar: 12 corners, with the texture coordinates of the tree's picture (v up from the bottom).
 */
export function treeCards(
  planted: PlantedTree,
  scale: [number, number]
): { positions: number[]; uvs: number[] } {
  const { tree, x, z, height, turned } = planted;
  const width = (height * tree.width) / tree.height;
  const left = -(tree.trunk / tree.width) * width;
  const right = left + width;
  const u0 = tree.s / scale[0];
  const u1 = (tree.s + tree.width) / scale[0];
  const v0 = tree.t / scale[1];
  const v1 = (tree.t + tree.height) / scale[1];
  const positions: number[] = [];
  const uvs: number[] = [];
  for (const angle of [turned, turned + Math.PI / 2]) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const corner = (along: number, up: number, u: number, v: number) => {
      positions.push(x + along * cos, up, z + along * sin);
      uvs.push(u, v);
    };
    corner(left, 0, u0, v0);
    corner(right, 0, u1, v0);
    corner(right, height, u1, v1);
    corner(left, 0, u0, v0);
    corner(right, height, u1, v1);
    corner(left, height, u0, v1);
  }
  return { positions, uvs };
}
