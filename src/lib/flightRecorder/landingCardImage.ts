import type { LandingRating, LandingReport } from '@/types/flightRecorder';
import { RATING_BANDS, RATING_SCALE_MAX, ratingScalePosition } from './ratingBands';

export const RATING_COLORS: Record<LandingRating, string> = {
  butter: '#facc15',
  great: '#4ade80',
  acceptable: '#34d399',
  hard: '#fb923c',
  severe: '#f87171',
};

export interface LandingCardLabels {
  title: string;
  rating: string;
  runway: string;
  /** The unit after the touchdown rate. */
  rateUnit: string;
  /** When it was landed. */
  date?: string;
  /** Where on the runway, one line; absent when the runway is not known. */
  detail?: string | null;
  stats: Array<{ label: string; value: string }>;
  footer: string;
}

const WIDTH = 720;
const SCALE = 2;
const PAD = 44;
const COLUMNS = 4;
const ROW_HEIGHT = 54;

// The app's dark theme (src/index.css): the image is the card, wherever it is pasted.
const CARD = '#0D131A';
const BORDER = '#263240';
const FOREGROUND = '#FFFFFF';
const MUTED = '#717880';
const BRAND = '#0FB5E8';

/** The UI face and the readout face, as `tailwind.config.js` names them. */
const SANS = 'Roboto, system-ui, sans-serif';
const READOUT = 'B612, monospace';

const FONTS = [
  `400 16px ${SANS}`,
  `500 16px ${SANS}`,
  `400 16px ${READOUT}`,
  `700 16px ${READOUT}`,
];

/** Canvas text falls back silently when a face is not loaded yet, so they are asked for first. */
async function loadFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  await Promise.all(FONTS.map((font) => document.fonts.load(font).catch(() => [])));
}

/**
 * Draws the landing as a PNG to share: a plain certificate in the app's own
 * colours and faces, with the app's mark. Labels arrive translated so this
 * stays free of i18n. Its height follows the number of stats.
 */
export function renderLandingCard(
  report: LandingReport,
  labels: LandingCardLabels
): HTMLCanvasElement {
  const stats = labels.stats.slice(0, COLUMNS * 2);
  const rows = Math.ceil(stats.length / COLUMNS);
  const statsTop = labels.detail ? 318 : 296;
  const footerRule = statsTop + rows * ROW_HEIGHT + 2;
  const height = footerRule + 52;

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'alphabetic';

  const accent = RATING_COLORS[report.rating];
  const right = WIDTH - PAD;
  const inner = WIDTH - PAD * 2;

  // Flat card with a second hairline inside it, the one certificate touch.
  ctx.fillStyle = CARD;
  roundRect(ctx, 0, 0, WIDTH, height, 8);
  ctx.fill();
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1;
  roundRect(ctx, 0.5, 0.5, WIDTH - 1, height - 1, 8);
  ctx.stroke();
  roundRect(ctx, 12.5, 12.5, WIDTH - 25, height - 25, 4);
  ctx.stroke();

  // Whose record this is, then what it records.
  drawMark(ctx, PAD, 36, 28);
  text(ctx, 'X-Dispatch', PAD + 38, 56, `500 18px ${SANS}`, FOREGROUND);
  text(ctx, labels.title.toUpperCase(), right, 55, `500 12px ${SANS}`, MUTED, {
    align: 'right',
    spacing: 2,
  });
  rule(ctx, PAD, right, 80);

  text(ctx, labels.runway, PAD, 116, `500 18px ${SANS}`, FOREGROUND, { maxWidth: inner * 0.62 });
  if (labels.date) {
    text(ctx, labels.date, right, 116, `400 14px ${READOUT}`, MUTED, { align: 'right' });
  }

  const rate = `${report.touchdownRateFpm}`;
  const rateWidth = text(ctx, rate, PAD - 2, 206, `700 84px ${READOUT}`, accent);
  text(ctx, labels.rateUnit, PAD + rateWidth + 10, 206, `400 20px ${SANS}`, MUTED);
  text(ctx, labels.rating, right, 206, `500 22px ${SANS}`, accent, {
    align: 'right',
    maxWidth: inner - rateWidth - 80,
  });

  // The rate against the rating bands, as on the card in the app.
  const barY = 236;
  let x = PAD;
  for (const band of RATING_BANDS) {
    const w = ((band.to - band.from) / RATING_SCALE_MAX) * inner;
    ctx.globalAlpha = band.rating === report.rating ? 0.9 : 0.25;
    ctx.fillStyle = RATING_COLORS[band.rating];
    ctx.fillRect(x, barY, w - 1, 6);
    x += w;
  }
  ctx.globalAlpha = 1;
  const markerX = PAD + ratingScalePosition(report.touchdownRateFpm) * inner;
  ctx.fillStyle = CARD;
  ctx.fillRect(markerX - 3, barY - 5, 6, 16);
  ctx.fillStyle = FOREGROUND;
  ctx.fillRect(markerX - 1, barY - 4, 2, 14);

  if (labels.detail) {
    text(ctx, labels.detail, PAD, 276, `400 14px ${SANS}`, MUTED, { maxWidth: inner });
  }

  const cellW = inner / COLUMNS;
  stats.forEach((stat, i) => {
    const cx = PAD + (i % COLUMNS) * cellW;
    const cy = statsTop + Math.floor(i / COLUMNS) * ROW_HEIGHT;
    text(ctx, stat.label, cx, cy, `400 13px ${SANS}`, MUTED, { maxWidth: cellW - 12 });
    text(ctx, stat.value, cx, cy + 24, `400 17px ${READOUT}`, FOREGROUND, {
      maxWidth: cellW - 12,
    });
  });

  rule(ctx, PAD, right, footerRule);
  text(ctx, labels.footer, PAD, footerRule + 26, `400 12px ${SANS}`, MUTED, {
    maxWidth: inner * 0.6,
  });
  text(ctx, 'x-dispatch.app', right, footerRule + 26, `400 12px ${READOUT}`, BRAND, {
    align: 'right',
  });

  return canvas;
}

