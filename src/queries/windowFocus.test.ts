import { describe, expect, it, vi } from 'vitest';
import { windowFocusListener } from './windowFocus';

describe('windowFocusListener', () => {
  // X-DISPATCH-AF/AJ: the scenery list was read before the user went to Explorer,
  // removed a pack and came back; nothing refreshed it, so every toggle or delete
  // of that pack failed as "folder not found".
  it('reports the window losing and regaining focus', () => {
    const target = new EventTarget();
    const setFocused = vi.fn();
    windowFocusListener(target)(setFocused);

    target.dispatchEvent(new Event('blur'));
    target.dispatchEvent(new Event('focus'));

    expect(setFocused.mock.calls).toEqual([[false], [true]]);
  });

  it('stops listening once cleaned up', () => {
    const target = new EventTarget();
    const setFocused = vi.fn();
    windowFocusListener(target)(setFocused)();
    target.dispatchEvent(new Event('focus'));
    expect(setFocused).not.toHaveBeenCalled();
  });
});
