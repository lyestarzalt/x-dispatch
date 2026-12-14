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
    const { composer, last } = chain();
    composer.inputBuffer.samples = 4;
    composer.outputBuffer.samples = 4;
    trimEffectChain(composer, last, true);
    expect(composer.inputBuffer.samples).toBe(4);
    expect(composer.outputBuffer.samples).toBe(0);
  });

  it('lets the last pass draw to the screen in place of the copy after it', () => {
    const { composer, last, copy } = chain();
    trimEffectChain(composer, last, true);
    expect(copy.enabled).toBe(false);
    expect(last.renderToScreen).toBe(true);
  });

  it('copies the depth only while an effect reads it', () => {
    const { composer, scene, last } = chain();
    trimEffectChain(composer, last, false);
    expect(composer.inputBuffer.resolveDepthBuffer).toBe(false);
    expect(scene.needsDepthBlit).toBe(false);
    trimEffectChain(composer, last, true);
    expect(composer.inputBuffer.resolveDepthBuffer).toBe(true);
    expect(scene.needsDepthBlit).toBe(true);
  });
});
