import { ShaderChunk } from 'three';
import { describe, expect, it } from 'vitest';
import { createAir, fogLawFound, setAir } from './airFog';

describe('airFog', () => {
  it("finds three.js's fog as written, then makes it follow the air's own law", () => {
    // Fails when a three.js upgrade words its fog otherwise: the replacement would do nothing.
    expect(fogLawFound()).toBe(true);
    const air = createAir();
    expect(ShaderChunk.fog_fragment).toContain('exp( - fogDensity * vFogDepth )');
    expect(ShaderChunk.fog_vertex).toContain('vFogDepth = length( mvPosition.xyz );');
    setAir(air, 0.0075);
    expect(air.density).toBe(0.0075);
  });
});
