import { useEffect, useMemo } from 'react';
import { useTexture } from '@react-three/drei';
import type { Meters } from '@/types/units';
import floorArm from '../../../../../../assets/hangar/hangar_concrete_floor_arm.jpg';
import floorColor from '../../../../../../assets/hangar/hangar_concrete_floor_diff.jpg';
import floorNormal from '../../../../../../assets/hangar/hangar_concrete_floor_nor_gl.jpg';
import { CONCRETE_GRADE, FLOOR_TILE_M, regraded, tiled } from './scanTextures';

const SEALED_CONCRETE = '#c9ced4';

interface ConcreteFloorProps {
  width: Meters;
  depth: Meters;
  /** Called once the floor is in the scene (its scans load on their own). */
  onReady?: () => void;
}

/**
 * A sealed concrete floor at y = 0 from a surface scan. X-Plane's hangar comes with a flat
 * tile picture meant to be seen from the air, so the preview lays this one in its place.
 */
export function ConcreteFloor({ width, depth, onReady }: ConcreteFloorProps) {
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

  return (
    <mesh rotation-x={-Math.PI / 2}>
      <planeGeometry args={[width, depth]} />
      <meshStandardMaterial
        map={textures.map}
        normalMap={textures.normalMap}
        roughnessMap={textures.arm}
        color={SEALED_CONCRETE}
        metalness={0}
      />
    </mesh>
  );
}
