import { memo } from 'react';
import { AccumulativeShadows, RandomizedLight } from '@react-three/drei';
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
}

/**
 * The aircraft's shadow on the stand-in hangar's floor, whose lamps are lit panels that throw
 * no shadow of their own. A soft pool, darkest under the fuselage, gathered once over the first
 * frames after the aircraft arrives from lights placed where lamps would hang, and kept as a
 * picture on the floor. It is mounted only once the stand-in hall is in the scene: what arrives
 * later is not known to the bake and would be drawn into its picture.
 */
export const FloorShadow = memo(function FloorShadow({ reach }: FloorShadowProps) {
  return (
    <AccumulativeShadows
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
