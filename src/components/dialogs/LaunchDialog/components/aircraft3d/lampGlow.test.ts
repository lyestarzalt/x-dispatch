import { describe, expect, it } from 'vitest';
import type { AircraftLight } from '@/types/aircraftModel';
import { flashAt, glowOf, isStowed, lampCards } from './lampGlow';

const lamp = (given: Partial<AircraftLight>): AircraftLight => ({
  kind: 'landing',
  position: [0, 0, 0],
  color: [1, 1, 1],
  intensity: 20000,
  direction: [0, 0, -1],
  coneCos: 0.97,
  ...given,
});

describe('glowOf', () => {
  it('draws a landing light larger and brighter than a position light', () => {
    const nav = glowOf(lamp({ kind: 'navigation', intensity: 250 }));
    const landing = glowOf(lamp({ intensity: 765000 }));
    expect(landing.radius).toBeGreaterThan(nav.radius * 3);
    expect(landing.strength).toBeGreaterThan(nav.strength * 3);
    expect(landing.radius).toBeLessThan(1.2);
  });

  it('takes a typical figure for a lamp that states none', () => {
    expect(glowOf(lamp({ intensity: null }))).toEqual(glowOf(lamp({ intensity: 200000 })));
  });
});

describe('flashAt', () => {
  it('flashes the beacon and the strobes in turn, once a second', () => {
    expect(flashAt(10.05)).toMatchObject({ beacon: true, strobe: false });
    expect(flashAt(10.3)).toMatchObject({ beacon: false, strobe: false });
    expect(flashAt(10.52)).toMatchObject({ beacon: false, strobe: true });
    expect(flashAt(10.9)).toMatchObject({ beacon: false, strobe: false });
  });

  it('says how long the present state lasts', () => {
    expect(flashAt(3.02).forS).toBeCloseTo(0.1);
    expect(flashAt(3.2).forS).toBeCloseTo(0.3);
    expect(flashAt(3.9).forS).toBeCloseTo(0.1);
  });
});

describe('lampCards', () => {
  it('draws a lone lamp as one card, heart and glare', () => {
    const [card, ...rest] = lampCards([lamp({ intensity: 200000 })]);
    expect(rest).toHaveLength(0);
    expect(card?.heart).toBeGreaterThan(0);
    expect(card?.glare).toBe(card?.heart);
  });

  it('keeps every diode of an LED lamp where it is, under one glare for them all', () => {
    const diodes = [0, 0.04, 0.08].map((x) => lamp({ position: [x, 0, 0] }));
    const cards = lampCards([...diodes, lamp({ position: [4, 0, 0] })]);
    expect(cards).toHaveLength(5);
    expect(cards.slice(0, 3).map((card) => [card.position[0], card.glare])).toEqual([
      [0, 0],
      [0.04, 0],
      [0.08, 0],
    ]);
    const glare = cards[3];
    expect(glare?.heart).toBe(0);
    expect(glare?.position[0]).toBeCloseTo(0.04);
    // The glare of 60 000 cd, not three times that of 20 000 cd.
    expect(glare?.glare).toBe(glowOf(lamp({ intensity: 60000 })).strength);
    expect(cards[4]?.glare).toBeGreaterThan(0);
  });

  it('keeps apart lamps of different kinds or aims that share a housing', () => {
    const cards = lampCards([
      lamp({}),
      lamp({ kind: 'taxi' }),
      lamp({ direction: [1, 0, 0] }),
      lamp({ direction: null, coneCos: -1 }),
    ]);
    expect(cards).toHaveLength(4);
    expect(cards.every((card) => card.heart > 0 && card.glare > 0)).toBe(true);
  });
});

describe('isStowed', () => {
  // The 737-800's retractable landing light under the left wing root, folded: 738lights.obj.
  const folded = lamp({ intensity: 765000, direction: [-0.39, -0.92, -0.07] });
  // Its fixed one in the wing root, aimed down the runway.
  const fixed = lamp({ intensity: 765000, direction: [-0.03, -0.06, -1] });

  it('tells a landing light folded to face the ground from one aimed ahead', () => {
    expect(isStowed(folded)).toBe(true);
    expect(isStowed(fixed)).toBe(false);
  });

  it('leaves alone a lamp that shines down by design or all round', () => {
    expect(isStowed(lamp({ kind: 'beacon', direction: [0, -1, 0] }))).toBe(false);
    expect(isStowed(lamp({ direction: null, coneCos: -1 }))).toBe(false);
  });

  it('draws nothing for a folded lamp', () => {
    expect(lampCards([folded, fixed])).toHaveLength(1);
  });
});
