import { describe, expect, it } from 'vitest';
import { parseForest, pickTree, seededRandom, treeCards } from './forest';

// The head of X-Plane 12's `900 forests/broadleaf.for`.
const BROADLEAF = `A
800
FOREST

TEXTURE Global_trees.png

SCALE_X 1024
SCALE_Y 1024

SPACING 24.0 24.0
#tree	s	t	w	y	offset	%	h min	h max	quads	type	name
TREE	77	896	56	128	29	2	22	26	2	1	conifer 3
TREE	918	768	105	127	52	8	12	16	2	1	broadleaf 9
`;

describe('parseForest', () => {
  it('reads the texture, its scale and each tree', () => {
    const forest = parseForest(BROADLEAF);
    expect(forest?.texture).toBe('Global_trees.png');
    expect(forest?.scale).toEqual([1024, 1024]);
    expect(forest?.trees).toHaveLength(2);
    expect(forest?.trees[1]).toEqual({
      s: 918,
      t: 768,
      width: 105,
      height: 127,
      trunk: 52,
      share: 8,
      minHeight: 12,
      maxHeight: 16,
    });
  });

  it('is null for a file with no tree', () => {
    expect(
      parseForest('A\n800\nFOREST\nTEXTURE trees.png\nSCALE_X 1024\nSCALE_Y 1024\n')
    ).toBeNull();
  });
});

describe('pickTree', () => {
  it('picks by share, the same way for the same seed', () => {
    const forest = parseForest(BROADLEAF)!;
    const random = seededRandom(7);
    const picks = Array.from({ length: 400 }, () => pickTree(forest, random).share);
    const common = picks.filter((share) => share === 8).length;
    expect(common).toBeGreaterThan(280);
    expect(common).toBeLessThan(360);
    const again = seededRandom(7);
    expect(pickTree(forest, again).share).toBe(picks[0]);
  });
});

describe('treeCards', () => {
  it('stands two crossed cards on the ground, as tall as asked, the trunk at its place', () => {
    const forest = parseForest(BROADLEAF)!;
    const tree = forest.trees[1]!;
    const { positions, uvs } = treeCards(
      { tree, x: 10, z: -20, height: 12.7, turned: 0 },
      forest.scale
    );
    expect(positions).toHaveLength(36);
    expect(uvs).toHaveLength(24);
    const ys = positions.filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBeCloseTo(12.7);
    // The first card runs along x: 10.5 m wide, 5.2 m of it left of the trunk.
    expect(positions[0]).toBeCloseTo(10 - 5.2);
    expect(positions[3]).toBeCloseTo(10 + 5.3);
    expect(uvs[0]).toBeCloseTo(918 / 1024);
    expect(uvs[1]).toBeCloseTo(768 / 1024);
  });
});
