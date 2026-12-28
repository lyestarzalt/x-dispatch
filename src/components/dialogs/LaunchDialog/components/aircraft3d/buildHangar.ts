import {
  CircleGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PlaneGeometry,
  SpotLight,
  Vector3,
} from 'three';
import type { AircraftModel, HangarLight, HangarScene } from '@/types/aircraftModel';
import type { Meters, Radians } from '@/types/units';
import { buildApronLamps } from './apronLamps';
import { type BuiltApron, buildApron } from './apronScenery';
import { buildBirds } from './birds';
import { buildAircraft } from './buildAircraft';
import type { LightBox } from './hallLight';
import { type PairedLamp, pairLamps } from './hangarLamps';
import {
  type Doorway,
  type FallingUniforms,
  type FloodUniforms,
  type Floodlight,
  MOST_FLOODS,
  type OutsideAir,
  buildOutdoors,
} from './outdoors';
import {
  BEAM_EDGE_SOFTNESS,
  LIGHT_TIGHT,
  LIT_FACE,
  candelaInScene,
  nitsInScene,
  spotCone,
} from './photometry';
import { onDisc } from './sampling';
import type { SkyLook } from './skyLook';
import { leafTravel, splitDoor } from './splitDoor';

// The lookup tables three.js needs to shade rectangular lights.

/**
 * The lit face of a lamp: about the size of the fitting in X-Plane's model of the hangar. In a
 * hall drawn larger (see `HangarScene.scale`) it grows with the lamp's light, so it looks as
 * bright.
 */
const LAMP_FACE = { radius: 0.4 };
/** The same face switched off: dull glass. */
const UNLIT_FACE = 0x0b0b0c;
/**
 * A lamp's shadow on the aircraft, in high detail: the map's side in pixels, how far it looks,
 * and the offsets that keep a surface from shadowing itself.
 */
const LAMP_SHADOW = { mapPx: 2048, near: 2, far: 60, bias: -0.0004, normalBias: 0.03 };
/**
 * The sun's shadow: the side of its map in pixels over the whole hall, and the offsets that
 * keep a surface from shadowing itself.
 */
/** How far outside the hall the box that keeps daylight out of its gaps stands. */
const BLACKOUT_CLEAR: Meters = 0.5;
/** And how far outside the door's outer face its door side stands. */
const BLACKOUT_ON_DOOR: Meters = 0.02;
/** And how far under the floor its bottom lies. */
const BLACKOUT_UNDER_FLOOR: Meters = 0.01;
/**
 * X-Plane's buildings reach a couple of metres below the ground, to stand on sloping terrain.
 * The ground here is drawn with the sky, behind everything, so nothing is drawn below this
 * height: just under the dark box's bottom.
 */
export const LOWEST_DRAWN: Meters = -(BLACKOUT_UNDER_FLOOR + 0.01);
const SUN_SHADOW = { mapPx: 2048, bias: -0.0005, normalBias: 0.06 };
/** Over the hall and the ramp, which is twice the ground or more, the map is kept finer. */
const RAMP_SUN_SHADOW_PX = 4096;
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
  /** What stands on the hall's floor besides the aircraft, for a person on foot to walk round. */
  standing: Object3D[];
  /** The door's opening across the hall, in the built hangar's own space. */
  doorway: Doorway;
  /** X-Plane's moon and apron concrete, once the apron's scenery has brought them. */
  setOutdoorTextures: (
    apron: Pick<BuiltApron, 'moon' | 'pavement' | 'taxiLine' | 'floods'> | null
  ) => void;
  /** Shows the outer walls and roof, for a camera standing out on the apron. */
  setShell: (shown: boolean) => void;
  /** 0 is shut, 1 fully open. Moves the leaves and lets the daylight and the sun in. */
  setDoor: (open: number) => void;
  /** The hour outside (see `SkyLook`) and whether the apron is wet. */
  setSky: (sky: SkyLook, wet: boolean) => void;
  /**
   * Where the sun's shadow is kept: over the hall, or over the hall and the ramp in front of
   * its door when the aircraft stands out there (see `LightBox`).
   */
  setStand: (box: LightBox) => void;
  /** The wind, the rain and the snow outside. */
  setAir: (air: OutsideAir) => void;
  /** The rain and snow outside, for the apron's scenery to draw over itself. */
  falling: FallingUniforms;
  floods: FloodUniforms;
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
   * Whether the lamps throw the aircraft's shadow, onto itself (a wing on the fuselage) and onto
   * the floor. Each lamp then keeps a shadow map, drawn again only when `refreshLampShadows` asks
   * or the lamps are sampled, and looked up on every pixel. On whenever the lamps are lit, at
   * either level of detail: without it nothing in the hall shows where the aircraft stands.
   */
  setLampShadows: (on: boolean) => void;
  /** The aircraft changed: the lamps' and the sun's shadow maps are drawn again with the next frame. */
  refreshLampShadows: () => void;
  /**
   * The aircraft's landing and taxi lights, which also light the apron through the open door
   * (see `ApronBeam`); none puts them out there.
   */
  setAircraftBeams: (beams: SpotLight[]) => void;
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

