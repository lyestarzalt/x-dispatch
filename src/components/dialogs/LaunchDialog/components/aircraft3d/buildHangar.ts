import {
  CircleGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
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
import { buildApronLamps } from './apronLamps';
import { buildBirds } from './birds';
import { buildAircraft } from './buildAircraft';
import { type PairedLamp, pairLamps } from './hangarLamps';
import { type FallingUniforms, type OutsideAir, buildOutdoors } from './outdoors';
import { onDisc } from './sampling';
import type { SkyLook } from './skyLook';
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
/**
 * The hall is drawn as a camera set for the hall sees it, and the outdoors as one set for the
 * outdoors does. So the daylight that comes in through the door counts for this much more in
 * the hall than the same sky is drawn at outside; without it the lamps would drown it.
 */
export const DAYLIGHT_INDOORS = 13;
/**
 * The same for the sun's own beam. Less than the sky's, so that its patch on the floor is bright
 * without burning out to white.
 */
const SUNLIGHT_INDOORS = 2.5;
/** How much of the light that falls on it the apron sends back up at the door (see `outdoors`). */
const APRON_BOUNCE = 0.27;
/**
 * The sun's shadow: the side of its map in pixels over the whole hall, and the offsets that
 * keep a surface from shadowing itself.
 */
const SUN_SHADOW = { mapPx: 2048, bias: -0.0005, normalBias: 0.06 };
/**
 * The hall's lamps must not see the hall as something that casts a shadow, or the roof would
 * shade the floor from them; the sun must. So the hall casts through copies of its parts that
 * live on this layer alone: the main camera never draws them, and only the sun's shadow looks
 * at this layer.
 */
const SUN_SHADE_LAYER = 2;

/** The colour behind everything, seen only until the hall is built. */
export const HANGAR_SKY = new Color('#cfd8e2');

export interface BuiltHangar {
  /** Centred on the hall, floor at y = 0, the door towards negative z. */
  object: Group;
  /** The hall's inner size: across the door, front to back, floor to ridge. */
  size: { width: Meters; depth: Meters; height: Meters };
  /** 0 is shut, 1 fully open. Moves the leaves and lets the daylight and the sun in. */
  setDoor: (open: number) => void;
  /** The hour outside (see `SkyLook`) and whether the apron is wet. */
  setSky: (sky: SkyLook, wet: boolean) => void;
  /** The wind, the rain and the snow outside. */
  setAir: (air: OutsideAir) => void;
  /** The rain and snow outside, for the apron's scenery to draw over itself. */
  falling: FallingUniforms;
  /** Moves what moves outside (cloud, rain, birds) on to this many seconds. */
  setTime: (seconds: number) => void;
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
  /**
   * Lets the sun shine in through the open door, with its shadows. Kept off while the floor
   * shadow is gathered, whose lights leave no room for another shadow map (see `FloorShadow`);
   * the sun never shines without its shadow, or it would light the hall through the roof.
   */
  letSunIn: (allowed: boolean) => void;
  /** The aircraft changed: the lamps' and the sun's shadow maps are drawn again with the next frame. */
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

/**
 * Gives every part of a model a copy that casts the sun's shadow and is never drawn (see
 * `SUN_SHADE_LAYER`). The copies share the parts' triangles and move with them.
 */
function shadeFromSun(model: Object3D, shade: MeshBasicMaterial): void {
  const parts: Mesh[] = [];
  model.traverse((part) => {
    if (part instanceof Mesh) parts.push(part);
  });
  for (const part of parts) {
    const copy = new Mesh(part.geometry, shade);
    copy.layers.set(SUN_SHADE_LAYER);
    copy.castShadow = true;
    part.add(copy);
  }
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
  // The sun is the exception, through copies only its shadow sees.
  structure.object.traverse((part) => (part.castShadow = false));
  const shade = new MeshBasicMaterial({ side: DoubleSide });
  disposables.push(shade);
  shadeFromSun(structure.object, shade);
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
      shadeFromSun(built.object, shade);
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

  // Daylight: the sky and the sunlit apron as one soft light the size of the opening, shining
  // into the hall.
  const daylight = new RectAreaLight(new Color(0, 0, 0), 0, opening.width, opening.height);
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
  const size = { width: maxX - minX, depth: maxZ - minZ, height: maxY };
  const outdoors = buildOutdoors(-size.depth / 2, size);
  object.add(outdoors.object);
  disposables.push(outdoors);
  const birds = buildBirds(-size.depth / 2);
  object.add(birds.object);
  disposables.push(birds);
  const taxiLamps = buildApronLamps(-size.depth / 2);
  object.add(taxiLamps.object);
  disposables.push(taxiLamps);
  // Birds stay down in rain and snow.
  let fairWeather = true;
  let lastSky: SkyLook | null = null;
  const setAir = (air: OutsideAir) => {
    outdoors.setAir(air);
    fairWeather = air.rain === 0 && air.snow === 0;
    if (lastSky) birds.setSky(lastSky, fairWeather);
  };
  const setTime = (seconds: number) => {
    outdoors.setTime(seconds);
    birds.setTime(seconds);
  };

  // The sun: one beam across the whole hall, shut out by the hall itself except at the door.
  // Its shadow map is drawn only when the sun, the door or the aircraft changes.
  const around = Math.hypot(size.width, size.depth, size.height) / 2;
  const sun = new DirectionalLight(0xffffff, 0);
  sun.target.position.set(0, size.height / 2, 0);
  sun.shadow.mapSize.set(SUN_SHADOW.mapPx, SUN_SHADOW.mapPx);
  sun.shadow.bias = SUN_SHADOW.bias;
  sun.shadow.normalBias = SUN_SHADOW.normalBias;
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  sun.shadow.camera.layers.enable(SUN_SHADE_LAYER);
  Object.assign(sun.shadow.camera, {
    left: -around,
    right: around,
    top: around,
    bottom: -around,
    near: 1,
    far: around * 2 + 2,
  });
  sun.shadow.camera.updateProjectionMatrix();
  object.add(sun, sun.target);
  disposables.push(sun);

  let doorOpen = 0;
  let sunAllowed = false;
  const setDoor = (open: number) => {
    doorOpen = open;
    for (const leaf of leaves) leaf.mesh.position.x = leaf.travel * (1 - open);
    daylight.intensity = DAYLIGHT_INDOORS * open;
    // With the door shut no sunlight gets in: the beam is put out, and its shadow left alone.
    // Dimmed, not taken out of the scene, so that no material's shader is built again.
    const shining = sunAllowed && open > 0 && sun.position.y > sun.target.position.y;
    sun.intensity = shining ? SUNLIGHT_INDOORS : 0;
    if (shining) sun.shadow.needsUpdate = true;
  };
  const letSunIn = (allowed: boolean) => {
    sunAllowed = allowed;
    sun.castShadow = allowed;
    if (!allowed) {
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    setDoor(doorOpen);
  };
  const setSky = (sky: SkyLook, wet: boolean) => {
    outdoors.setSky(sky, wet);
    lastSky = sky;
    birds.setSky(sky, fairWeather);
    taxiLamps.setSky(sky);
    // What the door looks out at: sky above the horizon, lit apron below it.
    const height = Math.max(0, sky.sunDirection[1]);
    daylight.color
      .copy(sky.sun)
      .multiplyScalar(height)
      .add(sky.ambient)
      .multiplyScalar(APRON_BOUNCE / Math.PI)
      .add(sky.lowSky)
      .multiplyScalar(0.5);
    sun.color.copy(sky.sun);
    sun.position
      .set(...sky.sunDirection)
      .multiplyScalar(around + 1)
      .add(sun.target.position);
    setDoor(doorOpen);
  };
  setDoor(0);

  const refreshSpotShadows = () => {
    for (const { spot } of pairs) spot.shadow.needsUpdate = true;
  };
  const refreshLampShadows = () => {
    refreshSpotShadows();
    if (sun.intensity > 0) sun.shadow.needsUpdate = true;
  };
  const setLampShadows = (on: boolean) => {
    for (const { spot } of pairs) {
      spot.castShadow = on;
      if (on) continue;
      spot.shadow.map?.dispose();
      spot.shadow.map = null;
    }
    refreshSpotShadows();
  };

  // Dimmed to nothing, not taken out of the scene: a change in the number of lights would have
  // every material's shader built again.
  const setLamps = (on: boolean) => {
    for (const { spot, pair } of pairs) spot.intensity = on ? pair.intensity * EXPOSURE : 0;
    for (const { glow, lit } of glows) glow.color.set(on ? lit : UNLIT_FACE);
  };

  const sampleLamps = (sample: number | null) => {
    refreshSpotShadows();
    for (const { spot, pair } of pairs) {
      const source = sample === null ? undefined : pair.lamps[sample % pair.lamps.length];
      if (sample === null || !source) aim(spot, pair);
      else aim(spot, source, ...onDisc(Math.floor(sample / pair.lamps.length), LAMP_FACE.radius));
    }
  };

  return {
    object,
    size,
    setDoor,
    setSky,
    sampleLamps,
    setLampShadows,
    letSunIn,
    setAir,
    setTime,
    falling: outdoors.falling,
    refreshLampShadows,
    setLamps,
    lampFaces,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
