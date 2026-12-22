import { serialize } from 'node:v8';
import { describe, expect, it } from 'vitest';
import { createAssetStore } from './assetStore';
import { ASSET_CHUNK_BYTES, DETACH_MIN_BYTES, attachLarge, detachLarge } from './largeReply';

/** The main process's store, with the window's side counting what it takes. */
function storeAndWindow() {
  const store = createAssetStore();
  const taken: number[] = [];
  return {
    store,
    taken,
    keep: (bytes: Uint8Array) => store.keep(bytes),
    take: async (id: string, start: number, length: number) => {
      const chunk = store.take(id, start, length);
      if (chunk) taken.push(chunk.byteLength);
      return chunk;
    },
  };
}

describe('detachLarge', () => {
  it('sends a few kilobytes however large the arrays are', () => {
    // An add-on far beyond any seen so far: 1.5 GB of geometry and textures. Electron copied a
    // reply like this into one buffer and asked for 2.37 GB at once (X-DISPATCH-BG).
    const part = () => new Float32Array(32 * 1024 * 1024); // 128 MB
    const texture = () => new Uint8Array(256 * 1024 * 1024); // 256 MB
    const model = {
      parts: Array.from({ length: 4 }, () => ({ positions: part(), normals: part() })),
      textures: { a: { format: 'png', data: texture() }, b: { format: 'dds', data: texture() } },
      triangleCount: 1e7,
    };
    const side = storeAndWindow();
    const reply = detachLarge(model, side.keep);
    expect(serialize(reply).byteLength).toBeLessThan(4 * 1024);
    expect(side.store.heldBytes()).toBe(1536 * 1024 * 1024);
  });

  it('keeps small arrays and everything that is not an array in the reply', () => {
    const small = new Float32Array(16);
    const side = storeAndWindow();
    const reply = detachLarge({ small, name: 'x', list: [1, 2], none: null }, side.keep);
    expect(reply.small).toBe(small);
    expect(reply).toMatchObject({ name: 'x', list: [1, 2], none: null });
    expect(side.store.heldBytes()).toBe(0);
  });

  it('keeps a table shared by several parts once, as the hangar shares its textures', () => {
    const textures = { wall: { data: new Uint8Array(DETACH_MIN_BYTES) } };
    const scene = { structure: { textures }, door: { textures }, shell: { textures } };
    const side = storeAndWindow();
    const reply = detachLarge(scene, side.keep);
    expect(side.store.heldBytes()).toBe(DETACH_MIN_BYTES);
    expect(reply.door.textures).toBe(reply.structure.textures);
  });

  it('leaves the value it was given as it was', () => {
    const big = new Uint8Array(DETACH_MIN_BYTES);
    const model = { textures: { a: { data: big } } };
    detachLarge(model, storeAndWindow().keep);
    expect(model.textures.a.data).toBe(big);
  });

  it('keeps only the bytes a view covers, not the whole buffer under it', () => {
    const whole = new Float32Array(DETACH_MIN_BYTES);
    const view = whole.subarray(4, 4 + DETACH_MIN_BYTES / 4);
    const side = storeAndWindow();
    detachLarge({ view }, side.keep);
    expect(side.store.heldBytes()).toBe(view.byteLength);
  });
});

