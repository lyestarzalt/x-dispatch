import {
  Matrix4,
  PerspectiveCamera,
  ShaderChunk,
  ShaderLib,
  Vector3,
  Vector4,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { describe, expect, it } from 'vitest';
import {
  SHADOWMAP_PARS_FRAGMENT_PER_PIXEL,
  SHADOWMAP_PARS_VERTEX_PER_PIXEL,
  SHADOWMAP_VERTEX_PER_PIXEL,
  spotCoordsPerPixel,
} from './spotCoordsPerPixel';

const physical = (): WebGLProgramParametersWithUniforms =>
  ({
    vertexShader: ShaderLib.physical.vertexShader,
    fragmentShader: ShaderLib.physical.fragmentShader,
  }) as WebGLProgramParametersWithUniforms;

describe('spotCoordsPerPixel', () => {
  // Six lamp shadows gave every vertex six more outputs to write, in the view and again in the
  // floor mirror: a third of a High detail frame on a tile-based graphics card.
  it('leaves the spot coordinates out of what a vertex hands on', () => {
    expect(ShaderChunk.shadowmap_pars_vertex).toContain('varying vec4 vSpotLightCoord[');
    expect(ShaderChunk.shadowmap_vertex).toContain('vSpotLightCoord[ i ] = spotLightMatrix[ i ]');
    expect(SHADOWMAP_PARS_VERTEX_PER_PIXEL).not.toContain('vSpotLightCoord');
    expect(SHADOWMAP_VERTEX_PER_PIXEL).not.toContain('vSpotLightCoord');
    expect(SHADOWMAP_PARS_FRAGMENT_PER_PIXEL).not.toMatch(/varying vec4 vSpotLightCoord/);
    expect(SHADOWMAP_PARS_FRAGMENT_PER_PIXEL).toContain('uniform mat4 spotLightMatrix[');
  });

  it('works them out per pixel before the lights are summed', () => {
    const shader = physical();
    spotCoordsPerPixel(shader);
    expect(shader.vertexShader).not.toContain('#include <shadowmap_pars_vertex>');
    expect(shader.vertexShader).not.toContain('#include <shadowmap_vertex>');
    expect(shader.vertexShader).not.toContain('vSpotLightCoord');
    expect(shader.fragmentShader).not.toContain('#include <shadowmap_pars_fragment>');
    const computed = shader.fragmentShader.indexOf('vSpotLightCoord[ i ] = spotLightMatrix[ i ]');
    expect(computed).toBeGreaterThan(
      shader.fragmentShader.indexOf('#include <normal_fragment_begin>')
    );
    expect(computed).toBeLessThan(
      shader.fragmentShader.indexOf('#include <lights_fragment_begin>')
    );
  });

  // The pixel's place in the world comes back from its place before the camera:
  // cameraPosition + (viewPosition, 0) * viewMatrix, which is the view's rotation undone.
  it('finds the world point a pixel shows, for the view and for the floor mirror', () => {
    const view = new PerspectiveCamera();
    view.position.set(12, 4, -30);
    view.lookAt(0, 3, 0);
    view.updateMatrixWorld();
    const mirror = new PerspectiveCamera();
    mirror.position.set(12, -4, -30);
    mirror.up.set(0, 1, 0).applyMatrix4(new Matrix4().extractRotation(view.matrixWorld));
    mirror.up.reflect(new Vector3(0, 1, 0));
    mirror.lookAt(0, -3, 0);
    mirror.updateMatrixWorld();
    for (const camera of [view, mirror]) {
      const viewMatrix = camera.matrixWorld.clone().invert();
      const world = new Vector4(3, 2.5, 7, 1);
      const seen = world.clone().applyMatrix4(viewMatrix);
      const back = new Vector4(seen.x, seen.y, seen.z, 0).applyMatrix4(
        viewMatrix.clone().transpose()
      );
      const found = back.add(new Vector4(...camera.position.toArray(), 0));
      expect(found.x).toBeCloseTo(3, 5);
      expect(found.y).toBeCloseTo(2.5, 5);
      expect(found.z).toBeCloseTo(7, 5);
    }
  });
});
