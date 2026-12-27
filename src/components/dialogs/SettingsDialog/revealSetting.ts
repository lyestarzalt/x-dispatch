/** How long the row stays lit, in milliseconds. */
const FLASH_MS = 1600;

/**
 * Brings the row or block titled `title` into view inside `root` and lights
 * it for a moment. The row is found by the text on screen, so it works in
 * any language without each row naming itself. False when no such row is
 * drawn yet (the page is still loading its data).
 */
export function revealSetting(root: HTMLElement, title: string): boolean {
  const wanted = title.trim();
  const heading = Array.from(root.querySelectorAll<HTMLElement>('[data-settings-title]')).find(
    (el) => el.textContent?.trim() === wanted
  );
  if (!heading) return false;
  const anchor = heading.closest<HTMLElement>('[data-settings-anchor]') ?? heading;
  anchor.scrollIntoView({ block: 'center' });
  anchor.setAttribute('data-flash', '');
  window.setTimeout(() => anchor.removeAttribute('data-flash'), FLASH_MS);
  return true;
}
