import {
  CircleGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  RectAreaLight,
  SpotLight,
} from 'three';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import type { AircraftModel, HangarLight, HangarScene } from '@/types/aircraftModel';
import type { Meters } from '@/types/units';
import { buildAircraft } from './buildAircraft';
import { type PairedLamp, pairLamps } from './hangarLamps';
import { buildOutdoors } from './outdoors';
import { onDisc } from './sampling';
import { DAY_SKY, type SkyLook } from './skyLook';
import { leafTravel, splitDoor } from './splitDoor';

// The lookup tables three.js needs to shade rectangular lights.
RectAreaLightUniformsLib.init();

/**
 * Scene brightness per candela. X-Plane gives its lamps in candela and three.js lights them in
 * the same unit; this is the camera's exposure, set so the lit floor is a mid grey.
 */
export const EXPOSURE = 0.11;
/** A spotlight wider than this is not a spotlight any more (three.js stops at a right angle). */
export const WIDEST_BEAM = Math.PI * 0.42;
export const BEAM_EDGE_SOFTNESS = 0.7;
/** The lit face of a lamp: its size, and how bright it reads in reflections and to the eye. */
const LAMP_FACE = { radius: 0.4, radiance: 40 };
/** The same face switched off: dull glass. */
const UNLIT_FACE = 0x0b0b0c;
/**
 * A lamp's shadow on the aircraft, in high detail: the map's side in pixels, how far it looks,
 * and the offsets that keep a surface from shadowing itself.
 */
const LAMP_SHADOW = { mapPx: 2048, near: 2, far: 60, bias: -0.0004, normalBias: 0.03 };
/** What a midday sky sends into the hall through the open door. */
const DAYLIGHT_RADIANCE = 9;

export const HANGAR_SKY = DAY_SKY.horizon;

export interface BuiltHangar {
  /** Centred on the hall, floor at y = 0, the door towards negative z. */
  object: Group;
  /** The hall's inner size: across the door, front to back, floor to ridge. */
  size: { width: Meters; depth: Meters; height: Meters };
  /** 0 is shut, 1 fully open. Moves the leaves and lets the daylight in. */
  setDoor: (open: number) => void;
  /** The hour outside (see `SkyLook`) and whether the apron is wet. */
  setSky: (sky: SkyLook, wet: boolean) => void;
  /**
   * Lamps are lit in pairs to keep a moving frame cheap (see `pairLamps`). For a still picture
   * built from many frames, each numbered frame instead lights from one real lamp of every pair,
   * at a point on its face, so the frames together give every lamp its own highlight.
   * `null` goes back to the pairs.
   */
  sampleLamps: (sample: number | null) => void;
  /**
   * Whether the lamps throw the aircraft's shadow onto itself (a wing on the fuselage). Each
   * lamp then keeps a shadow map, drawn again only when `refreshLampShadows` asks or the lamps
   * are sampled, and looked up on every pixel: the costliest light there is, so off by default.
   */
  setLampShadows: (on: boolean) => void;
  /** The aircraft changed: the lamps' shadow maps are drawn again with the next frame. */
  refreshLampShadows: () => void;
  /** Switches the hall's lamps on or off: the light they give and their lit faces. */
  setLamps: (on: boolean) => void;
  /** The lamps' lit faces, to hide them from a light meter that they would swamp. */
  lampFaces: Object3D;
  dispose: () => void;
}

function aim(spot: SpotLight, light: HangarLight, across = 0, along = 0): void {
  const [x, y, z] = light.position;
  spot.position.set(x + across, y, z + along);
  spot.target.position.set(
    x + across + light.direction[0],
    y + light.direction[1],
    z + along + light.direction[2]
  );
}

function lamp(light: HangarLight): SpotLight {
  const spot = new SpotLight(
    new Color(...light.color),
    light.intensity * EXPOSURE,
    0,
    Math.min(Math.acos(Math.min(1, Math.max(0, light.coneCos))), WIDEST_BEAM),
    BEAM_EDGE_SOFTNESS
  );
  aim(spot, light);
  return spot;
}

/** A lamp this close to a wall is a floodlight on the outside of it. */
const WALL_CLEARANCE: Meters = 1;
const ACROSS = 0;
const ALONG = 2;

/**
 * Only the lamps inside the hall: the assembly also has floodlights on the outer walls. Height
 * is not looked at, since the ridge lamps hang right under the roof.
 */
function indoors(light: HangarLight, hall: AircraftModel): boolean {
  return [ACROSS, ALONG].every((axis) => {
    const value = light.position[axis] ?? 0;
    const min = (hall.boundsMin[axis] ?? 0) + WALL_CLEARANCE;
    const max = (hall.boundsMax[axis] ?? 0) - WALL_CLEARANCE;
    return value > min && value < max;
  });
}

/**
 * The lamps that shine down light the aircraft. The few aimed up at the roof are left out: every
 * lamp is paid for on every pixel, and the roof gets the floor's light back through the
 * reflection map.
 */
function shinesDown(light: HangarLight): boolean {
  return light.direction[1] < 0;
}

/**
 * X-Plane's hangar as a three.js scene: the hall, its lamps at the brightness X-Plane gives
 * them, and the door. X-Plane models the door open, so the leaves that close it are the same
 * stacks drawn again and slid out towards the middle.
 */
