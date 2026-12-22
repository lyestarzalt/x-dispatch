/**
 * Replies too large to cross IPC in one message. Electron copies a reply into one buffer before
 * sending it, growing the buffer fourfold whenever it fills; the 3D model of an add-on with large
 * textures asked for 2.37 GB at once and took the whole app down (X-DISPATCH-BG). The main
 * process takes every large typed array out of the reply and keeps it (see `createAssetStore`);
 * the window takes each back over IPC in pieces of at most `ASSET_CHUNK_BYTES`. No message is
 * larger than that, however large the model.
 */
/** Arrays below this stay in the reply: taking each on its own would cost more than copying it. */
export const DETACH_MIN_BYTES = 64 * 1024;
/** The most one message carries when the window takes an array back. */
export const ASSET_CHUNK_BYTES = 64 * 1024 * 1024;
/** Arrays taken back at once: enough to keep IPC busy, few enough to stay lean. */
const TAKEN_AT_ONCE = 4;
const MARK = '__xdAsset';

const ARRAY_TYPES = {
  Uint8Array,
  Uint8ClampedArray,
  Int8Array,
  Uint16Array,
  Int16Array,
  Uint32Array,
  Int32Array,
  Float32Array,
  Float64Array,
  BigInt64Array,
  BigUint64Array,
  DataView,
} as const;
type ArrayKind = keyof typeof ARRAY_TYPES;

/** What stands in the reply where an array was taken out: its id, type and size in bytes. */
interface Detached {
  [MARK]: string;
  kind: ArrayKind;
  bytes: number;
}

/** Takes `length` bytes of an array kept under `id`, from `start`; null when it is gone. */
export type TakeChunk = (id: string, start: number, length: number) => Promise<Uint8Array | null>;

function kindOf(view: ArrayBufferView): ArrayKind | null {
  for (const [kind, type] of Object.entries(ARRAY_TYPES)) {
    if (view instanceof type) return kind as ArrayKind;
  }
  return null;
}

function isPlainObject(value: object): value is Record<string, unknown> {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/** A stand-in, told apart from data that merely has a field of the same name. */
function isDetached(value: unknown): value is Detached {
  if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return false;
  const v = value as Partial<Record<keyof Detached, unknown>>;
  return (
    typeof v[MARK] === 'string' &&
    typeof v.kind === 'string' &&
    Object.hasOwn(ARRAY_TYPES, v.kind) &&
    typeof v.bytes === 'number' &&
    Number.isSafeInteger(v.bytes) &&
    v.bytes >= 0
  );
}

/**
 * A copy of `value` with every typed array of `DETACH_MIN_BYTES` or more replaced by the id
 * `keep` files its bytes under (see `attachLarge`). Plain objects and arrays are walked; one
 * reached twice (the hangar's parts share one texture table) is copied once and its arrays kept
 * once. The value given is left as it was, and the bytes are not copied.
 */
export function detachLarge<T>(value: T, keep: (bytes: Uint8Array) => string): T {
  const seen = new WeakMap<object, unknown>();
  const walk = (item: unknown): unknown => {
    if (typeof item !== 'object' || item === null) return item;
    const done = seen.get(item);
    if (done !== undefined) return done;
    let out: unknown = item;
    if (ArrayBuffer.isView(item)) {
      const kind = kindOf(item);
      if (kind && item.byteLength >= DETACH_MIN_BYTES) {
        const bytes = new Uint8Array(item.buffer, item.byteOffset, item.byteLength);
        out = { [MARK]: keep(bytes), kind, bytes: item.byteLength } satisfies Detached;
      }
    } else if (Array.isArray(item)) {
      const copy: unknown[] = [];
      seen.set(item, copy);
      for (const entry of item) copy.push(walk(entry));
      out = copy;
    } else if (isPlainObject(item)) {
      const copy: Record<string, unknown> = {};
      seen.set(item, copy);
      for (const [key, field] of Object.entries(item)) copy[key] = walk(field);
      out = copy;
    }
    seen.set(item, out);
    return out;
  };
  return walk(value) as T;
}

/**
 * The reply as `detachLarge` was given it: every array taken back a few at a time, in pieces,
 * and rebuilt as the type it was; arrays kept once come back as one. A reply with nothing taken
 * out comes back as it is. Rejects, and stops taking, as soon as one array is gone.
 */
export async function attachLarge<T>(value: T, takeChunk: TakeChunk): Promise<T> {
  const found = new Map<string, Detached>();
  const visited = new WeakSet<object>();
  const collect = (item: unknown): void => {
    if (typeof item !== 'object' || item === null || ArrayBuffer.isView(item)) return;
    if (visited.has(item)) return;
    visited.add(item);
    if (isDetached(item)) found.set(item[MARK], item);
    else if (Array.isArray(item)) item.forEach(collect);
    else if (isPlainObject(item)) Object.values(item).forEach(collect);
  };
  collect(value);
  if (found.size === 0) return value;

  const taken = new Map<string, ArrayBufferView>();
  const queue = [...found.values()];
  let failed: Error | null = null;
  const worker = async () => {
    for (let next = queue.shift(); next && !failed; next = queue.shift()) {
      const buffer = new ArrayBuffer(next.bytes);
      const into = new Uint8Array(buffer);
      for (let start = 0; start < next.bytes && !failed; start += ASSET_CHUNK_BYTES) {
        const length = Math.min(ASSET_CHUNK_BYTES, next.bytes - start);
        let chunk: Uint8Array | null;
        try {
          chunk = await takeChunk(next[MARK], start, length);
        } catch (error) {
          // The other workers stop too; what nobody took expires in main.
          failed ??= error instanceof Error ? error : new Error(String(error));
          return;
        }
        if (!chunk || chunk.byteLength !== length) {
          failed ??= new Error(`reply array ${next[MARK]} is gone`);
          return;
        }
        into.set(chunk, start);
      }
      // Every one of these takes a whole buffer; TypeScript cannot see that across the union.
      const View = ARRAY_TYPES[next.kind] as new (buffer: ArrayBuffer) => ArrayBufferView;
      taken.set(next[MARK], new View(buffer));
    }
  };
  await Promise.all(Array.from({ length: Math.min(TAKEN_AT_ONCE, queue.length) }, worker));
  if (failed) throw failed;

  const rebuilt = new WeakSet<object>();
  const rebuild = (item: unknown): unknown => {
    if (typeof item !== 'object' || item === null || ArrayBuffer.isView(item)) return item;
    if (isDetached(item)) return taken.get(item[MARK]);
    if (rebuilt.has(item)) return item;
    rebuilt.add(item);
    if (Array.isArray(item)) {
      for (let i = 0; i < item.length; i++) item[i] = rebuild(item[i]);
    } else if (isPlainObject(item)) {
      for (const [key, field] of Object.entries(item)) item[key] = rebuild(field);
    }
    return item;
  };
  return rebuild(value) as T;
}

/** In the window: `attachLarge` over the main process's store, through the launcher API. */
export function receiveLarge<T>(value: T): Promise<T> {
  return attachLarge(value, (id, start, length) =>
    window.launcherAPI.takeReplyChunk(id, start, length)
  );
}
