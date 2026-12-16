import { useEffect, useMemo, useRef } from 'react';
import { useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import type { Mesh, WebGLProgramParametersWithUniforms } from 'three';
import type { Meters } from '@/types/units';
import floorArm from '../../../../../../assets/hangar/hangar_concrete_floor_arm.jpg';
import floorColor from '../../../../../../assets/hangar/hangar_concrete_floor_diff.jpg';
import floorNormal from '../../../../../../assets/hangar/hangar_concrete_floor_nor_gl.jpg';
import { floorMarkings } from './floorMarkings';
import { createFloorMirror } from './floorMirror';
import { CONCRETE_GRADE, FLOOR_TILE_M, regraded, tiled } from './scanTextures';
import { noShadows, sunShadowOnly } from './sunShadowOnly';

const SEALED_CONCRETE = '#c9ced4';
/**
 * Tells the renderer the floor's shadings apart: with or without the mirror, and with or
 * without the sun's shadow. One function per shading, so the material keeps a stable one.
 */
const SHADINGS = {
  floor: () => 'floor',
  'floor-sun': () => 'floor-sun',
  'floor-mirror': () => 'floor-mirror',
  'floor-mirror-sun': () => 'floor-mirror-sun',
} as const;

interface ConcreteFloorProps {
  width: Meters;
  depth: Meters;
  /** The floor mirrors what stands on it, at the cost of drawing the scene twice (see `createFloorMirror`). */
  reflective?: boolean;
  /** The floor takes the sun's shadow (see `BuiltHangar.letSunIn`). */
  sunShadow?: boolean;
  /** Called once the floor is in the scene (its scans load on their own). */
  onReady?: () => void;
}

/**
 * A sealed concrete floor at y = 0 from a surface scan. X-Plane's hangar comes with a flat
 * tile picture meant to be seen from the air, so the preview lays this one in its place.
 */
export function ConcreteFloor({
  width,
  depth,
  reflective,
  sunShadow = false,
  onReady,
}: ConcreteFloorProps) {
  const scans = useTexture({ floorColor, floorNormal, floorArm });
  const textures = useMemo(() => {
    const concrete = regraded(scans.floorColor, CONCRETE_GRADE);
    const x = width / FLOOR_TILE_M;
    const z = depth / FLOOR_TILE_M;
    return {
      concrete,
      map: tiled(concrete, x, z, true),
      normalMap: tiled(scans.floorNormal, x, z, false),
      arm: tiled(scans.floorArm, x, z, false),
    };
  }, [scans, width, depth]);
  useEffect(
    () => () => Object.values(textures).forEach((texture) => texture.dispose()),
    [textures]
  );
  useEffect(() => onReady?.(), [onReady]);

  const floor = useRef<Mesh>(null);
  const mirror = useMemo(() => (reflective ? createFloorMirror() : null), [reflective]);
  useEffect(() => () => mirror?.dispose(), [mirror]);
  const shading = useMemo(() => {
    const markings = floorMarkings(width, depth);
    return (shader: WebGLProgramParametersWithUniforms) => {
      markings(shader);
      // Without the sun the floor reads no shadow map: the bake's eight would push the
      // mirrored floor past the 16 textures a material may hold.
      if (sunShadow) sunShadowOnly(shader);
      else noShadows(shader);
      mirror?.patch(shader);
    };
  }, [width, depth, mirror, sunShadow]);
  const shadingKey = `floor${mirror ? '-mirror' : ''}${sunShadow ? '-sun' : ''}` as const;
  useFrame(({ gl, scene, camera }) => {
    if (mirror && floor.current) mirror.capture(gl, scene, camera, floor.current);
  });

  return (
    <mesh ref={floor} rotation-x={-Math.PI / 2} receiveShadow={sunShadow}>
      <planeGeometry args={[width, depth]} />
      <meshStandardMaterial
        key={shadingKey}
        map={textures.map}
        normalMap={textures.normalMap}
        roughnessMap={textures.arm}
        color={SEALED_CONCRETE}
        metalness={0}
        onBeforeCompile={shading}
        customProgramCacheKey={SHADINGS[shadingKey]}
      />
    </mesh>
  );
}
