/** The part of a keyboard event these helpers read; structural so tests need no DOM. */
export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat?: boolean;
}

/**
 * Windows and Linux: Alt pressed and let go on its own opens the menu, as F10 does.
 * Alt held for anything else (Alt+Tab, Alt+F4, AltGr, a click) does not.
 */
export function createAltMenuKey() {
  let armed = false;
  return {
    /** True when this key press opens the menu at once (F10). */
    keyDown(event: KeyLike): boolean {
      const plain = !event.ctrlKey && !event.metaKey && !event.shiftKey;
      if (event.key === 'F10' && plain && !event.altKey) {
        armed = false;
        return true;
      }
      if (event.key === 'Alt') {
        if (!event.repeat) armed = plain;
        return false;
      }
      armed = false;
      return false;
    },
    /** True when Alt was let go with nothing pressed in between. */
    keyUp(event: KeyLike): boolean {
      const fire = armed && event.key === 'Alt';
      armed = false;
      return fire;
    },
    /** A click, or the window losing focus, while Alt is down. */
    cancel(): void {
      armed = false;
    },
  };
}

/** Undo's own key: Cmd+Z on macOS, Ctrl+Z elsewhere, with no other modifier. */
export function isUndoKey(event: KeyLike, platform: NodeJS.Platform): boolean {
  if (event.key.toLowerCase() !== 'z' || event.shiftKey || event.altKey) return false;
  return platform === 'darwin' ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

export type UndoTarget = 'taxiNetwork' | 'taxiFreehand' | 'plan' | null;

/**
 * What Undo acts on outside a text field: the taxi route being drawn first,
 * else a plan that was just cleared. Null when there is nothing to take back.
 */
export function undoTarget(state: {
  taxi: { drawing: boolean; mode: 'network' | 'freehand'; nodes: number; waypoints: number };
  planHasUndo: boolean;
}): UndoTarget {
  const { taxi } = state;
  if (taxi.drawing && taxi.mode === 'network' && taxi.nodes > 0) return 'taxiNetwork';
  if (taxi.drawing && taxi.mode === 'freehand' && taxi.waypoints > 0) return 'taxiFreehand';
  return state.planHasUndo ? 'plan' : null;
}

/** Wheel distance that makes one Interface Zoom step: one notch of an ordinary mouse wheel. */
const WHEEL_STEP = 100;

/**
 * Ctrl+wheel as zoom steps: +1 per notch up, -1 per notch down. Fine-grained
 * wheels add up until they make a notch.
 */
export function createWheelZoom() {
  let pending = 0;
  return (deltaY: number): number => {
    // A change of direction starts again from nothing.
    if (Math.sign(deltaY) !== Math.sign(pending)) pending = 0;
    pending += deltaY;
    const steps = Math.trunc(pending / WHEEL_STEP);
    pending -= steps * WHEEL_STEP;
    // Wheel up (negative delta) zooms in.
    return steps === 0 ? 0 : -steps;
  };
}
