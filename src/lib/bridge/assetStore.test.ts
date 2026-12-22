import { describe, expect, it } from 'vitest';
import { createAssetStore } from './assetStore';
import { ASSET_CHUNK_BYTES } from './largeReply';

const bytes = (n: number) => new Uint8Array(n).map((_, i) => i % 256);

describe('createAssetStore', () => {
  it('gives an array back in pieces, and lets it go after the last', () => {
    const store = createAssetStore();
    const id = store.keep(bytes(10));
    expect([...(store.take(id, 0, 4) ?? [])]).toEqual([0, 1, 2, 3]);
    expect(store.heldBytes()).toBe(10);
    expect([...(store.take(id, 4, 6) ?? [])]).toEqual([4, 5, 6, 7, 8, 9]);
    expect(store.heldBytes()).toBe(0);
    expect(store.take(id, 0, 4)).toBeNull();
  });

  it('hands over a whole array as it is and copies out a piece of one', () => {
    const store = createAssetStore();
    const whole = bytes(8);
    expect(store.take(store.keep(whole), 0, 8)).toBe(whole);
    // A piece is copied: IPC would otherwise send the whole buffer under the view.
    const piece = store.take(store.keep(bytes(8)), 0, 4);
    expect(piece?.buffer.byteLength).toBe(4);
  });

  it('refuses a range outside the array, a piece larger than one message, and odd input', () => {
    const store = createAssetStore();
    const id = store.keep(bytes(10));
    expect(store.take(id, 8, 4)).toBeNull();
    expect(store.take(id, -1, 2)).toBeNull();
    expect(store.take(id, 0, 0)).toBeNull();
    expect(store.take(id, 0, ASSET_CHUNK_BYTES + 1)).toBeNull();
    expect(store.take(id, '0', 2)).toBeNull();
    expect(store.take(42, 0, 2)).toBeNull();
    expect(store.take('not-one', 0, 2)).toBeNull();
    expect(store.heldBytes()).toBe(10);
  });

  it('drops what the window never took once it has waited long enough', () => {
    let now = 0;
    const store = createAssetStore({ keptMs: 1000, now: () => now });
    const old = store.keep(bytes(100));
    now = 1001;
    const fresh = store.keep(bytes(5));
    expect(store.heldBytes()).toBe(5);
    expect(store.take(old, 0, 100)).toBeNull();
    expect(store.take(fresh, 0, 5)).not.toBeNull();
  });

  it('keeps an array the window is still taking, however long the whole take lasts', () => {
    let now = 0;
    const store = createAssetStore({ keptMs: 1000, now: () => now });
    const id = store.keep(bytes(30));
    // Each piece within the wait of the one before, the whole take far past it.
    for (let start = 0; start < 30; start += 10) {
      now += 900;
      expect(store.take(id, start, 10), `piece at ${start}`).not.toBeNull();
    }
  });

  it('gives each array its own id, so two replies never take each other’s bytes', () => {
    const store = createAssetStore();
    const ids = new Set(Array.from({ length: 1000 }, () => store.keep(bytes(1))));
    expect(ids.size).toBe(1000);
  });

  it('copies a piece out of an array that is itself a view into a larger buffer', () => {
    const store = createAssetStore();
    const under = bytes(20);
    const view = under.subarray(5, 15);
    const piece = store.take(store.keep(view), 0, 10);
    expect(piece).not.toBe(view);
    expect(piece?.buffer.byteLength).toBe(10);
    expect([...(piece ?? [])]).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  });

  it('refuses fractional, infinite and missing ranges', () => {
    const store = createAssetStore();
    const id = store.keep(bytes(10));
    expect(store.take(id, 0.5, 2)).toBeNull();
    expect(store.take(id, 0, 2.5)).toBeNull();
    expect(store.take(id, 0, Infinity)).toBeNull();
    expect(store.take(id, NaN, 2)).toBeNull();
    expect(store.take(id, undefined, undefined)).toBeNull();
    expect(store.heldBytes()).toBe(10);
  });
});
