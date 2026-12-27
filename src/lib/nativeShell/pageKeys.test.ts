import { describe, expect, it } from 'vitest';
import { type KeyLike, createAltMenuKey, createWheelZoom, isUndoKey, undoTarget } from './pageKeys';

const key = (k: string, over: Partial<KeyLike> = {}): KeyLike => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...over,
});

describe('createAltMenuKey', () => {
  it('opens the menu when Alt is pressed and let go on its own', () => {
    const alt = createAltMenuKey();
    expect(alt.keyDown(key('Alt', { altKey: true }))).toBe(false);
    expect(alt.keyUp(key('Alt'))).toBe(true);
  });

  it('stays shut when another key was pressed while Alt was down', () => {
    const alt = createAltMenuKey();
    alt.keyDown(key('Alt', { altKey: true }));
    alt.keyDown(key('Tab', { altKey: true }));
    expect(alt.keyUp(key('Alt'))).toBe(false);
  });

  it('stays shut for AltGr, which arrives as Ctrl+Alt', () => {
    const alt = createAltMenuKey();
    alt.keyDown(key('Alt', { altKey: true, ctrlKey: true }));
    expect(alt.keyUp(key('Alt'))).toBe(false);
  });

  it('stays shut after a click or a lost focus with Alt down', () => {
    const alt = createAltMenuKey();
    alt.keyDown(key('Alt', { altKey: true }));
    alt.cancel();
    expect(alt.keyUp(key('Alt'))).toBe(false);
  });

  it('opens on F10 alone, not on Shift+F10', () => {
    const alt = createAltMenuKey();
    expect(alt.keyDown(key('F10'))).toBe(true);
    expect(alt.keyDown(key('F10', { shiftKey: true }))).toBe(false);
  });
});

describe('isUndoKey', () => {
  it('is Cmd+Z on macOS and Ctrl+Z elsewhere', () => {
    expect(isUndoKey(key('z', { metaKey: true }), 'darwin')).toBe(true);
    expect(isUndoKey(key('z', { ctrlKey: true }), 'darwin')).toBe(false);
    expect(isUndoKey(key('Z', { ctrlKey: true }), 'win32')).toBe(true);
    expect(isUndoKey(key('z', { ctrlKey: true }), 'linux')).toBe(true);
  });

  it('is not Redo', () => {
    expect(isUndoKey(key('z', { metaKey: true, shiftKey: true }), 'darwin')).toBe(false);
  });
});

describe('undoTarget', () => {
  const idle = { drawing: false, mode: 'network' as const, nodes: 0, waypoints: 0 };

  it('takes back the taxi route being drawn before anything else', () => {
    expect(undoTarget({ taxi: { ...idle, drawing: true, nodes: 4 }, planHasUndo: true })).toBe(
      'taxiNetwork'
    );
    expect(
      undoTarget({
        taxi: { drawing: true, mode: 'freehand', nodes: 0, waypoints: 2 },
        planHasUndo: false,
      })
    ).toBe('taxiFreehand');
  });

  it('brings back a cleared plan when no taxi route is being drawn', () => {
    expect(undoTarget({ taxi: { ...idle, nodes: 4 }, planHasUndo: true })).toBe('plan');
  });

  it('has nothing to do otherwise', () => {
    expect(undoTarget({ taxi: idle, planHasUndo: false })).toBeNull();
  });
});

describe('createWheelZoom', () => {
  it('zooms in one step per notch up and out per notch down', () => {
    const zoom = createWheelZoom();
    expect(zoom(-100)).toBe(1);
    expect(zoom(100)).toBe(-1);
  });

  it('adds up a fine-grained wheel until it makes a notch', () => {
    const zoom = createWheelZoom();
    expect(zoom(-40)).toBe(0);
    expect(zoom(-40)).toBe(0);
    expect(zoom(-40)).toBe(1);
  });

  it('starts again when the direction changes', () => {
    const zoom = createWheelZoom();
    zoom(-90);
    expect(zoom(60)).toBe(0);
  });
});
