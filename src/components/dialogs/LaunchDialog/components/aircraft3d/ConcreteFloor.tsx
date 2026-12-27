import { useEffect, useMemo, useRef } from 'react';
import { useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import type { Mesh, Object3D, WebGLProgramParametersWithUniforms } from 'three';
import type { Meters } from '@/types/units';
import floorArm from '../../../../../../assets/hangar/hangar_concrete_floor_arm.jpg';
import floorColor from '../../../../../../assets/hangar/hangar_concrete_floor_diff.jpg';
import floorNormal from '../../../../../../assets/hangar/hangar_concrete_floor_nor_gl.jpg';
import { floorMarkings } from './floorMarkings';
import { MIRROR_PARTS_MOVING, createFloorMirror, floorMirrorMoving } from './floorMirror';
import { lightFromHall } from './hallLight';
import { CONCRETE_GRADE, FLOOR_TILE_M, regraded, tiled } from './scanTextures';

const SEALED_CONCRETE = '#c9ced4';
/**
 * Tells the renderer the floor's shadings apart: with or without the mirror. One function per
 * shading, so the material keeps a stable one.
 */
const SHADINGS = {
  floor: () => 'floor',
  'floor-mirror': () => 'floor-mirror',
} as const;

interface ConcreteFloorProps {
  width: Meters;
  depth: Meters;
  /** The floor mirrors what stands on it, at the cost of drawing the scene twice (see `createFloorMirror`). */
  reflective?: boolean;
  /** What the mirror leaves out (see `FloorMirror.capture`). */
  unmirrored?: Object3D | null;
  /** Called once the floor is in the scene (its scans load on their own). */
  onReady?: () => void;
}

/**
 * A sealed concrete floor at y = 0 from a surface scan. X-Plane's hangar comes with a flat
 * tile picture meant to be seen from the air, so the preview lays this one in its place. It
 * takes the lamps' and the sun's shadows as everything else in the hall does. Its own nine
 * textures and their seven shadow maps make the 16 a material may hold: one more of either
 * and its shader fails.
 */
export function ConcreteFloor({
  width,
  depth,
  reflective,
  unmirrored,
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
      lightFromHall(shader);
      mirror?.patch(shader);
    };
  }, [width, depth, mirror]);
  const shadingKey = `floor${mirror ? '-mirror' : ''}` as const;
  useFrame(({ gl, scene, camera }) => {
    if (!mirror || !floor.current) return;
    // While the camera moves, each mirrored picture is spread over a few frames.
    const parts = floorMirrorMoving.value ? MIRROR_PARTS_MOVING : 1;
    mirror.capture(gl, scene, camera, floor.current, unmirrored, parts);
  });

  return (
    <mesh ref={floor} rotation-x={-Math.PI / 2} receiveShadow>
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
