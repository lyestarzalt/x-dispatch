/**
 * Whether anyone can see the map: the window is shown and no full-screen dialog covers it.
 *
 * The map's own frame loops (ground weather, approach lights, strobes, sim traffic, the
 * plane and the camera that follows it, the idle orbit, the radar animation) stop while it
 * is unseen. Behind a full-screen dialog they would keep the GPU busy for a picture nobody
 * looks at, and every frame they draw makes the browser redo the dialog's blurred backdrop:
 * the 3D aircraft preview then runs at half its frame rate.
 */

let covers = 0;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/** True while the window is shown and nothing covers the map. */
export function isMapSeen(): boolean {
  return covers === 0 && !(typeof document !== 'undefined' && document.hidden);
}

/**
 * Covers the map until the returned function is called. Covers count, so two dialogs open
 * at once keep the map covered until both are gone; releasing twice counts once.
 */
export function coverMap(): () => void {
  covers += 1;
  if (covers === 1) notify();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    covers -= 1;
    if (covers === 0) notify();
  };
}

/**
 * Calls `listener` when the map may have become seen or unseen: a dialog covered or
 * uncovered it, or the window was hidden or shown. Read `isMapSeen()` inside it.
 */
export function onMapSeenChange(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', listener);
  return () => {
    listeners.delete(listener);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', listener);
  };
}
