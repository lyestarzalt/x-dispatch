import type * as maplibregl from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import { airportGroundShown, keepAirportGroundInPlace } from './AirportGroundLayer';

/**
 * A map as far as layer order goes. As MapLibre's, its `getStyle()` leaves out custom layers
 * (the painted signs are one), while `getLayersOrder()` and `getLayer()` know them.
 */
function fakeMap(order: string[], custom: string[]) {
  let moves = 0;
  const map = {
    getStyle: () => ({ layers: order.filter((id) => !custom.includes(id)).map((id) => ({ id })) }),
    getLayersOrder: () => [...order],
    getLayer: (id: string) => (order.includes(id) ? { id } : undefined),
    moveLayer: (id: string, before?: string) => {
      moves++;
      order.splice(order.indexOf(id), 1);
      const at = before ? order.indexOf(before) : -1;
      if (at < 0) order.push(id);
      else order.splice(at, 0, id);
    },
  };
  return { map: map as unknown as maplibregl.Map, order, moves: () => moves };
}

/** OMDB's ground as it lies on the map once drawn, painted signs included. */
const OMDB_IN_PLACE = [
  'airport-ground-terrain',
  'airport-ground-terrain-grain',
  'airport-pavements',
  'airport-pavements-grain',
  'airport-ground',
  'airport-ground-grain',
  'airport-ground-paint',
  'airport-ground-signs',
  'airport-ground-lines-border',
  'airport-ground-lines',
  'airport-boundaries',
  'airport-runways',
];

describe('keepAirportGroundInPlace', () => {
  it('moves nothing when the ground is in place, painted signs among it', () => {
    // Each move makes the map draw again and call this again: a move here never ends.
    const { map, order, moves } = fakeMap([...OMDB_IN_PLACE], ['airport-ground-signs']);
    keepAirportGroundInPlace(map);
    expect(moves()).toBe(0);
    expect(order).toEqual(OMDB_IN_PLACE);
  });

  it('puts the ground back over the pavement when the airport was drawn after it', () => {
    const { map, order, moves } = fakeMap(
      [
        'airport-ground',
        'airport-ground-grain',
        'airport-ground-paint',
        'airport-ground-signs',
        'airport-ground-lines-border',
        'airport-ground-lines',
        'airport-ground-terrain',
        'airport-ground-terrain-grain',
        'airport-pavements',
        'airport-pavements-grain',
        'airport-boundaries',
        'airport-runways',
      ],
      ['airport-ground-signs']
    );
    keepAirportGroundInPlace(map);
    expect(order).toEqual(OMDB_IN_PLACE);
    const after = moves();
    keepAirportGroundInPlace(map);
    expect(moves()).toBe(after);
  });
});

describe('airportGroundShown', () => {
  it('is true while the ground and its lines are on the map', () => {
    expect(airportGroundShown(fakeMap([...OMDB_IN_PLACE], ['airport-ground-signs']).map)).toBe(
      true
    );
  });

  it('is false once a basemap change has left only the painted signs', () => {
    // Seen at LFMN: the signs' layer was still listed, the ground and lines were gone.
    const left = ['airport-pavements', 'airport-ground-signs', 'airport-runways'];
    expect(airportGroundShown(fakeMap(left, ['airport-ground-signs']).map)).toBe(false);
  });
});
