import type { Texture, WebGLRenderTarget, WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { MOST_STILL_FRAMES, STILL_FRAMES, StillFramePass, framesForBlur } from './stillFrame';

interface Draw {
  into: WebGLRenderTarget | null;
  from: unknown;
  less: unknown;
  opacity: unknown;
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
        opacity: material.uniforms.opacity!.value,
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

  // Each frame gathered looks through another point of the lens. Shown as their mean so far,
  // the first few made whatever is out of focus jump about before it blurred.
  it('fades from the last moving frame into the frames gathered so far', () => {
    const pass = new StillFramePass();
    const { draws, frame } = noting(pass);
    frame('moving');
    pass.start();
    draws.length = 0;
    frame('gathered 1');
    const shown = draws.filter((draw) => draw.into === null);
    expect(shown).toHaveLength(2);
    // Under it all, the picture as it was when the camera stopped.
    expect(shown[0]?.from).not.toEqual({ name: 'gathered 1' });
    expect(shown[0]?.opacity).toBe(1);
    // Over it, the mean so far, counting for as much as the share of frames gathered.
    expect(shown[1]?.opacity).toBeCloseTo(1 / STILL_FRAMES);

    for (let i = 2; i <= STILL_FRAMES; i++) {
      draws.length = 0;
      frame(`gathered ${i}`);
    }
    // Once all are gathered the mean alone is shown.
    expect(draws.filter((draw) => draw.into === null)).toHaveLength(1);
    pass.dispose();
  });
});

describe('framesForBlur', () => {
  it('keeps the usual count while the blur is a few pixels wide', () => {
    expect(framesForBlur(0)).toBe(STILL_FRAMES);
    expect(framesForBlur(10)).toBe(STILL_FRAMES);
  });

  it('takes as many frames as fill the blur with copies two pixels apart', () => {
    // A disc 30 px across holds pi/4 * 15 * 15 = 177 two-pixel cells, made even.
    expect(framesForBlur(30)).toBe(178);
    expect(framesForBlur(30) % 2).toBe(0);
  });

  it('stops at the most a picture is given', () => {
    expect(framesForBlur(400)).toBe(MOST_STILL_FRAMES);
  });
});

describe('a picture that takes more frames', () => {
  it('is complete only once all of them are gathered', () => {
    const pass = new StillFramePass();
    const { frame } = noting(pass);
    pass.start(STILL_FRAMES * 2);
    for (let i = 1; i <= STILL_FRAMES; i++) frame(`gathered ${i}`);
    expect(pass.complete).toBe(false);
    for (let i = 1; i <= STILL_FRAMES; i++) frame(`gathered ${STILL_FRAMES + i}`);
    expect(pass.complete).toBe(true);
    expect(pass.frames).toBe(STILL_FRAMES * 2);
    pass.dispose();
  });
});
