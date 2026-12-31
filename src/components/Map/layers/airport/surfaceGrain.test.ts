import type * as maplibregl from 'maplibre-gl';
import { describe, expect, it, vi } from 'vitest';
import { ensureSurfaceGrainImages, surfaceGrainLayer, watchSurfaceGrain } from './surfaceGrain';

describe('surfaceGrainLayer', () => {
  it('gives a runway the runway picture of dark concrete', () => {
    const picture = (use: 'pavement' | 'runway') => {
      const pattern = surfaceGrainLayer('grain', 'source', use).paint?.[
        'fill-pattern'
      ] as unknown[];
      return pattern[pattern.indexOf(55) + 1];
    };
    expect(picture('runway')).toBe('surface-grain-concrete_3a_rwy');
    expect(picture('pavement')).toBe('surface-grain-concrete_3a');
  });

  it('patterns each surface with its own texture and leaves water and unknown codes out', () => {
    const layer = surfaceGrainLayer('grain', 'source');
    const pattern = layer.paint?.['fill-pattern'] as unknown[];
    // Tokyo Haneda's code 35 is X-Plane's near-black asphalt.
    expect(pattern[pattern.indexOf(35) + 1]).toBe('surface-grain-asphalt_5b');
    expect(pattern[pattern.indexOf(3) + 1]).toBe('surface-grain-grass');
    expect(pattern).not.toContain(13);
    expect(pattern).not.toContain(15);
    const codes = (layer.filter as unknown[])[2] as [string, number[]];
    expect(codes[1]).toContain(35);
    expect(codes[1]).not.toContain(13);
  });
});

/** A map that keeps its images and lets a test raise `styleimagemissing`. */
function fakeMap() {
  const images = new Map<string, { width: number }>();
  let missing: ((event: { id: string }) => void) | null = null;
  const map = {
    style: {},
    on: (_: string, handler: (event: { id: string }) => void) => {
      missing = handler;
    },
    hasImage: (id: string) => images.has(id),
    addImage: (id: string, image: { width: number }) => images.set(id, image),
    removeImage: (id: string) => images.delete(id),
  };
  return {
    map: map as unknown as maplibregl.Map,
    images,
    ask: (id: string) => missing?.({ id }),
  };
}

describe('ensureSurfaceGrainImages', () => {
  it('puts a clear dot first, then the texture once it is read', async () => {
    const { map, images, ask } = fakeMap();
    const load = vi.fn(() =>
      Promise.resolve({ width: 128, height: 128, rgba: new Uint8Array(128 * 128 * 4) })
    );
    ensureSurfaceGrainImages(map, load);

    ask('surface-grain-asphalt_5b');
    expect(images.get('surface-grain-asphalt_5b')?.width).toBe(1);
    await vi.waitFor(() => expect(images.get('surface-grain-asphalt_5b')?.width).toBe(128));
    expect(load).toHaveBeenCalledWith('asphalt_5b');
  });

  it('keeps the clear dot for a texture X-Plane does not have, and ignores other images', async () => {
    const { map, images, ask } = fakeMap();
    const load = vi.fn(() => Promise.resolve(null));
    ensureSurfaceGrainImages(map, load);

    ask('morse-ABC');
    expect(images.size).toBe(0);
    ask('surface-grain-snow');
    await Promise.resolve();
    expect(images.get('surface-grain-snow')?.width).toBe(1);
  });

  it('answers a layer that asks before the loader has come', async () => {
    const { map, images, ask } = fakeMap();
    watchSurfaceGrain(map);
    ask('surface-grain-grass');
    expect(images.get('surface-grain-grass')?.width).toBe(1);

    const load = vi.fn(() =>
      Promise.resolve({ width: 64, height: 64, rgba: new Uint8Array(64 * 64 * 4) })
    );
    ensureSurfaceGrainImages(map, load);
    await vi.waitFor(() => expect(images.get('surface-grain-grass')?.width).toBe(64));
    expect(load).toHaveBeenCalledWith('grass');
  });
});
