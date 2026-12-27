import { useCallback, useEffect, useState } from 'react';
import { type KeyLayout, keyCap } from '@/lib/utils/keyCaps';

/** The Keyboard Map API, which only Chromium has; elsewhere the US letters are shown. */
interface KeyboardWithLayout {
  getLayoutMap?: () => Promise<KeyLayout>;
  addEventListener?: (type: 'layoutchange', listener: () => void) => void;
  removeEventListener?: (type: 'layoutchange', listener: () => void) => void;
}

/**
 * The letter on the pilot's own keyboard for a key read by its position (`KeyW`): asked of the
 * system once, and again when the layout is switched. Until it answers, and where it cannot be
 * asked, the US letter.
 */
export function useKeyCaps(): (code: string) => string {
  const [layout, setLayout] = useState<KeyLayout | null>(null);
  useEffect(() => {
    const keyboard = (navigator as Navigator & { keyboard?: KeyboardWithLayout }).keyboard;
    if (!keyboard?.getLayoutMap) return;
    let gone = false;
    const read = () =>
      void keyboard
        .getLayoutMap?.()
        .then((map) => {
          if (!gone) setLayout(map);
        })
        .catch(() => undefined);
    read();
    keyboard.addEventListener?.('layoutchange', read);
    return () => {
      gone = true;
      keyboard.removeEventListener?.('layoutchange', read);
    };
  }, []);
  return useCallback((code: string) => keyCap(code, layout), [layout]);
}
