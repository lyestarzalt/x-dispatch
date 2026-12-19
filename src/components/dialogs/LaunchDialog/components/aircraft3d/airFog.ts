import { FogExp2, ShaderChunk } from 'three';

const SQUARED = 'exp( - fogDensity * fogDensity * vFogDepth * vFogDepth )';
const FLAT_DEPTH = 'vFogDepth = - mvPosition.z;';

let lawSet = false;

/**
 * Makes three.js's fog follow the air's own law: what gets through a distance is
 * `exp(-extinction * distance)` (Beer-Lambert), along the line of sight. three.js squares the
 * exponent and measures straight ahead of the camera, which is neither. Every material of the
 * library compiled after this obeys it; the preview is the only three.js scene in the app.
 */
function followBeerLambert(): void {
  if (lawSet) return;
  lawSet = true;
  ShaderChunk.fog_fragment = ShaderChunk.fog_fragment.replace(
    SQUARED,
    'exp( - fogDensity * vFogDepth )'
  );
  ShaderChunk.fog_vertex = ShaderChunk.fog_vertex.replace(
    FLAT_DEPTH,
    'vFogDepth = length( mvPosition.xyz );'
  );
}

/** Whether three.js's fog still reads as this file expects: a new version may word it otherwise. */
export function fogLawFound(): boolean {
  return ShaderChunk.fog_fragment.includes(SQUARED) && ShaderChunk.fog_vertex.includes(FLAT_DEPTH);
}

/** The air of the scene: black until its light is known, and as clear as `setAir` says. */
export function createAir(): FogExp2 {
  followBeerLambert();
  return new FogExp2(0x000000, 0);
}

/**
 * Sets how much the air takes out of a line of sight, per metre (see `extinctionFor`).
 */
export function setAir(air: FogExp2, extinction: number): void {
  air.density = extinction;
}
