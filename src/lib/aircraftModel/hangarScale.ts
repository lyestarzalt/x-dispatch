import type {
  AircraftModel,
  AircraftModelPart,
  HangarPropLayout,
  HangarScene,
  PlacedObject,
} from '@/types/aircraftModel';
import type { Meters } from '@/types/units';
import { propPlacement } from './hangarProps';

/** The parts with every position `scale` times further from the origin. */
function scaledParts(parts: AircraftModelPart[], scale: number): AircraftModelPart[] {
  return parts.map((part) => ({
    ...part,
    positions: part.positions.map((value) => value * scale),
  }));
}

function scaledPoint(point: [Meters, Meters, Meters], scale: number): [Meters, Meters, Meters] {
  return [point[0] * scale, point[1] * scale, point[2] * scale];
}

/**
 * A model drawn `scale` times larger about its origin. The texture coordinates stay, so the
 * pictures stretch with the faces; the normals stay, as a uniform scale turns no face.
 */
function scaledModel(model: AircraftModel, scale: number): AircraftModel {
  return {
    ...model,
    parts: scaledParts(model.parts, scale),
    lights: model.lights.map((light) => ({
      ...light,
      position: scaledPoint(light.position, scale),
    })),
    boundsMin: scaledPoint(model.boundsMin, scale),
    boundsMax: scaledPoint(model.boundsMax, scale),
    placed: model.placed?.map((placed) => ({
      ...placed,
      min: [placed.min[0] * scale, placed.min[1] * scale],
      max: [placed.max[0] * scale, placed.max[1] * scale],
    })),
  };
}

/**
 * The equipment along the walls of a hall drawn `scale` times larger: each piece whole, at its
 * own size, moved to where `propPlacement` puts it in the larger hall.
 */
function movedProps(
  props: AircraftModel,
  layout: HangarPropLayout[],
  hall: AircraftModel,
  scale: number
): AircraftModel {
  const parts = props.parts.map((part) => ({ ...part, positions: part.positions.slice() }));
  const placed: PlacedObject[] = (props.placed ?? []).map((each) => ({
    ...each,
    min: [...each.min],
    max: [...each.max],
  }));
  let first = 0;
  let placedIndex = 0;
  for (const { prop, parts: count } of layout) {
    const from = propPlacement(prop, hall.boundsMin, hall.boundsMax);
    const to = propPlacement(prop, hall.boundsMin, hall.boundsMax, scale);
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    for (const part of parts.slice(first, first + count)) {
      for (let i = 0; i < part.positions.length; i += 3) {
        part.positions[i] = (part.positions[i] ?? 0) + dx;
        part.positions[i + 2] = (part.positions[i + 2] ?? 0) + dz;
      }
    }
    if (count > 0) {
      const box = placed[placedIndex++];
      if (box) {
        box.min = [box.min[0] + dx, box.min[1] + dz];
        box.max = [box.max[0] + dx, box.max[1] + dz];
      }
    }
    first += count;
  }
  const boundsMin: [Meters, Meters, Meters] = [Infinity, Infinity, Infinity];
  const boundsMax: [Meters, Meters, Meters] = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    for (let i = 0; i < part.positions.length; i++) {
      const axis = i % 3;
      const value = part.positions[i] ?? 0;
      if (value < (boundsMin[axis] ?? Infinity)) boundsMin[axis] = value;
      if (value > (boundsMax[axis] ?? -Infinity)) boundsMax[axis] = value;
    }
  }
  return { ...props, parts, placed, boundsMin, boundsMax };
}

/**
 * X-Plane's hangar drawn `scale` times larger about its door, for an aircraft the camera could
 * not otherwise be seen whole in (see `hangarScaleFor`). The hall, its door and its outer walls
 * grow, their pictures with them. Each lamp hangs as much higher and gives the square of it more
 * light, so the floor is lit as before. The equipment keeps its size and is moved out to the
 * walls. At 1 the scene comes back as it is.
 */
export function scaleHangarScene(scene: HangarScene, scale: number): HangarScene {
  if (scale === 1) return scene;
  return {
    ...scene,
    structure: scaledModel(scene.structure, scale),
    door: scene.door && scaledModel(scene.door, scale),
    shell: scene.shell && scaledModel(scene.shell, scale),
    props: scene.props && movedProps(scene.props, scene.propLayout ?? [], scene.structure, scale),
    lights: scene.lights.map((light) => ({
      ...light,
      position: scaledPoint(light.position, scale),
      intensity: light.intensity * scale ** 2,
    })),
    scale,
  };
}
