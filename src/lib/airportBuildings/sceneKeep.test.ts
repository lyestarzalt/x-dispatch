import { describe, expect, it } from 'vitest';
import type { AirportScene } from './loadAirportScene';
import { sceneBytes, scenesToForget } from './sceneKeep';

const MB = 1024 * 1024;

describe('scenesToForget', () => {
  it('keeps the most recently seen airports that fit the budget', () => {
    const kept = [
      { icao: 'EDDF', bytes: 220 * MB, seenAt: 1 },
      { icao: 'DAAG', bytes: 67 * MB, seenAt: 3 },
      { icao: 'LOWI', bytes: 10 * MB, seenAt: 2 },
    ];
    // Algiers and Innsbruck fit; Frankfurt, seen longest ago, would go over.
    expect(scenesToForget(kept, null, 250 * MB)).toEqual(['EDDF']);
  });

  it('lets go of everything older than the first that does not fit', () => {
    const kept = [
      { icao: 'LOWI', bytes: 10 * MB, seenAt: 1 },
      { icao: 'EDDF', bytes: 220 * MB, seenAt: 2 },
      { icao: 'OMDB', bytes: 200 * MB, seenAt: 3 },
    ];
    expect(scenesToForget(kept, null, 300 * MB)).toEqual(['EDDF', 'LOWI']);
  });

  it('never lets go of the airport on screen, and does not count it', () => {
    const kept = [
      { icao: 'EDDF', bytes: 220 * MB, seenAt: 1 },
      { icao: 'OMDB', bytes: 200 * MB, seenAt: 2 },
    ];
    expect(scenesToForget(kept, 'OMDB', 300 * MB)).toEqual([]);
  });

  it('keeps no more than the most asked for, however small they are', () => {
    const kept = [1, 2, 3, 4].map((seenAt) => ({ icao: `A${seenAt}`, bytes: MB, seenAt }));
    expect(scenesToForget(kept, null, 300 * MB, 3)).toEqual(['A1']);
  });
});

describe('sceneBytes', () => {
  it('adds up triangles, places and textures', () => {
    const scene = {
      origin: { latitude: 0, longitude: 0 },
      textures: { wall: { format: 'png', data: new Uint8Array(100) } },
      walls: [],
      objects: [
        {
          pieces: [
            {
              positions: new Float32Array(9),
              normals: new Int8Array(9),
              uvs: new Float32Array(6),
              indices: new Uint16Array(3),
            },
          ],
          places: new Float32Array(4),
          anchors: new Float32Array(2),
          lamps: new Float32Array(0),
        },
      ],
      triangles: 1,
      skipped: 0,
    } as unknown as AirportScene;
    expect(sceneBytes(scene)).toBe(100 + 36 + 9 + 24 + 6 + 16 + 8);
    expect(sceneBytes(null)).toBe(0);
  });
});
