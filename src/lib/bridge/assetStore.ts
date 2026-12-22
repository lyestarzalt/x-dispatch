import { uuid } from '@/lib/utils/uuid';
import type { Milliseconds } from '@/types/units';
import { ASSET_CHUNK_BYTES } from './largeReply';

/** Long enough for the window to take a large model back; then the bytes go. */
const KEPT_MS: Milliseconds = 120_000;

/**
 * The main process's side of `detachLarge`: the arrays taken out of replies, each under an id
 * nobody can guess, until the window has taken it back. An array goes once its last piece is
 * taken; one never taken (the window closed, the aircraft changed) is dropped after `keptMs`.
 */
export function createAssetStore({
  keptMs = KEPT_MS,
  now = Date.now,
}: { keptMs?: Milliseconds; now?: () => number } = {}) {
  const held = new Map<string, { bytes: Uint8Array; until: number }>();
  let sweep: ReturnType<typeof setTimeout> | null = null;

  const dropExpired = () => {
    const at = now();
    for (const [id, entry] of held) if (entry.until <= at) held.delete(id);
  };
  // A sweep after the last keep, so bytes nobody takes do not wait for the next reply.
  const scheduleSweep = () => {
    if (sweep) clearTimeout(sweep);
    sweep = setTimeout(() => {
      sweep = null;
      dropExpired();
    }, keptMs + 1);
    sweep.unref?.();
  };

  return {
    keep(bytes: Uint8Array): string {
      dropExpired();
      const id = uuid();
      held.set(id, { bytes, until: now() + keptMs });
      scheduleSweep();
      return id;
    },
    /**
     * `length` bytes of the array kept under `id`, from `start`; at most `ASSET_CHUNK_BYTES`.
     * Null when there is no such array or the range is outside it. A piece that is not its whole
     * buffer is copied out, because IPC sends a view's whole buffer with it.
     */
    take(id: unknown, start: unknown, length: unknown): Uint8Array | null {
      dropExpired();
      if (typeof id !== 'string' || !Number.isInteger(start) || !Number.isInteger(length)) {
        return null;
      }
      const from = start as number;
      const size = length as number;
      const entry = held.get(id);
      if (!entry || from < 0 || size <= 0 || size > ASSET_CHUNK_BYTES) return null;
      if (from + size > entry.bytes.byteLength) return null;
      if (from + size === entry.bytes.byteLength) held.delete(id);
      // The wait runs from the last piece taken: a slow take of a large model never expires.
      else {
        entry.until = now() + keptMs;
        scheduleSweep();
      }
      const { bytes } = entry;
      const whole = bytes.byteOffset === 0 && from === 0 && size === bytes.buffer.byteLength;
      return whole ? bytes : bytes.slice(from, from + size);
    },
    heldBytes(): number {
      let total = 0;
      for (const { bytes } of held.values()) total += bytes.byteLength;
      return total;
    },
  };
}
