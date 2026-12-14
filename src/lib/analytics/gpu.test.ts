import { describe, expect, it } from 'vitest';
import { sanitizeEvent } from './events';
import { gpuModel, gpuVendor } from './gpu';

const CARDS: [renderer: string, vendor: string, model: string][] = [
  [
    'ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)',
    'apple',
    'Apple M1 Pro',
  ],
  [
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'nvidia',
    'NVIDIA GeForce RTX 3070',
  ],
  [
    'ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'intel',
    'Intel(R) UHD Graphics 630',
  ],
  [
    'ANGLE (NVIDIA Corporation, NVIDIA GeForce GTX 1080/PCIe/SSE2, OpenGL 4.5.0 NVIDIA 535.54)',
    'nvidia',
    'NVIDIA GeForce GTX 1080',
  ],
  [
    'ANGLE (AMD, AMD Radeon RX 580 Series (polaris10, LLVM 15.0.7, DRM 3.49, 6.2.0), OpenGL 4.6)',
    'amd',
    'AMD Radeon RX 580 Series',
  ],
  [
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'software',
    'Vulkan 1.3.0',
  ],
];

describe('graphics card names', () => {
  it.each(CARDS)('reads %s', (renderer, vendor, model) => {
    expect(gpuVendor(renderer)).toBe(vendor);
    expect(gpuModel(renderer)).toBe(model);
  });

  it('says unknown when the browser gives no name', () => {
    expect(gpuVendor(null)).toBe('unknown');
    expect(gpuModel(null)).toBeNull();
    expect(gpuModel('')).toBeNull();
  });

  it('keeps a model to the letters a card name is made of, and to 48 of them', () => {
    const model = gpuModel(`Odd\\Card: "C:/Users/bob" ${'x'.repeat(80)}`);
    expect(model).toMatch(/^[A-Za-z0-9 .+()-]{2,48}$/);
  });

  it('is accepted by the schema as cleaned, and refused as anything else', () => {
    const visit = {
      outcome: 'shown',
      hangar: 'xplane',
      load_time: '500ms_2s',
      frame_time: '20_35ms',
      context_lost: false,
      high_detail: true,
      reflection: false,
      depth_of_field: false,
      lights: true,
      walked: false,
      picture_saved: true,
      time_open: 'under_10s',
      gpu_vendor: 'apple',
      gpu_model: 'Apple M1 Pro',
      pixels: '1_2mp',
    };
    expect(sanitizeEvent('preview_3d_closed', visit)?.properties).toEqual(visit);
    expect(sanitizeEvent('preview_3d_closed', { ...visit, gpu_model: null })).not.toBeNull();
    expect(
      sanitizeEvent('preview_3d_closed', { ...visit, gpu_model: 'C:\\Users\\bob' })
    ).toBeNull();
    expect(sanitizeEvent('preview_3d_closed', { ...visit, gpu_model: 'x'.repeat(49) })).toBeNull();
  });
});
