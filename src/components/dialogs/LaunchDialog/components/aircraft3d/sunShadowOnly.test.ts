import { ShaderChunk, type WebGLProgramParametersWithUniforms } from 'three';
import { describe, expect, it } from 'vitest';
import {
  LIGHTS_WITHOUT_LAMP_SHADOWS,
  LIGHTS_WITHOUT_SHADOWS,
  noShadows,
  sunShadowOnly,
} from './sunShadowOnly';

describe('sunShadowOnly', () => {
  it('finds the lamp shadow line in this version of three and takes only that out', () => {
    expect(ShaderChunk.lights_fragment_begin).toContain('spotShadowMap');
    expect(LIGHTS_WITHOUT_LAMP_SHADOWS).not.toContain('spotShadowMap');
    expect(LIGHTS_WITHOUT_LAMP_SHADOWS).toContain('getShadow( directionalShadowMap');
    expect(LIGHTS_WITHOUT_LAMP_SHADOWS.split('\n')).toHaveLength(
      ShaderChunk.lights_fragment_begin.split('\n').length
    );
  });

  it('puts that lighting in a material', () => {
    const shader = {
      fragmentShader: 'void main() {\n#include <lights_fragment_begin>\n}',
    } as WebGLProgramParametersWithUniforms;
    sunShadowOnly(shader);
    expect(shader.fragmentShader).toContain('directionalShadowMap');
    expect(shader.fragmentShader).not.toContain('#include <lights_fragment_begin>');
  });

  // During the floor-shadow bake eight lights each hold a shadow map; read by the floor beside its
  // own nine textures they made 17, over the 16 a material may hold, and its shader failed.
  it('reads no shadow map at all for a surface that takes none', () => {
    expect(ShaderChunk.lights_fragment_begin).toMatch(/getShadow\( directionalShadowMap/);
    expect(LIGHTS_WITHOUT_SHADOWS).not.toMatch(/ShadowMap\[/);
    expect(LIGHTS_WITHOUT_SHADOWS.split('\n')).toHaveLength(
      ShaderChunk.lights_fragment_begin.split('\n').length
    );
    const shader = {
      fragmentShader: 'void main() {\n#include <lights_fragment_begin>\n}',
    } as WebGLProgramParametersWithUniforms;
    noShadows(shader);
    expect(shader.fragmentShader).not.toMatch(/ShadowMap\[/);
  });
});
