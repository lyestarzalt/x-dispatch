import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { restoreTerrainAfterContextLoss } from './contextRecovery';

type Handler = () => void;

function fakeMap(terrain: { source: string; exaggeration: number } | null) {
  const handlers: Record<string, Handler[]> = {};
  const listen = (type: string, handler: Handler) => {
    (handlers[type] ??= []).push(handler);
  };
  const calls: unknown[] = [];
  const map = {
    on: listen,
    once: listen,
    getTerrain: () => terrain,
    setTerrain: (value: unknown) => {
      calls.push(value);
    },
  };
  const fire = (type: string) => (handlers[type] ?? []).splice(0).forEach((h) => h());
  return {
    map: map as unknown as Parameters<typeof restoreTerrainAfterContextLoss>[0],
    fire,
    calls,
  };
}

describe('restoreTerrainAfterContextLoss', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sets the same terrain anew once the restored map has settled', () => {
    const terrain = { source: 'terrain-dem', exaggeration: 1 };
    const { map, fire, calls } = fakeMap(terrain);
    restoreTerrainAfterContextLoss(map);

    fire('webglcontextrestored');
    expect(calls).toEqual([]);
    fire('idle');
    vi.runAllTimers();

    expect(calls).toEqual([null, terrain]);
  });

  it('leaves a map without terrain alone', () => {
    const { map, fire, calls } = fakeMap(null);
    restoreTerrainAfterContextLoss(map);

    fire('webglcontextrestored');
    fire('idle');
    vi.runAllTimers();

    expect(calls).toEqual([]);
  });

  it('does nothing while the context was never lost', () => {
    const { map, fire, calls } = fakeMap({ source: 'terrain-dem', exaggeration: 1 });
    restoreTerrainAfterContextLoss(map);

    fire('idle');
    vi.runAllTimers();

    expect(calls).toEqual([]);
  });
});
