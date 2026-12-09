/**
 * Focus for TanStack Query's focusManager, from the window's own focus and blur.
 * The library's default listens to `visibilitychange` only, which Electron never
 * fires when the user switches to X-Plane or Explorer and back: the window stays
 * visible, it only loses focus. Queries refetch on focus only where they opt in
 * (`refetchOnWindowFocus: true`); the app default is off.
 */
export function windowFocusListener(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
) {
  return (setFocused: (focused?: boolean) => void): (() => void) => {
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    target.addEventListener('focus', onFocus);
    target.addEventListener('blur', onBlur);
    return () => {
      target.removeEventListener('focus', onFocus);
      target.removeEventListener('blur', onBlur);
    };
  };
}
