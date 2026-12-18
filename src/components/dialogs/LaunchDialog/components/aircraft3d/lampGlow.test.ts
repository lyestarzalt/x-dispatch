import { describe, expect, it } from 'vitest';
import type { AircraftLight } from '@/types/aircraftModel';
import { flashAt, isStowed, lampBeams, lampCards } from './lampGlow';

const lamp = (given: Partial<AircraftLight>): AircraftLight => ({
  kind: 'landing',
  position: [0, 0, 0],
  color: [1, 1, 1],
  intensity: 20000,
  direction: [0, 0, -1],
  coneCos: 0.97,
  ...given,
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
  it('draws a lamp as one disc the size of its lens, at the candela it declares', () => {
    const [card, ...rest] = lampCards([lamp({ intensity: 200000 })]);
    expect(rest).toHaveLength(0);
    expect(card?.intensity).toBe(200000);
    expect(card?.radius).toBeCloseTo(0.1);
    const [nav] = lampCards([lamp({ kind: 'navigation', intensity: 250 })]);
    expect(nav?.radius).toBeLessThan(card?.radius ?? 0);
  });

  it('takes a typical figure for a lamp that states none', () => {
    expect(lampCards([lamp({ intensity: null })])[0]?.intensity).toBe(200000);
  });

  it('keeps every diode of an LED lamp where it is, each at its own candela', () => {
    const diodes = [0, 0.04, 0.08].map((x) => lamp({ position: [x, 0, 0] }));
    const cards = lampCards([...diodes, lamp({ position: [4, 0, 0] })]);
    expect(cards).toHaveLength(4);
    expect(cards.slice(0, 3).map((card) => [card.position[0], card.intensity])).toEqual([
      [0, 20000],
      [0.04, 20000],
      [0.08, 20000],
    ]);
    expect(cards[0]?.radius).toBeLessThan(cards[3]?.radius ?? 0);
  });

  it('keeps apart lamps of different kinds or aims that share a housing', () => {
    const cards = lampCards([
      lamp({}),
      lamp({ kind: 'taxi' }),
      lamp({ direction: [1, 0, 0] }),
      lamp({ direction: null, coneCos: -1 }),
    ]);
    expect(cards).toHaveLength(4);
  });
});

describe('lampBeams', () => {
  it('gives an LED lamp one beam, its diodes together, from their middle', () => {
    const diodes = [0, 0.04, 0.08].map((x) => lamp({ position: [x, 0, 0] }));
    const [beam, ...rest] = lampBeams(diodes);
    expect(rest).toHaveLength(0);
    expect(beam?.intensity).toBe(60000);
    expect(beam?.position[0]).toBeCloseTo(0.04);
  });

  it('throws beams from landing and taxi lamps only, the strongest first', () => {
    const beams = lampBeams([
      lamp({ kind: 'taxi', intensity: 50000, position: [5, 0, 0] }),
      lamp({ kind: 'navigation', intensity: 250, position: [9, 0, 0] }),
      lamp({ intensity: 765000, position: [-5, 0, 0] }),
      lamp({ direction: null, coneCos: -1, position: [0, 3, 0] }),
    ]);
    expect(beams.map((beam) => beam.intensity)).toEqual([765000, 50000]);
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
