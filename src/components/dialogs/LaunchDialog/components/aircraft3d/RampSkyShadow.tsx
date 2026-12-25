import { type RefObject, memo, useEffect, useRef, useState } from 'react';
import { AccumulativeShadows, RandomizedLight } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import type { Mesh, ShaderMaterial } from 'three';
import type { Meters } from '@/types/units';

/**
 * Sky directions gathered into the pool: enough that no single one shows as an edge, and no
 * more. Each frame of the bake draws the whole scene once and the aircraft once a light, so the
 * pool, soft by nature, is gathered coarse: 160 directions on 512 px maps (20 cm a texel).
 */
const FRAMES = 40;
const LIGHTS_PER_FRAME = 4;
const SHADOW_PX = 512;
/** Just above the concrete and under the sun's shadow (see `RAMP_SHADOW_LIFT`). */
const LIFT: Meters = 0.015;

/** The part of drei's accumulator this drives (its type is not exported). */
interface Accumulator {
  count: number;
  frames: number;
  getMesh: () => Mesh;
}

interface SkyPoolProps {
  /** The aircraft's longer side. */
  reach: Meters;
  /** Where it stands on the ramp, along z. */
  z: Meters;
  /** How dark the pool starts out; later changes are put on the finished pool. */
  depth: number;
  pool: RefObject<Accumulator | null>;
}

/**
 * The bake itself. It starts again whenever it is drawn anew, so it is kept from every change
 * but the aircraft and its place.
 */
const SkyPool = memo(function SkyPool({ reach, z, depth, pool }: SkyPoolProps) {
  const height = reach * 2;
  return (
    <AccumulativeShadows
      ref={pool as RefObject<never>}
      temporal
      frames={FRAMES}
      resolution={SHADOW_PX}
      scale={reach * 2.6}
      position={[0, LIFT, z]}
      opacity={depth}
      color="#000000"
    >
      {/* Every light on the dome over the ramp, none in a cluster: the whole sky. */}
      <RandomizedLight
        amount={LIGHTS_PER_FRAME}
        ambient={1}
        position={[0, height, 0]}
        size={reach * 1.3}
        mapSize={SHADOW_PX}
        bias={0.001}
        near={0.5}
        far={height * 2 + reach}
      />
    </AccumulativeShadows>
  );
});

interface RampSkyShadowProps {
  reach: Meters;
  z: Meters;
  /** The sky's share of the light on the ground (see `skyShadowDepth`). */
  depth: number;
  /** Once the pool is gathered, for a still picture to be gathered again over it. */
  onSettled?: () => void;
}

/**
 * The soft pool under the aircraft on the ramp, where it hides the sky from the concrete: under
 * the fuselage and the wings the ground is darker even out of the sun. Gathered once over the
 * first frames from light all over the dome, as the stand-in hangar's floor is from its lamps
 * (see `FloorShadow`), and drawn as dark as the sky's share of the light. Mounted only once the
 * apron and the aircraft are in the scene: what arrives later is not known to the bake.
 */
export function RampSkyShadow({ reach, z, depth, onSettled }: RampSkyShadowProps) {
  const pool = useRef<Accumulator | null>(null);
  // The bake starts at the first depth; later ones are put on the finished pool.
  const [first] = useState(depth);
  const wanted = useRef(depth);
  const settled = useRef(false);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    wanted.current = depth;
    invalidate();
  }, [depth, invalidate]);
  useFrame(() => {
    const api = pool.current;
    if (!api || api.count < api.frames) return;
    const material = api.getMesh().material as ShaderMaterial;
    if (material.opacity !== wanted.current) material.opacity = wanted.current;
    if (!settled.current) {
      settled.current = true;
      onSettled?.();
      invalidate();
    }
  });
  return <SkyPool reach={reach} z={z} depth={first} pool={pool} />;
}
