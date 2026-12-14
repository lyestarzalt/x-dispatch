import { CopyPass, type EffectComposer, type Pass, RenderPass } from 'postprocessing';

/**
 * Takes out of the effect chain the work that changes nothing in the picture. Cheap enough to
 * call before every frame, which also covers a chain that was rebuilt since the last one.
 *
 * - Only the buffer the scene is drawn into needs smoothed edges. The chain multisamples the one
 *   its full-screen effects write to as well: four samples a pixel written, then resolved again,
 *   for a picture with no edges in it.
 * - `last` puts its picture on the screen itself, so the copy the chain adds after it to do that
 *   is a second full-screen pass for nothing.
 * - The scene's depth is resolved and copied for the effects that read it. With none of them
 *   running (`depthRead` false) both copies are skipped.
 */
export function trimEffectChain(chain: EffectComposer, last: Pass, depthRead: boolean): void {
  const written = chain.outputBuffer;
  if (written.samples !== 0) {
    written.samples = 0;
    written.dispose();
  }
  const after = chain.passes[chain.passes.indexOf(last) + 1];
  if (after instanceof CopyPass && after.enabled) {
    after.enabled = false;
    after.renderToScreen = false;
    last.renderToScreen = true;
  }
  chain.inputBuffer.resolveDepthBuffer = depthRead;
  for (const pass of chain.passes) {
    if (pass instanceof RenderPass) pass.needsDepthBlit = depthRead;
  }
}
