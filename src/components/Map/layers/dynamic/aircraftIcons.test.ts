import type * as maplibregl from 'maplibre-gl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureAircraftIcons, ensureFallbackIcon } from './aircraftIcons';

/**
 * A map whose style can be torn down mid-test. MapLibre's `remove()` leaves
 * `style` null, and `hasImage` then throws exactly what Sentry X-DISPATCH-9T saw.
 */
function removableMap() {
  const map = {
    style: {} as object | null,
    hasImage: vi.fn((): boolean => {
      if (!map.style) throw new TypeError("Cannot read properties of null (reading 'getImage')");
      return false;
    }),
    addImage: vi.fn(),
  };
  return map;
}

/** Stand-ins for the browser APIs the SVG rasterizer uses, enough to return image data. */
function stubBrowserRendering(onFetch: () => void) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      onFetch();
      return { ok: true, text: async () => '<svg xmlns="http://www.w3.org/2000/svg"/>' };
    })
  );
  vi.stubGlobal(
    'DOMParser',
    class {
      parseFromString() {
        return {
          querySelector: () => null,
          querySelectorAll: () => [],
          documentElement: { setAttribute: () => undefined },
        };
      }
    }
  );
  vi.stubGlobal(
    'XMLSerializer',
    class {
      serializeToString() {
        return '<svg/>';
      }
    }
  );
  vi.stubGlobal(
    'Image',
    class {
      onload: (() => void) | null = null;
      set src(_url: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
  );
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({
        drawImage: () => undefined,
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4),
        }),
      }),
    }),
  });
}

describe('aircraft icons on a map removed while they load', () => {
  let map: ReturnType<typeof removableMap>;

  beforeEach(() => {
    map = removableMap();
    stubBrowserRendering(() => {
      map.style = null;
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // X-DISPATCH-9T: the fallback silhouette finished loading after the map was gone.
  it('drops the fallback icon instead of throwing', async () => {
    await expect(ensureFallbackIcon(map as unknown as maplibregl.Map)).resolves.toBeUndefined();
    expect(map.addImage).not.toHaveBeenCalled();
  });

  it('drops a type icon instead of throwing', async () => {
    await expect(
      ensureAircraftIcons(map as unknown as maplibregl.Map, ['B738'])
    ).resolves.toBeUndefined();
    expect(map.addImage).not.toHaveBeenCalled();
  });

  it('still adds the icon when the map stays', async () => {
    const kept = removableMap();
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      text: async () => '<svg xmlns="http://www.w3.org/2000/svg"/>',
    }));
    await ensureFallbackIcon(kept as unknown as maplibregl.Map);
    expect(kept.addImage).toHaveBeenCalledTimes(1);
  });
});

// Every network traffic refresh (15 s) asked again for the shape of each type with no
// file (T154, CL60, GLEX...): a failed fetch per type per refresh, all session long.
describe('aircraft types with no silhouette', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks for a missing shape once, not on every traffic refresh', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      return { ok: false, status: 404, text: async () => '' };
    });
    const map = removableMap();
    for (let refresh = 0; refresh < 5; refresh++) {
      await ensureAircraftIcons(map as unknown as maplibregl.Map, ['T154', 'GLEX']);
    }
    expect(asked.filter((u) => u.endsWith('/T154.svg'))).toHaveLength(1);
    expect(asked.filter((u) => u.endsWith('/GLEX.svg'))).toHaveLength(1);
    expect(map.addImage).not.toHaveBeenCalled();
  });

  it('asks again after a fetch that failed outright, which may pass next time', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls++;
      throw new TypeError('Failed to fetch');
    });
    const map = removableMap();
    await ensureAircraftIcons(map as unknown as maplibregl.Map, ['C680']);
    await ensureAircraftIcons(map as unknown as maplibregl.Map, ['C680']);
    expect(calls).toBe(2);
  });
});
