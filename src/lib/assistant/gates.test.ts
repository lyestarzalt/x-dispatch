import { describe, expect, it } from 'vitest';
import type { StartupLocation } from '@/types/apt';
import { GATE_LIST_DEFAULT, gatesNamed, listGates } from './gates';

function gate(name: string, size?: string, use?: string, airlines?: string[]): StartupLocation {
  return {
    latitude: 51.47,
    longitude: -0.45,
    heading: 90,
    location_type: 'gate',
    airplane_types: 'jets',
    name,
    icaoWidthCode: size,
    operationType: use,
    airlines,
  };
}

// The shapes found at EGLL: a name used twice with two sizes, repeated
// "Maintenance Area", cargo stands, and gates with no airline list.
const EGLL = [
  gate('236', 'E', 'airline'),
  gate('236', 'F', 'airline', ['baw', 'afr']),
  gate('544', 'F', 'airline', ['baw']),
  gate('501 ', 'C', 'airline', ['baw']),
  gate('453', 'F', 'cargo'),
  gate('Maintenance Area', 'D', 'airline'),
  gate('Maintenance Area', 'C', 'airline'),
  gate('Old stand'),
];

describe('listGates', () => {
  it('numbers gates by their place in the airport list and trims names', () => {
    const { gates, gates_total } = listGates(EGLL, {});
    expect(gates_total).toBe(8);
    expect(gates[3]).toEqual({
      gate: 4,
      name: '501',
      size: 'C',
      use: 'airline',
      airlines: ['baw'],
    });
    expect(gates[7]).toEqual({ gate: 8, name: 'Old stand', size: null, use: 'none' });
  });

  it('fits_size keeps that size and larger, smallest first, and drops unknown sizes', () => {
    const { gates } = listGates(EGLL, { fits_size: 'E' });
    expect(gates.map((g) => [g.gate, g.size])).toEqual([
      [1, 'E'],
      [2, 'F'],
      [3, 'F'],
      [5, 'F'],
    ]);
  });

  it('combines use, airline and search', () => {
    expect(listGates(EGLL, { use: 'cargo' }).gates.map((g) => g.gate)).toEqual([5]);
    expect(listGates(EGLL, { airline: 'BAW', fits_size: 'F' }).gates.map((g) => g.gate)).toEqual([
      2, 3,
    ]);
    expect(listGates(EGLL, { search: 'maint' }).gates.map((g) => g.gate)).toEqual([6, 7]);
  });

  it('cuts a long list and says what is in the rest', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      gate(`${i + 1}`, i < 40 ? 'C' : 'E', 'airline')
    );
    const list = listGates(many, {});
    expect(list.gates).toHaveLength(GATE_LIST_DEFAULT);
    expect(list.gates_matching).toBe(60);
    expect(list.summary?.by_size).toEqual({ C: 40, E: 20 });
    expect(listGates(many, { limit: 100 }).summary).toBeUndefined();
  });
});

describe('gatesNamed', () => {
  it('finds every gate sharing a name, ignoring case and padding', () => {
    expect(gatesNamed(EGLL, '236')).toEqual([0, 1]);
    expect(gatesNamed(EGLL, 'maintenance area')).toEqual([5, 6]);
    expect(gatesNamed(EGLL, '501')).toEqual([3]);
    expect(gatesNamed(EGLL, '999')).toEqual([]);
  });
});