describe('attachLarge', () => {
  it('puts every array back as the type it was', async () => {
    const positions = new Float32Array(DETACH_MIN_BYTES / 2).map((_, i) => i / 3);
    const data = new Uint8Array(DETACH_MIN_BYTES).map((_, i) => i % 251);
    const ranges = new Uint16Array(DETACH_MIN_BYTES).map((_, i) => i);
    const model = { parts: [{ positions, ranges }], textures: { a: { format: 'png', data } } };
    const side = storeAndWindow();
    const back = await attachLarge(structuredClone(detachLarge(model, side.keep)), side.take);
    expect(back.parts[0]?.positions).toBeInstanceOf(Float32Array);
    expect(back.parts[0]?.positions).toEqual(positions);
    expect(back.parts[0]?.ranges).toEqual(ranges);
    expect(back.textures.a.data).toEqual(data);
    expect(back.textures.a.format).toBe('png');
    expect(side.store.heldBytes()).toBe(0);
  });

  it('takes an array larger than one message in pieces no larger than one', async () => {
    const big = new Uint8Array(2 * ASSET_CHUNK_BYTES + 12);
    big[0] = 1;
    big[big.length - 1] = 2;
    const side = storeAndWindow();
    const back = await attachLarge(detachLarge({ big }, side.keep), side.take);
    expect(side.taken).toEqual([ASSET_CHUNK_BYTES, ASSET_CHUNK_BYTES, 12]);
    expect(back.big[0]).toBe(1);
    expect(back.big[back.big.length - 1]).toBe(2);
  });

  it('takes a shared array once and gives every place it stood the same one', async () => {
    const data = new Uint8Array(DETACH_MIN_BYTES);
    const textures = { wall: { data } };
    const side = storeAndWindow();
    // The window may receive the shared table as copies, so the ids are what is matched.
    const reply = JSON.parse(
      JSON.stringify(detachLarge({ a: { textures }, b: { textures } }, side.keep))
    );
    const back = await attachLarge(reply, side.take);
    expect(side.taken).toHaveLength(1);
    expect(back.a.textures.wall.data).toBe(back.b.textures.wall.data);
  });

  it('passes a reply with nothing taken out through untouched', async () => {
    const reply = { reload: true };
    const take = async () => null;
    expect(await attachLarge(reply, take)).toBe(reply);
    expect(await attachLarge(null, take)).toBeNull();
  });

  it('fails, and stops taking, when an array is gone', async () => {
    const side = storeAndWindow();
    const model = {
      arrays: Array.from({ length: 12 }, () => new Uint8Array(DETACH_MIN_BYTES)),
    };
    const reply = detachLarge(model, side.keep);
    let asked = 0;
    await expect(
      attachLarge(reply, async () => {
        asked++;
        return null;
      })
    ).rejects.toThrow('gone');
    expect(asked).toBeLessThan(12);
  });

  it('stops taking, and leaves the rest in main to expire, when the IPC call itself throws', async () => {
    const side = storeAndWindow();
    const model = {
      arrays: Array.from({ length: 12 }, () => new Uint8Array(DETACH_MIN_BYTES)),
    };
    const reply = detachLarge(model, side.keep);
    let asked = 0;
    // The first ask fails; the other workers must not go on taking the rest.
    await expect(
      attachLarge(reply, async (id, start, length) => {
        asked++;
        if (asked === 1) throw new Error('window closed');
        await new Promise((resolve) => setTimeout(resolve, 0));
        return side.store.take(id, start, length);
      })
    ).rejects.toThrow('window closed');
    // Let every worker still in flight run to its end before counting what they asked for.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(asked).toBeLessThanOrEqual(4);
  });

  it('refuses a piece of the wrong size instead of building a corrupt array', async () => {
    const reply = detachLarge({ a: new Uint8Array(DETACH_MIN_BYTES) }, () => 'id');
    await expect(
      attachLarge(reply, async (_id, _start, length) => new Uint8Array(length + 1))
    ).rejects.toThrow('gone');
    await expect(
      attachLarge(reply, async (_id, _start, length) => new Uint8Array(length - 1))
    ).rejects.toThrow('gone');
  });

  it('takes nothing for a reply whose data has a field named like the stand-in', async () => {
    // A texture table keyed by file name: a key no stand-in check may mistake for one.
    const textures = { __xdAsset: 'paint.png', kind: 'Uint8Array', bytes: 'x' };
    let asked = 0;
    const back = await attachLarge({ textures }, async () => {
      asked++;
      return null;
    });
    expect(asked).toBe(0);
    expect(back.textures).toEqual({ __xdAsset: 'paint.png', kind: 'Uint8Array', bytes: 'x' });
  });
});

