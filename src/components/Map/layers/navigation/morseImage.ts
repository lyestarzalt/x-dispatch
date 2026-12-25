import type * as maplibregl from 'maplibre-gl';
import type { MorseChar } from '@/lib/morse/morse';
import { morseIdent } from '@/lib/morse/morse';

/**
 * A navaid's ident in Morse, drawn as an image for its map label. Text glyphs cannot
 * do it: a font's dot and dash differ in weight and sit at different heights, so the
 * line read as a broken underline. Drawn, every dot is a circle and every dash a bar
 * on one line, the same shapes the navaid card shows.
 */

const IMAGE_PREFIX = 'morse:';

/** Sizes in CSS pixels. A dash is three dots long, as keyed. */
const DOT = 3;
const DASH = 9;
const SYMBOL_GAP = 2;
const LETTER_GAP = 6;
/** Room for the outline around the bars. */
const PAD = 1.5;
/** Clear space above the bars, so the line does not touch the frequency over it. */
const TOP = 3;
/** Same dark edge the label text wears, so the bars hold on satellite imagery. */
const OUTLINE = 'rgba(13, 17, 23, 0.9)';

export interface MorseBar {
  /** Left edge, from the first bar's left edge. */
  x: number;
  width: number;
}

/** Where each dot and dash sits along the line, and the line's length. */
export function morseBars(chars: readonly MorseChar[]): { bars: MorseBar[]; width: number } {
  const bars: MorseBar[] = [];
  let x = 0;
  chars.forEach((char, charIndex) => {
    if (charIndex > 0) x += LETTER_GAP;
    char.symbols.forEach((symbol, symbolIndex) => {
      if (symbolIndex > 0) x += SYMBOL_GAP;
      const width = symbol === '-' ? DASH : DOT;
      bars.push({ x, width });
      x += width;
    });
  });
  return { bars, width: x };
}

/** The image a label asks for, or `''` when the ident has no Morse (no image, no line). */
export function morseImageId(ident: string, color: string): string {
  return morseIdent(ident).length > 0 ? `${IMAGE_PREFIX}${ident.toUpperCase()}:${color}` : '';
}

/** The ident and colour an image id stands for; null when it is not one of ours. */
export function parseMorseImageId(id: string): { ident: string; color: string } | null {
  if (!id.startsWith(IMAGE_PREFIX)) return null;
  const rest = id.slice(IMAGE_PREFIX.length);
  const split = rest.indexOf(':');
  if (split <= 0) return null;
  return { ident: rest.slice(0, split), color: rest.slice(split + 1) };
}

function drawMorseImage(ident: string, color: string, pixelRatio: number): ImageData | null {
  const { bars, width } = morseBars(morseIdent(ident));
  if (bars.length === 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((width + PAD * 2) * pixelRatio);
  canvas.height = Math.ceil((TOP + DOT + PAD * 2) * pixelRatio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(pixelRatio, pixelRatio);

  const path = new Path2D();
  for (const bar of bars) {
    path.roundRect(PAD + bar.x, TOP + PAD, bar.width, DOT, DOT / 2);
  }
  ctx.lineWidth = PAD * 2;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = OUTLINE;
  ctx.stroke(path);
  ctx.fillStyle = color;
  ctx.fill(path);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

const wired = new WeakSet<maplibregl.Map>();

/**
 * Draws each Morse image the first time a label asks for it. Thousands of navaids are
 * loaded but few are on screen close enough to show their Morse, so none is drawn ahead;
 * a basemap switch drops the images and the labels simply ask again.
 */
export function ensureMorseImages(map: maplibregl.Map): void {
  if (wired.has(map)) return;
  wired.add(map);
  map.on('styleimagemissing', (event) => {
    const wanted = parseMorseImageId(event.id);
    if (!wanted || map.hasImage(event.id)) return;
    const pixelRatio = Math.min(2, Math.max(1, Math.ceil(window.devicePixelRatio || 1)));
    const image = drawMorseImage(wanted.ident, wanted.color, pixelRatio);
    if (image) map.addImage(event.id, image, { pixelRatio });
  });
}
