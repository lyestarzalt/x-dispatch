import { type ElementRef, memo, useRef } from 'react';
import { AccumulativeShadows, RandomizedLight } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import type { Meters } from '@/types/units';

/**
 * Where a hangar's lamps hang, as the shadow sees them: about this high, spread this far from
 * the middle (Laminar's hall has them 18 to 23 m up, 21 m either side of the ridge).
 */
const LAMP_FIELD: { height: Meters; spread: Meters } = { height: 20, spread: 22 };
/** Light directions gathered into the shadow: enough that no single one shows as an edge. */
const FRAMES = 60;
const LIGHTS_PER_FRAME = 8;
/** The share of the light that comes from all around, off the walls and the roof. */
const BOUNCED_SHARE = 0.5;
const SHADOW_COLOR = '#000000';
const SHADOW_PX = 1024;
/** Just above the floor, so the two never fight over a pixel. */
const LIFT: Meters = 0.012;

interface FloorShadowProps {
  /** The aircraft's longer side. */
  reach: Meters;
  /**
   * Called once the shadow is gathered. Until then each of its lights holds a shadow texture
   * in every material, which leaves no room for the lamps' own shadows (16 textures in all).
   */
  onGathered?: () => void;
}

/**
 * The aircraft's shadow on the hangar floor. A dozen lamps high in the roof do not throw one
 * shadow each so much as a soft pool, darkest under the fuselage. That pool is gathered once,
 * over the first frames after the aircraft arrives, from lights placed where the lamps hang, and
 * kept as a picture on the floor: after that it costs nothing to draw.
 */
export const FloorShadow = memo(function FloorShadow({ reach, onGathered }: FloorShadowProps) {
  const shadows = useRef<ElementRef<typeof AccumulativeShadows>>(null);
  const told = useRef(false);
  useFrame(() => {
    // `count` is the frames gathered so far; the frame after the last, its lights are put away.
    if (told.current || (shadows.current?.count ?? 0) < FRAMES) return;
    told.current = true;
    onGathered?.();
  });
  return (
    <AccumulativeShadows
      ref={shadows}
      temporal
      frames={FRAMES}
      resolution={SHADOW_PX}
      scale={reach * 2.4}
      position={[0, LIFT, 0]}
      opacity={0.9}
      color={SHADOW_COLOR}
    >
      <RandomizedLight
        amount={LIGHTS_PER_FRAME}
        radius={LAMP_FIELD.spread}
        ambient={BOUNCED_SHARE}
        position={[0, LAMP_FIELD.height, 0]}
        size={reach * 1.2}
        mapSize={SHADOW_PX}
        bias={0.001}
        near={1}
        far={LAMP_FIELD.height * 4}
      />
    </AccumulativeShadows>
  );
});