/** A hall lamp at the candela X-Plane gives it, on the preview's one scale (see `photometry`). */
function lamp(light: HangarLight, faceRadius: Meters): SpotLight {
  const { angle } = spotCone(light.coneCos);
  const spot = new SpotLight(
    new Color(...light.color),
    candelaInScene(light.intensity),
    0,
    angle,
    BEAM_EDGE_SOFTNESS
  );
  aim(spot, light);
  spot.userData[LIT_FACE] = faceRadius;
  return spot;
}

/**
 * The lamp's face as it looks: its candela spread over the face, so that a lamp seen in the paint
 * or straight on is as bright as the light it gives says.
 */
function faceLuminance(light: HangarLight, faceRadius: Meters): Color {
  const area = Math.PI * faceRadius ** 2;
  return new Color(...light.color).multiplyScalar(nitsInScene(light.intensity / area));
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
 * The floodlights on the hangar's front wall, where the outdoors is drawn: X-Plane's own lamps
 * outside the hall that shine down, the ones nearest the door first.
 */
function floodlights(scene: HangarScene, hall: AircraftModel, local: Object3D): Floodlight[] {
  local.updateMatrixWorld(true);
  const at = new Vector3();
  const aim = new Vector3();
  return scene.lights
    .filter((light) => !indoors(light, hall) && light.direction[1] < 0)
    .map((light) => {
      at.set(...light.position).applyMatrix4(local.matrixWorld);
      aim.set(...light.direction).transformDirection(local.matrixWorld);
      return {
        position: [at.x, at.y, at.z] as [number, number, number],
        direction: [aim.x, aim.y, aim.z] as [number, number, number],
        color: light.color,
        intensity: light.intensity,
        beamCos: light.coneCos,
      };
    })
    .sort((a, b) => a.position[2] - b.position[2])
    .slice(0, MOST_FLOODS);
}

/**
 * X-Plane's hangar as a three.js scene: the hall, its lamps at the brightness X-Plane gives
 * them, and the door. X-Plane models the door open, so the leaves that close it are the same
 * stacks drawn again and slid out towards the middle.
 */
export async function buildHangar(scene: HangarScene, anisotropy: number): Promise<BuiltHangar> {
  const hall = scene.structure;
  // A hall drawn larger has its lamps higher up: their faces and shadows reach as much further.
  const scale = scene.scale ?? 1;
  const faceRadius = LAMP_FACE.radius * scale;
  const [minX, , minZ] = hall.boundsMin;
  const [maxX, maxY, maxZ] = hall.boundsMax;
  const local = new Group();
  const disposables: { dispose: () => void }[] = [];

  const structure = await buildAircraft(hall, anisotropy, {
    lacquer: false,
    roomReflections: false,
  });
  // The hall throws no shadow under its own lamps: only the aircraft does.
  // The sun is the exception, through copies only its shadow sees.
  structure.object.traverse((part) => (part.castShadow = false));
  const shade = new MeshBasicMaterial({ side: DoubleSide });
  disposables.push(shade);
  shadeFromSun(structure.object, shade);
  local.add(structure.object);
  disposables.push(structure);
  // The hall itself, for the developer panel's plan of the scene.
  local.userData.placed = [{ object: 'hall', min: [minX, minZ], max: [maxX, maxZ] }];
  const standing: Object3D[] = [];
  // What stands along the walls is lit and throws its shadow as the aircraft does.
  if (scene.props) {
    const props = await buildAircraft(scene.props, anisotropy, {
      lacquer: false,
      roomReflections: false,
    });
    props.object.userData.placed = scene.props.placed;
    local.add(props.object);
    disposables.push(props);
    standing.push(props.object);
  }

  // The lamps light the scene in pairs (see `pairLamps`); every lamp shows its own lit face.
  const lamps = scene.lights.filter((l) => indoors(l, hall) && shinesDown(l));
  const pairs: { spot: SpotLight; pair: PairedLamp }[] = pairLamps(lamps).map((pair) => ({
    spot: lamp(pair, faceRadius),
    pair,
  }));
  for (const { spot } of pairs) {
    spot.shadow.mapSize.set(LAMP_SHADOW.mapPx, LAMP_SHADOW.mapPx);
    spot.shadow.camera.near = LAMP_SHADOW.near * scale;
    spot.shadow.camera.far = LAMP_SHADOW.far * scale;
    spot.shadow.bias = LAMP_SHADOW.bias;
    spot.shadow.normalBias = LAMP_SHADOW.normalBias;
    spot.shadow.autoUpdate = false;
    local.add(spot, spot.target);
    disposables.push(spot);
  }
  const lampFaces = new Group();
  local.add(lampFaces);
  const glows: { glow: MeshBasicMaterial; lit: Color }[] = [];
  const face = new CircleGeometry(faceRadius, 24);
  disposables.push(face);
  for (const light of lamps) {
    const glow = new MeshBasicMaterial({ color: faceLuminance(light, faceRadius), fog: false });
    const disc = new Mesh(face, glow);
    disc.position.set(...light.position);
    disc.rotation.x = Math.PI / 2;
    lampFaces.add(disc);
    disposables.push(glow);
    glows.push({ glow, lit: glow.color.clone() });
  }

  // The door: each stack stays where X-Plane put it, and its copies slide out to shut the hall.
  const leaves: { mesh: Object3D; travel: Meters }[] = [];
  let opening = { left: minX, right: maxX, width: maxX - minX, height: maxY, z: maxZ };
  if (scene.door) {
    const stacks = splitDoor(scene.door);
    opening = {
      left: stacks[0].maxX,
      right: stacks[1].minX,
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

  // The hall is light-tight. X-Plane's walls stop short of the floor and its door leaves do not
  // quite meet, and at the hall's exposure the daylight in such a gap is a white streak, which
  // the floor then mirrors as a band along the wall's foot. A dark box stands round the hall,
  // seen from inside only. Its door side has the opening cut out of it, and the piece that fills
  // the opening is there while the door is shut.
  const seal = new MeshBasicMaterial({ color: 0x000000, fog: false });
  disposables.push(seal);
  const door = scene.door;
  const from = {
    x: Math.min(minX, door?.boundsMin[0] ?? minX) - BLACKOUT_CLEAR,
    z: minZ - BLACKOUT_CLEAR,
  };
  const to = {
    x: Math.max(maxX, door?.boundsMax[0] ?? maxX) + BLACKOUT_CLEAR,
    y: maxY + BLACKOUT_CLEAR,
    // Tight on the door's outer face: stood off from it, the wall beside the opening would show
    // as a dark edge to anyone looking out through the door at a slant.
    z: Math.max(maxZ, door?.boundsMax[2] ?? maxZ) + BLACKOUT_ON_DOOR,
  };
  const across = to.x - from.x;
  const along = to.z - from.z;
  const middle = { x: (from.x + to.x) / 2, y: to.y / 2, z: (from.z + to.z) / 2 };
  /** One side of the box, turned to face into the hall. */
  const side = (
    width: Meters,
    height: Meters,
    at: [Meters, Meters, Meters],
    turn: { x?: Radians; y?: Radians }
  ) => {
    const sheet = new Mesh(new PlaneGeometry(width, height), seal);
    sheet.position.set(...at);
    sheet.rotation.set(turn.x ?? 0, turn.y ?? 0, 0);
    sheet.userData[LIGHT_TIGHT] = true;
    // Sun-tight too: the sun behind the hall would otherwise shine in under the walls.
    shadeFromSun(sheet, shade);
    local.add(sheet);
    disposables.push(sheet.geometry);
    return sheet;
  };
  side(across, to.y, [middle.x, middle.y, from.z], {});
  side(along, to.y, [to.x, middle.y, middle.z], { y: -Math.PI / 2 });
  side(along, to.y, [from.x, middle.y, middle.z], { y: Math.PI / 2 });
  side(across, along, [middle.x, to.y, middle.z], { x: Math.PI / 2 });
  // And a bottom, just under the floor, out to the box's sides: the floor ends at the walls, and
  // the sunlit ground would show in the strip between it and the box. It stops at the floor's
  // door edge, where the apron begins.
  side(across, maxZ - from.z, [middle.x, -BLACKOUT_UNDER_FLOOR, (from.z + maxZ) / 2], {
    x: -Math.PI / 2,
  });
  // The door is at the hall's +z end: the wall beside the opening, the wall over it, and the
  // opening itself.
  const outwards = { y: Math.PI };
  const besideLeft = opening.left - from.x;
  const besideRight = to.x - opening.right;
  const over = to.y - opening.height;
  side(besideLeft, to.y, [from.x + besideLeft / 2, middle.y, to.z], outwards);
  side(besideRight, to.y, [to.x - besideRight / 2, middle.y, to.z], outwards);
  side(
    opening.width,
    over,
    [(opening.left + opening.right) / 2, opening.height + over / 2, to.z],
    outwards
  );
  const doorSeal = side(
    opening.width,
    opening.height,
    [(opening.left + opening.right) / 2, opening.height / 2, to.z],
    outwards
  );

  // X-Plane has the door at the origin and the hall behind it; the preview wants the hall
  // centred on the aircraft with the door ahead of the nose (negative z).
  const object = new Group();
  local.rotation.y = Math.PI;
  local.position.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  object.add(local);

  // Outside, seen through the door: the door ends up at the front of the centred hall, lit after
  // dark by the floodlights X-Plane puts on the hangar's front wall.
  const size = { width: maxX - minX, depth: maxZ - minZ, height: maxY };
  const outdoors = buildOutdoors(-size.depth / 2, size, floodlights(scene, hall, local));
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
  let around = Math.hypot(size.width, size.depth, size.height) / 2;
  const sun = new DirectionalLight(0xffffff, 0);
  sun.target.position.set(0, size.height / 2, 0);
  sun.shadow.mapSize.set(SUN_SHADOW.mapPx, SUN_SHADOW.mapPx);
  sun.shadow.bias = SUN_SHADOW.bias;
  sun.shadow.normalBias = SUN_SHADOW.normalBias;
  // The sun never shines without its shadow, or it would light the hall through the roof.
  sun.castShadow = true;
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

  // The doorway as the outdoors has it: the hall is turned half round, so its sides swap.
  const acrossMiddle = minX + maxX;
  const doorway = {
    left: acrossMiddle / 2 - opening.right,
    right: acrossMiddle / 2 - opening.left,
    height: opening.height,
  };
  const beamAt = new Vector3();
  const beamTo = new Vector3();
  const setAircraftBeams = (beams: SpotLight[]) =>
    outdoors.setBeams(
      beams.map((spot) => {
        spot.getWorldPosition(beamAt);
        spot.target.getWorldPosition(beamTo).sub(beamAt).normalize();
        const light = spot.color.clone().multiplyScalar(spot.intensity);
        return {
          position: [beamAt.x, beamAt.y, beamAt.z],
          direction: [beamTo.x, beamTo.y, beamTo.z],
          light: [light.r, light.g, light.b],
          coneCos: Math.cos(spot.angle),
          penumbraCos: Math.cos(spot.angle * (1 - spot.penumbra)),
        };
      })
    );

  let doorOpen = 0;
  const setDoor = (open: number) => {
    doorOpen = open;
    outdoors.setDoorway(doorway, open);
    for (const leaf of leaves) leaf.mesh.position.x = leaf.travel * (1 - open);
    doorSeal.visible = open === 0;
    // With the door shut no sunlight gets in: the beam is put out, and its shadow left alone.
    // Dimmed, not taken out of the scene, so that no material's shader is built again.
    const shining = open > 0 && sun.position.y > sun.target.position.y;
    sun.intensity = shining ? 1 : 0;
    if (shining) sun.shadow.needsUpdate = true;
  };
  const placeSun = () => {
    if (lastSky) {
      sun.position
        .set(...lastSky.sunDirection)
        .multiplyScalar(around + 1)
        .add(sun.target.position);
    }
  };
  const setStand = (box: LightBox) => {
    around = Math.hypot(box.width, box.depth, box.height) / 2;
    sun.target.position.set(0, size.height / 2, box.middleZ ?? 0);
    Object.assign(sun.shadow.camera, {
      left: -around,
      right: around,
      top: around,
      bottom: -around,
      far: around * 2 + 2,
    });
    sun.shadow.camera.updateProjectionMatrix();
    const mapPx = box.middleZ ? RAMP_SUN_SHADOW_PX : SUN_SHADOW.mapPx;
    if (sun.shadow.mapSize.x !== mapPx) {
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      sun.shadow.mapSize.set(mapPx, mapPx);
    }
    placeSun();
    setDoor(doorOpen);
  };
  const setSky = (sky: SkyLook, wet: boolean) => {
    outdoors.setSky(sky, wet);
    shell?.setSky(sky, wet);
    lastSky = sky;
    birds.setSky(sky, fairWeather);
    taxiLamps.setSky(sky);
    sun.color.copy(sky.sun);
    placeSun();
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
    for (const { spot, pair } of pairs) spot.intensity = on ? candelaInScene(pair.intensity) : 0;
    for (const { glow, lit } of glows) glow.color.set(on ? lit : UNLIT_FACE);
  };

  const sampleLamps = (sample: number | null) => {
    refreshSpotShadows();
    for (const { spot, pair } of pairs) {
      const source = sample === null ? undefined : pair.lamps[sample % pair.lamps.length];
      if (sample === null || !source) aim(spot, pair);
      else aim(spot, source, ...onDisc(Math.floor(sample / pair.lamps.length), faceRadius));
    }
  };

  // The outer walls and roof, lit by the sun and sky as the rest of the apron is, and shown only
  // to a camera standing outside (see `HangarScene.shell`).
  let shell: BuiltApron | null = null;
  if (scene.shell) {
    shell = await buildApron(
      scene.shell,
      anisotropy,
      -size.depth / 2,
      size,
      outdoors.falling,
      outdoors.floods,
      true
    );
    // In the hall's own space, not out from the door as the apron's scenery is.
    shell.object.position.set(0, 0, 0);
    shell.object.visible = false;
    local.add(shell.object);
    disposables.push(shell);
  }

  return {
    object,
    size,
    standing,
    doorway,
    setOutdoorTextures: (apron) => {
      outdoors.setFloods(apron?.floods ?? []);
      outdoors.setTextures(apron?.moon ?? null, apron?.pavement ?? null, apron?.taxiLine ?? null);
    },
    setShell: (shown) => {
      if (!shell) return;
      shell.object.visible = shown;
      // The dark box is for an eye inside. From outside its lid shows over the eaves and its
      // door side as a black wall, where the hall's real outside now stands. Only what is drawn
      // goes: the copies that keep the sun out are on a layer of their own.
      seal.visible = !shown;
    },
    setDoor,
    setSky,
    setStand,
    sampleLamps,
    setLampShadows,
    setAir,
    setTime,
    falling: outdoors.falling,
    floods: outdoors.floods,
    refreshLampShadows,
    setAircraftBeams,
    setLamps,
    lampFaces,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
