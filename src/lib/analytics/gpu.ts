import type { AnalyticsGpuVendor } from './events';

/** The longest model name kept (see the `model` rule in `events.ts`). */
const LONGEST_MODEL = 48;

/**
 * The graphics card's maker, from the name the browser gives for it
 * (`UNMASKED_RENDERER_WEBGL`). `software` is a view drawn without a card at all.
 */
export function gpuVendor(renderer: string | null): AnalyticsGpuVendor {
  if (!renderer) return 'unknown';
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer)) return 'software';
  if (/apple/i.test(renderer)) return 'apple';
  if (/nvidia|geforce|quadro/i.test(renderer)) return 'nvidia';
  if (/\bamd\b|radeon|\bati\b/i.test(renderer)) return 'amd';
  if (/intel/i.test(renderer)) return 'intel';
  return 'other';
}

/**
 * The card's model out of the same name, without the driver, the device number and the drawing
 * API around it: `ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0,
 * D3D11)` gives `NVIDIA GeForce RTX 3070`. Null when there is nothing left to name.
 */
export function gpuModel(renderer: string | null): string | null {
  if (!renderer) return null;
  const angle = /^ANGLE \((.*)\)$/.exec(renderer.trim());
  // Inside ANGLE's brackets: maker, card, driver.
  const card = angle ? (angle[1]?.split(', ')[1] ?? '') : renderer;
  const model = card
    .replace(/^ANGLE Metal Renderer: /, '')
    .replace(/ (\(|Direct3D|OpenGL).*$/, '')
    .replace(/\/PCIe.*$/, '')
    .replace(/[^A-Za-z0-9 .+()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LONGEST_MODEL)
    .trim();
  return model.length >= 2 ? model : null;
}
