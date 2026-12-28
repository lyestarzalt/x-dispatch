import type { HangarProp } from '@/types/aircraftModel';
import type { Meters } from '@/types/units';
import type { AgpPlacement } from './agp';

const EXTINGUISHER = 'Common_Elements/Miscellaneous/fire_extinguisher_1.obj';
const BARREL = 'Common_Elements/Fuel/barrel_avgas_1.obj';

/**
 * What a working hangar keeps along its walls, from X-Plane's airport library. All of it is
 * behind the walkway line, clear of any aircraft the hall takes.
 */
export const HANGAR_PROPS: readonly HangarProp[] = [
  { object: EXTINGUISHER, wall: 'left', along: 20, inset: 0.5, heading: 90 },
  { object: EXTINGUISHER, wall: 'left', along: 60, inset: 0.5, heading: 90 },
  { object: EXTINGUISHER, wall: 'right', along: 20, inset: 0.5, heading: 270 },
  { object: EXTINGUISHER, wall: 'right', along: 60, inset: 0.5, heading: 270 },
  { object: 'Ramp_Equipment/Stair_Maint_1.obj', wall: 'left', along: 35, inset: 2, heading: 0 },
  { object: 'construction/boom_lift_1.obj', wall: 'back', along: -24, inset: 2, heading: 90 },
  { object: 'Ramp_Equipment/GPU_1.obj', wall: 'right', along: 14, inset: 2, heading: 90 },
  { object: 'Ramp_Equipment/Tow_Tractor_1.obj', wall: 'right', along: 26, inset: 2, heading: 0 },
  { object: BARREL, wall: 'back', along: 36, inset: 0.8, heading: 0 },
  { object: BARREL, wall: 'back', along: 36.8, inset: 0.8, heading: 40 },
  {
    object: 'Common_Elements/Fuel/barrel_avgas_2.obj',
    wall: 'back',
    along: 36.4,
    inset: 1.5,
    heading: 0,
  },
  {
    object: 'Common_Elements/Miscellaneous/traffic_cone_stack_1.obj',
    wall: 'left',
    along: 4,
    inset: 1,
    heading: 0,
  },
];

/**
 * Where a prop stands in a hall of these bounds (the door at the greatest z), drawn `scale`
 * times larger about the origin. The distances along the walls grow with the hall, so the
 * equipment keeps its spread; the distance from the wall does not, so it stays against it.
 */
export function propPlacement(
  prop: HangarProp,
  boundsMin: [Meters, Meters, Meters],
  boundsMax: [Meters, Meters, Meters],
  scale = 1
): AgpPlacement {
  const { object, heading } = prop;
  const [minX, , minZ] = boundsMin.map((value) => value * scale);
  const [maxX, , maxZ] = boundsMax.map((value) => value * scale);
  const along = prop.along * scale;
  if (prop.wall === 'back') {
    const middle = ((minX ?? 0) + (maxX ?? 0)) / 2;
    return { object, heading, height: 0, x: middle + along, z: (minZ ?? 0) + prop.inset };
  }
  const x = prop.wall === 'left' ? (minX ?? 0) + prop.inset : (maxX ?? 0) - prop.inset;
  return { object, heading, height: 0, x, z: (maxZ ?? 0) - along };
}
