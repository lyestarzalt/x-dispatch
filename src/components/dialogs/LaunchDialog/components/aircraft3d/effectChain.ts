import { CopyPass, type EffectComposer, RenderPass } from 'postprocessing';

/**
 * Takes out of the effect chain the work that changes nothing in the picture. Cheap enough to
 * call before every frame, which also covers a chain that was rebuilt since the last one.
 *
 * - Only the buffer the scene is drawn into needs smoothed edges. The chain multisamples the one
 *   its full-screen effects write to as well: four samples a pixel written, then resolved again,
 *   for a picture with no edges in it.
 * - The last pass puts its picture on the screen itself, so the copy the chain adds after it to
 *   do that is a second full-screen pass for nothing.
 * - The scene's depth is resolved and copied for the effects that read it. With none of them
 *   running (`depthRead` false) both copies are skipped.
 */
export function trimEffectChain(chain: EffectComposer, depthRead: boolean): void {
  const written = chain.outputBuffer;
  if (written.samples !== 0) {
    written.samples = 0;
    written.dispose();
  }
  const copy = chain.passes.at(-1);
  const last = chain.passes.at(-2);
  if (copy instanceof CopyPass && copy.enabled && last) {
    copy.enabled = false;
    copy.renderToScreen = false;
    last.renderToScreen = true;
  }
  // Only the last pass draws to the screen. One that was last before the chain changed keeps
  // the flag otherwise, and draws a second picture over the screen on every frame.
  const final = copy instanceof CopyPass && !copy.enabled ? last : copy;
  for (const pass of chain.passes) if (pass !== final) pass.renderToScreen = false;
  chain.inputBuffer.resolveDepthBuffer = depthRead;
  for (const pass of chain.passes) {
    if (pass instanceof RenderPass) pass.needsDepthBlit = depthRead;
  }
}
