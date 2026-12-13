import { useEffect, useState } from 'react';
import type { Milliseconds } from '@/types/units';

/** The value once it has stopped changing for `delayMs`; the first value comes through at once. */
export function useDebouncedValue<T>(value: T, delayMs: Milliseconds): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}
