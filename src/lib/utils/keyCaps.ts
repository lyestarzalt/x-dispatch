/** What a keyboard layout prints on each key, by the key's position (`KeyboardEvent.code`). */
export type KeyLayout = Pick<ReadonlyMap<string, string>, 'get'>;

/**
 * The letter printed on the key at this position, for a hint that names keys read by position:
 * `KeyW` is W on a US keyboard, Z on a French one and a comma on Dvorak. Without a layout (a
 * browser that does not tell, or not asked yet) it is the US letter the position is named after.
 */
export function keyCap(code: string, layout: KeyLayout | null): string {
  const printed = layout?.get(code)?.trim();
  if (printed) return printed.toLocaleUpperCase();
  return code.replace(/^(Key|Digit)/, '');
}
