import { describe, expect, it } from 'vitest';
import { treeBeltAt } from './treeBelt';

describe('treeBeltAt', () => {
  it('goes from taiga near the poles to tropical at the equator, the same in both hemispheres', () => {
    expect(treeBeltAt(69.7)).toBe('taiga'); // Tromso
    expect(treeBeltAt(51.5)).toBe('mixed'); // London
    expect(treeBeltAt(40.6)).toBe('broadleaf'); // New York
    expect(treeBeltAt(-33.9)).toBe('mediterranean'); // Sydney
    expect(treeBeltAt(1.4)).toBe('tropical'); // Singapore
    expect(treeBeltAt(-51.5)).toBe(treeBeltAt(51.5));
  });
});