export async function buildHangar(scene: HangarScene, anisotropy: number): Promise<BuiltHangar> {
  const hall = scene.structure;
  const [minX, , minZ] = hall.boundsMin;
  const [maxX, maxY, maxZ] = hall.boundsMax;
  const local = new Group();
  const disposables: { dispose: () => void }[] = [];

  const structure = await buildAircraft(hall, anisotropy, {
    lacquer: false,
    roomReflections: false,
  });
  // The hall throws no shadow: the floor's shadow is the aircraft's alone (see `FloorShadow`).
  structure.object.traverse((part) => (part.castShadow = false));
  local.add(structure.object);
  disposables.push(structure);

  // The lamps light the scene in pairs (see `pairLamps`); every lamp shows its own lit face.
  const lamps = scene.lights.filter((l) => indoors(l, hall) && shinesDown(l));
  const pairs: { spot: SpotLight; pair: PairedLamp }[] = pairLamps(lamps).map((pair) => ({
    spot: lamp(pair),
    pair,
  }));
  for (const { spot } of pairs) {
    spot.shadow.mapSize.set(LAMP_SHADOW.mapPx, LAMP_SHADOW.mapPx);
    spot.shadow.camera.near = LAMP_SHADOW.near;
    spot.shadow.camera.far = LAMP_SHADOW.far;
    spot.shadow.bias = LAMP_SHADOW.bias;
    spot.shadow.normalBias = LAMP_SHADOW.normalBias;
    spot.shadow.autoUpdate = false;
    local.add(spot, spot.target);
    disposables.push(spot);
  }
  const lampFaces = new Group();
  local.add(lampFaces);
  const glows: { glow: MeshBasicMaterial; lit: Color }[] = [];
  const face = new CircleGeometry(LAMP_FACE.radius, 24);
  disposables.push(face);
  for (const light of lamps) {
    const glow = new MeshBasicMaterial({
      color: new Color(...light.color).multiplyScalar(LAMP_FACE.radiance),
      fog: false,
    });
    const disc = new Mesh(face, glow);
    disc.position.set(...light.position);
    disc.rotation.x = Math.PI / 2;
    lampFaces.add(disc);
    disposables.push(glow);
    glows.push({ glow, lit: glow.color.clone() });
  }

  // The door: each stack stays where X-Plane put it, and its copies slide out to shut the hall.
  const leaves: { mesh: Object3D; travel: Meters }[] = [];
  let opening = { width: maxX - minX, height: maxY, z: maxZ };
  if (scene.door) {
    const stacks = splitDoor(scene.door);
    opening = {
      width: Math.abs(stacks[0].maxX) + Math.abs(stacks[1].minX),
      height: scene.door.boundsMax[1],
      z: scene.door.boundsMax[2],
    };
    for (const stack of stacks) {
      const built = await buildAircraft({ ...scene.door, parts: stack.parts }, anisotropy, {
        lacquer: false,
        roomReflections: false,
      });
      built.object.traverse((part) => (part.castShadow = false));
      local.add(built.object);
      disposables.push(built);
      const towardsMiddle = stack.maxX <= 0 ? 1 : -1;
      for (const travel of leafTravel(stack)) {
        const leaf = built.object.clone();
        local.add(leaf);
        leaves.push({ mesh: leaf, travel: travel * towardsMiddle });
      }
    }
  }

  // Daylight: the sky as one soft light the size of the opening, shining into the hall.
  const daylight = new RectAreaLight(DAY_SKY.daylight.clone(), 0, opening.width, opening.height);
  daylight.position.set(0, opening.height / 2, opening.z);
  local.add(daylight);
  disposables.push(daylight);

  // X-Plane has the door at the origin and the hall behind it; the preview wants the hall
  // centred on the aircraft with the door ahead of the nose (negative z).
  const object = new Group();
  local.rotation.y = Math.PI;
  local.position.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  object.add(local);

  // Outside, seen through the door: the door ends up at the front of the centred hall.
  const outdoors = buildOutdoors(-(maxZ - minZ) / 2);
  object.add(outdoors.object);
  disposables.push(outdoors);

  let doorOpen = 0;
  let skyLight = DAY_SKY.light;
  const setDoor = (open: number) => {
    doorOpen = open;
    for (const leaf of leaves) leaf.mesh.position.x = leaf.travel * (1 - open);
    daylight.intensity = DAYLIGHT_RADIANCE * skyLight * open;
  };
  setDoor(0);
  const setSky = (sky: SkyLook, wet: boolean) => {
    outdoors.setSky(sky, wet);
    daylight.color.copy(sky.daylight);
    skyLight = sky.light;
    setDoor(doorOpen);
  };

  const refreshLampShadows = () => {
    for (const { spot } of pairs) spot.shadow.needsUpdate = true;
  };
  const setLampShadows = (on: boolean) => {
    for (const { spot } of pairs) {
      spot.castShadow = on;
      if (on) continue;
      spot.shadow.map?.dispose();
      spot.shadow.map = null;
    }
    refreshLampShadows();
  };

  // Dimmed to nothing, not taken out of the scene: a change in the number of lights would have
  // every material's shader built again.
  const setLamps = (on: boolean) => {
    for (const { spot, pair } of pairs) spot.intensity = on ? pair.intensity * EXPOSURE : 0;
    for (const { glow, lit } of glows) glow.color.set(on ? lit : UNLIT_FACE);
  };

  const sampleLamps = (sample: number | null) => {
    refreshLampShadows();
    for (const { spot, pair } of pairs) {
      const source = sample === null ? undefined : pair.lamps[sample % pair.lamps.length];
      if (sample === null || !source) aim(spot, pair);
      else aim(spot, source, ...onDisc(Math.floor(sample / pair.lamps.length), LAMP_FACE.radius));
    }
  };

  return {
    object,
    size: { width: maxX - minX, depth: maxZ - minZ, height: maxY },
    setDoor,
    setSky,
    sampleLamps,
    setLampShadows,
    refreshLampShadows,
    setLamps,
    lampFaces,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