interface TextOptions {
  align?: 'left' | 'right';
  /** The font shrinks until the text fits, so a long translation is never cut or overlapped. */
  maxWidth?: number;
  /** Letter spacing in px, for the one small-caps heading. */
  spacing?: number;
}

/** Draws one line and returns its width. */
function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  font: string,
  color: string,
  options: TextOptions = {}
): number {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = options.align ?? 'left';
  ctx.letterSpacing = `${options.spacing ?? 0}px`;
  if (options.maxWidth !== undefined) {
    let size = Number(/(\d+)px/.exec(font)?.[1] ?? 14);
    while (size > 9 && ctx.measureText(value).width > options.maxWidth) {
      size -= 1;
      ctx.font = font.replace(/\d+px/, `${size}px`);
    }
  }
  ctx.fillText(value, x, y);
  const width = ctx.measureText(value).width;
  ctx.textAlign = 'left';
  ctx.letterSpacing = '0px';
  return width;
}

function rule(ctx: CanvasRenderingContext2D, from: number, to: number, y: number): void {
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(from, y + 0.5);
  ctx.lineTo(to, y + 0.5);
  ctx.stroke();
}

/**
 * The app's mark at small size: the ring and the X of `AppLogo` (same geometry
 * on its 1024 grid, same blues), without the glow that only reads when large.
 */
function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const unit = size / 1024;
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  ctx.strokeStyle = '#3BBEEE';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, 380 * unit * 1.25, 0, Math.PI * 2);
  ctx.stroke();
  const blue = ctx.createLinearGradient(0, -320 * unit, 0, 320 * unit);
  blue.addColorStop(0, '#8AD4F1');
  blue.addColorStop(0.5, BRAND);
  blue.addColorStop(1, '#06739F');
  ctx.fillStyle = blue;
  for (const degrees of [32, -32]) {
    ctx.save();
    ctx.rotate((degrees * Math.PI) / 180);
    roundRect(ctx, -76 * unit, -320 * unit, 152 * unit, 640 * unit, 14 * unit);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Electron's clipboard module is the reliable path: the renderer's async
 * clipboard API refuses image writes unless the page holds focus.
 */
export async function copyLandingCard(
  report: LandingReport,
  labels: LandingCardLabels
): Promise<boolean> {
  try {
    await loadFonts();
    const canvas = renderLandingCard(report, labels);
    if (window.appAPI?.clipboardWriteImage) {
      return await window.appAPI.clipboardWriteImage(canvas.toDataURL('image/png'));
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return false;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