describe('a reply over the wire, end to end', () => {
  /** Main detaches, the reply crosses IPC (structured clone), the window takes it all back. */
  async function roundTrip<T>(value: T) {
    const side = storeAndWindow();
    const wire = structuredClone(detachLarge(value, side.keep));
    // The window rebuilds the reply in place: note what crossed as a stand-in first.
    const detached = Object.entries(wire as object)
      .filter(
        ([, field]) =>
          typeof field === 'object' &&
          field !== null &&
          !ArrayBuffer.isView(field) &&
          '__xdAsset' in field
      )
      .map(([key]) => key);
    const back = await attachLarge(wire, side.take);
    return { back, side, detached };
  }

  it('detaches an array of exactly the threshold and keeps one a byte smaller', () => {
    const reply = detachLarge(
      { at: new Uint8Array(DETACH_MIN_BYTES), under: new Uint8Array(DETACH_MIN_BYTES - 1) },
      () => 'id'
    );
    expect(ArrayBuffer.isView(reply.at)).toBe(false);
    expect(reply.under).toBeInstanceOf(Uint8Array);
  });

  it('brings back every kind of typed array and DataView, bit for bit', async () => {
    const n = DETACH_MIN_BYTES;
    const fill = <A extends ArrayBufferView>(view: A): A => {
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) & 0xff;
      return view;
    };
    const model = {
      u8: fill(new Uint8Array(n)),
      c8: fill(new Uint8ClampedArray(n)),
      i8: fill(new Int8Array(n)),
      u16: fill(new Uint16Array(n / 2)),
      i16: fill(new Int16Array(n / 2)),
      u32: fill(new Uint32Array(n / 4)),
      i32: fill(new Int32Array(n / 4)),
      f32: fill(new Float32Array(n / 4)),
      f64: fill(new Float64Array(n / 8)),
      bi64: fill(new BigInt64Array(n / 8)),
      bu64: fill(new BigUint64Array(n / 8)),
      dv: fill(new DataView(new ArrayBuffer(n))),
    };
    const { back, detached } = await roundTrip(model);
    expect(detached).toEqual(Object.keys(model));
    for (const [key, view] of Object.entries(model)) {
      const got = (back as Record<string, ArrayBufferView>)[key]!;
      expect(got.constructor, key).toBe(view.constructor);
      expect(new Uint8Array(got.buffer, got.byteOffset, got.byteLength), key).toEqual(
        new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
      );
    }
  });

  it('brings back a float view that started at an odd place in its buffer', async () => {
    const buffer = new ArrayBuffer(DETACH_MIN_BYTES * 2 + 8);
    const view = new Float32Array(buffer, 4, DETACH_MIN_BYTES / 4);
    view.forEach((_, i) => (view[i] = i / 3));
    const { back } = await roundTrip({ view });
    expect(back.view).toBeInstanceOf(Float32Array);
    expect(back.view.byteLength).toBe(DETACH_MIN_BYTES);
    expect(Array.from(back.view)).toEqual(Array.from(view));
  });

  it('brings back two views over one buffer as two arrays with their own bytes', async () => {
    const buffer = new Uint8Array(DETACH_MIN_BYTES * 2);
    buffer.fill(1, 0, DETACH_MIN_BYTES);
    buffer.fill(2, DETACH_MIN_BYTES);
    const front = buffer.subarray(0, DETACH_MIN_BYTES);
    const back2 = buffer.subarray(DETACH_MIN_BYTES);
    const { back } = await roundTrip({ front, back: back2 });
    expect(back.front.every((b) => b === 1)).toBe(true);
    expect(back.back.every((b) => b === 2)).toBe(true);
  });

  it('survives a reply that refers to itself', async () => {
    type Node = { self?: Node; data: Uint8Array };
    const node: Node = { data: new Uint8Array(DETACH_MIN_BYTES).fill(9) };
    node.self = node;
    const side = storeAndWindow();
    const wire = detachLarge(node, side.keep);
    expect(wire.self).toBe(wire);
    const back = await attachLarge(wire, side.take);
    expect(back.self).toBe(back);
    expect(back.data[0]).toBe(9);
  });

  it('keeps empty, null and missing fields as they were', async () => {
    const model = {
      empty: new Uint8Array(0),
      none: null,
      missing: undefined,
      list: [] as number[],
      nested: { deep: [{ data: new Uint8Array(DETACH_MIN_BYTES) }] },
    };
    const { back } = await roundTrip(model);
    expect(back.empty).toEqual(new Uint8Array(0));
    expect(back.none).toBeNull();
    expect('missing' in back).toBe(true);
    expect(back.list).toEqual([]);
    expect(back.nested.deep[0]!.data.byteLength).toBe(DETACH_MIN_BYTES);
  });

  it('serves two replies taken at once without mixing their bytes', async () => {
    const side = storeAndWindow();
    const a = structuredClone(
      detachLarge({ d: new Uint8Array(DETACH_MIN_BYTES).fill(1) }, side.keep)
    );
    const b = structuredClone(
      detachLarge({ d: new Uint8Array(DETACH_MIN_BYTES).fill(2) }, side.keep)
    );
    const [backA, backB] = await Promise.all([
      attachLarge(a, side.take),
      attachLarge(b, side.take),
    ]);
    expect(backA.d.every((x) => x === 1)).toBe(true);
    expect(backB.d.every((x) => x === 2)).toBe(true);
    expect(side.store.heldBytes()).toBe(0);
  });

  it('leaves nothing held in main once a reply has been taken back', async () => {
    const { side } = await roundTrip({
      parts: Array.from({ length: 9 }, (_, i) => new Uint8Array(DETACH_MIN_BYTES + i)),
    });
    expect(side.store.heldBytes()).toBe(0);
  });

  it('cannot take the same reply twice: a second window asking gets nothing', async () => {
    const side = storeAndWindow();
    const wire = structuredClone(detachLarge({ d: new Uint8Array(DETACH_MIN_BYTES) }, side.keep));
    await attachLarge(structuredClone(wire), side.take);
    await expect(attachLarge(wire, side.take)).rejects.toThrow('gone');
  });
});
