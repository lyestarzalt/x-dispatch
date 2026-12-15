import { ShaderChunk, type WebGLProgramParametersWithUniforms } from 'three';
import { describe, expect, it } from 'vitest';
import { LIGHTS_WITHOUT_LAMP_SHADOWS, sunShadowOnly } from './sunShadowOnly';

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
});
