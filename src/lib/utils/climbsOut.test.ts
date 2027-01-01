import { describe, expect, it } from 'vitest';
import { climbsOut } from './validation';

describe('climbsOut', () => {
  it('lets a name with dots in a row through', () => {
    for (const name of [
      'A320..v2',
      'Laminar Research/B738...old',
      'liveries\\KLM..2024',
      '..hidden',
      'end..',
    ]) {
      expect(climbsOut(name)).toBe(false);
    }
  });

  it('catches a part that is exactly two dots, with either separator', () => {
    for (const name of ['..', '../x', 'a/../b', 'a\\..\\b', 'a/..']) {
      expect(climbsOut(name)).toBe(true);
    }
  });
});
