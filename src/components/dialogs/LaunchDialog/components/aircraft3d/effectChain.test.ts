import { CopyPass, EffectComposer, Pass, RenderPass } from 'postprocessing';
import { PerspectiveCamera, Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { trimEffectChain } from './effectChain';

/** A chain as the preview builds it: the scene, a last pass, and the copy added after it. */
function chain() {
  const composer = new EffectComposer(undefined, { multisampling: 4 });
  const scene = new RenderPass(new Scene(), new PerspectiveCamera());
  const last = new Pass('Last');
  const copy = new CopyPass();
  composer.passes.push(scene, last, copy);
  copy.renderToScreen = true;
  return { composer, scene, last, copy };
}

describe('trimEffectChain', () => {
  it('multisamples only the buffer the scene is drawn into', () => {
    const { composer } = chain();
    composer.inputBuffer.samples = 4;
    composer.outputBuffer.samples = 4;
    trimEffectChain(composer, true);
    expect(composer.inputBuffer.samples).toBe(4);
    expect(composer.outputBuffer.samples).toBe(0);
  });

  it('lets the last pass draw to the screen in place of the copy after it', () => {
    const { composer, last, copy } = chain();
    trimEffectChain(composer, true);
    expect(copy.enabled).toBe(false);
    expect(last.renderToScreen).toBe(true);
  });

  it('copies the depth only while an effect reads it', () => {
    const { composer, scene } = chain();
    trimEffectChain(composer, false);
    expect(composer.inputBuffer.resolveDepthBuffer).toBe(false);
    expect(scene.needsDepthBlit).toBe(false);
    trimEffectChain(composer, true);
    expect(composer.inputBuffer.resolveDepthBuffer).toBe(true);
    expect(scene.needsDepthBlit).toBe(true);
  });

  // The still picture is gathered before the exposure and the tone curve, so it is not the
  // last pass: whichever is takes the copy's place.
  it('lets whichever pass is last draw to the screen', () => {
    const { composer, last, copy } = chain();
    const toneCurve = new Pass('Tone curve');
    composer.passes.splice(composer.passes.indexOf(copy), 0, toneCurve);
    trimEffectChain(composer, true);
    expect(copy.enabled).toBe(false);
    expect(toneCurve.renderToScreen).toBe(true);
    expect(last.renderToScreen).toBe(false);
  });

  it('takes the screen from a pass that was last before the chain changed', () => {
    const { composer, last, copy } = chain();
    last.renderToScreen = true;
    const toneCurve = new Pass('Tone curve');
    composer.passes.splice(composer.passes.indexOf(copy), 0, toneCurve);
    trimEffectChain(composer, true);
    expect(last.renderToScreen).toBe(false);
    expect(toneCurve.renderToScreen).toBe(true);
  });
});
