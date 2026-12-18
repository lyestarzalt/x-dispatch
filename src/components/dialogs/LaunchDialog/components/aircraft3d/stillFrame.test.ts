import type { Texture, WebGLRenderTarget, WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { STILL_FRAMES, StillFramePass } from './stillFrame';

interface Draw {
  into: WebGLRenderTarget | null;
  from: unknown;
  less: unknown;
}

/** A renderer that only notes what each full-screen draw reads and where it writes. */
function noting(pass: StillFramePass) {
  const draws: Draw[] = [];
  let target: WebGLRenderTarget | null = null;
  const material = pass.fullscreenMaterial as unknown as {
    uniforms: Record<string, { value: unknown }>;
  };
  const renderer = {
    autoClear: true,
    setRenderTarget: (next: WebGLRenderTarget | null) => {
      target = next;
    },
    render: () =>
      draws.push({
        into: target,
        from: material.uniforms.inputBuffer!.value,
        less: material.uniforms.less!.value,
      }),
  } as unknown as WebGLRenderer;
  const frame = (name: string) => {
    const input = { texture: { name } as unknown as Texture } as WebGLRenderTarget;
    pass.render(renderer, input, null as unknown as WebGLRenderTarget);
  };
  return { draws, frame };
}

describe('StillFramePass', () => {
  it('keeps what a flash adds to the same frame without it, not to the last one gathered', () => {
    const pass = new StillFramePass();
    const { draws, frame } = noting(pass);
    pass.start();
    for (let i = 1; i <= STILL_FRAMES; i++) frame(`gathered ${i}`);
    expect(pass.complete).toBe(true);

    // The first frame asked for is drawn without the flash, as the one to subtract.
    expect(pass.flashLit(0)).toBe(false);
    pass.captureFlash(0);
    frame('unlit');
    expect(pass.hasFlash(0)).toBe(false);

    // The next is the same frame with the flash lit: what it adds is kept.
    expect(pass.flashLit(0)).toBe(true);
    pass.captureFlash(0);
    draws.length = 0;
    frame('lit');
    expect(pass.hasFlash(0)).toBe(true);
    expect(draws[0]?.from).toEqual({ name: 'lit' });
    pass.dispose();
  });

  it('subtracts the frame drawn without the flash', () => {
    const pass = new StillFramePass();
    const { draws, frame } = noting(pass);
    pass.start();
    for (let i = 1; i <= STILL_FRAMES; i++) frame(`gathered ${i}`);
    pass.captureFlash(1);
    frame('unlit');
    pass.captureFlash(1);
    frame('lit');
    const kept = draws.find((draw) => (draw.from as { name: string }).name === 'lit' && draw.less);
    const writes = draws.filter((draw) => draw.into?.texture === kept?.less);
    expect(writes.map((draw) => (draw.from as { name: string }).name)).toEqual(['unlit']);
    pass.dispose();
  });
});
