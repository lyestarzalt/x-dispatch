import * as path from 'path';
import { toRadians } from '@/lib/utils/geomath/sphere';
import { yieldToEventLoop } from '@/lib/utils/yieldToEventLoop';
import type {
  AircraftModel,
  AircraftModelPart,
  ApronExtras,
  HangarLight,
  PartSurface,
  SeenLamp,
} from '@/types/aircraftModel';
import type { Degrees, Meters } from '@/types/units';
import { type AgpPlacement, parseAgp } from './agp';
import { parseForest, pickTree, seededRandom, treeCards } from './forest';
import type { LightTable } from './lightTable';
import { addParts, emptyModel, placedLamps, placedSeenLamps, turn } from './loadHangarScene';
import {
  createTextureStore,
  isInside,
  loadLits,
  pictureOnly,
  readIfFile,
  reportUnread,
} from './modelFiles';
import { type Obj8Model, type Obj8Surface, parseObj8 } from './obj8';
import { RAMP_EQUIPMENT, type RampPlacement } from './rampEquipment';
import { type TreeBelt } from './treeBelt';

/** X-Plane's default scenery, inside the X-Plane folder: the airport library and the forests. */
export { TREE_BELTS } from './treeBelt';
export const DEFAULT_SCENERY_DIR = path.join('Resources', 'default scenery');
const AIRPORT = 'airport scenery';
const FORESTS = '900 forests';
/** The concrete X-Plane lays on aprons, and the moon it draws (in `Resources/bitmaps`). */
const PAVEMENT = path.join('sim objects', 'apt_pavement', 'pavement', 'concrete_1a.pol');
const TAXI_LINE = path.join('sim objects', 'apt_lines', '1_single_taxi.lin');
const MOON = path.join('..', 'bitmaps', 'world', 'moon');
/** The concrete is seen from standing height, so it keeps more of its detail than the scenery. */
const PAVEMENT_TEXTURE_PX = 2048;

/**
 * A painted line's texture and where its first layer lies in it: `S_OFFSET` gives the layer's
 * left and right edges in pixels of `TEX_WIDTH`, and `SCALE` the ground the texture covers.
 */
export function parsePaintedLine(
  text: string
): (Omit<NonNullable<ApronExtras['taxiLine']>, 'texture'> & { texture: string }) | null {
  const texture = /^TEXTURE\s+(\S+)/m.exec(text)?.[1];
  const scale = /^SCALE\s+(\S+)\s+(\S+)/m.exec(text);
  const widthPx = Number(/^TEX_WIDTH\s+(\S+)/m.exec(text)?.[1]);
  const offset = /^S_OFFSET\s+\S+\s+(\S+)\s+\S+\s+(\S+)/m.exec(text);
  const covers: [Meters, Meters] = [Number(scale?.[1]), Number(scale?.[2])];
  const left = Number(offset?.[1]) / widthPx;
  const right = Number(offset?.[2]) / widthPx;
  if (!texture || !(covers[0] > 0) || !(covers[1] > 0) || !(right > left)) return null;
  return { texture, left, right, covers };
}

/** A draped polygon's texture and the ground one copy of it covers (`TEXTURE`, `SCALE`). */
export function parsePavement(text: string): { texture: string; tile: [Meters, Meters] } | null {
  const texture = /^TEXTURE\s+(\S+)/m.exec(text)?.[1];
  const scale = /^SCALE\s+(\S+)\s+(\S+)/m.exec(text);
  const tile: [Meters, Meters] = [Number(scale?.[1]), Number(scale?.[2])];
  return texture && tile[0] > 0 && tile[1] > 0 ? { texture, tile } : null;
}

const FOREST_OF: Record<TreeBelt, string> = {
  taiga: 'taiga.for',
  mixed: 'mixed.for',
  broadleaf: 'broadleaf.for',
  mediterranean: 'med_forest.for',
  tropical: 'tropical.for',
};

/**
 * What stands on the apron, in the library's own files. Positions are from the middle of the
 * hangar door, x across it and z towards the hall, so everything out on the apron has a
 * negative z; headings are clockwise from the way out of the door.
 */
const STANDING: AgpPlacement[] = [
  // In the wedge the open door shows from inside, either side of the lead-in line.
  at('Aircraft/General_Aviation/Cessna_172.obj', -19, -46, 150),
  at('Aircraft/General_Aviation/KingAirC90B.obj', 25, -72, 215),
  at('Ramp_Equipment/Tow_Tractor_1.obj', 17, -38, 75),
  at('Ramp_Equipment/GPU_1.obj', 36, -62, 10),
  at('Common_Elements/Vehicles/airsideops_pickup_01.obj', -30, -84, 300),
  at('Common_Elements/Fuel/station_small_avgas.obj', -52, -118, 90),
  // Along the hangar's own front, seen from out on the apron.
  at('Common_Elements/Lighting/flood_1_led_16m_dir.obj', -52, -12, 180),
  at('Common_Elements/Lighting/flood_1_led_16m_dir.obj', 52, -12, 180),
  at('Common_Elements/Hangars/hangar_40x26_1.agp', -112, 6, 0),
  at('Common_Elements/Hangars/hangar_40x26_3.agp', 118, 2, 0),
  // Across the apron, one straight row facing this way, the tower at the end of it.
  at('Common_Elements/Hangars/hangar_40x26_2.agp', -98, -178, 180),
  at('Common_Elements/Hangars/hangar_40x26_4.agp', -54, -178, 180),
  at('Common_Elements/Hangars/hangar_40x26_1.agp', 60, -178, 180),
  at('Common_Elements/Hangars/hangar_40x26_3.agp', 104, -178, 180),
  at('Modern_Airports/Control_Towers/35m_modern.agp', -18, -184, 0),
  // Ground equipment parked off to one side of the door, as on a working apron.
  at('Ramp_Equipment/Belt_Loader.obj', 62, -30, 0),
  at('Ramp_Equipment/bagg_cart_10ft_1.obj', 67, -28, 0),
  at('Ramp_Equipment/bagg_cart_10ft_1.obj', 67, -33, 0),
  at('Ramp_Equipment/cont_dolly_LD3_1.obj', 71, -28, 0),
  at('Ramp_Equipment/catering_truck_01.obj', 76, -30, 0),
  at('Ramp_Equipment/boarding_ramp_1.obj', 82, -32, 0),
  at('Ramp_Equipment/cargo_loader_ch70w.obj', 62, -44, 0),
  at('Ramp_Equipment/Air_Start_1.obj', 69, -44, 0),
  at('Common_Elements/Miscellaneous/traffic_cone_1.obj', 59, -25, 0),
  at('Common_Elements/Miscellaneous/traffic_cone_1.obj', 86, -25, 0),
  // The fuel truck by the fuel station, the de-icing truck on the far side.
  at('Dynamic_Vehicles/Fuel_Truck_Large.obj', -44, -108, 90),
  at('snow_equipment/aircraft_deicing_truck_1.obj', -72, -40, 20),
  // Round the apron's edge: sodium masts, the windsock and the airport's beacon.
  at('Common_Elements/Lighting/flood_1_sodium_24m_omni.obj', -140, -120, 0),
  at('Common_Elements/Lighting/flood_1_sodium_24m_omni.obj', 140, -120, 0),
  at('../sim objects/landscape/windsock.obj', -95, -165, 0),
  at('../sim objects/apt_beacons/beacon_airport.obj', 150, -182, 0),
];

function at(object: string, x: Meters, z: Meters, heading: Degrees): AgpPlacement {
  return { object, x, z, heading, height: 0 };
}

/** Nothing out here is seen from nearer than the door, so its textures are kept small. */
const DISTANT_TEXTURE_PX = 1024;
/**
 * Woods stand well back from the airfield, as a belt of clumps the haze half takes: so many
 * clumps of so many trees, each clump this wide, between these distances from the door.
 */
const WOODS = {
  clumps: 90,
  treesInClump: 28,
  clumpRadius: 45 as Meters,
  from: 430 as Meters,
  to: 700 as Meters,
  seed: 20261215,
};
/**
 * Marks every corner of one object's parts with that object's middle on the ground and how
 * far it reaches from there (see `AircraftModelPart.anchors`).
 */
export function anchorParts(parts: AircraftModelPart[]): void {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const { positions } of parts) {
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i] ?? 0;
      const z = positions[i + 2] ?? 0;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
  }
  if (minX > maxX) return;
  const middle = [(minX + maxX) / 2, (minZ + maxZ) / 2] as const;
  const reach = Math.hypot(maxX - minX, maxZ - minZ) / 2;
  for (const part of parts) {
    const anchors = new Float32Array(part.positions.length);
    for (let i = 0; i < anchors.length; i += 3) {
      anchors[i] = middle[0];
      anchors[i + 1] = middle[1];
      anchors[i + 2] = reach;
    }
    part.anchors = anchors;
  }
}

/** Parts that share a texture are joined, so the whole apron is a handful of draws. */
function joined(model: AircraftModel): AircraftModelPart[] {
  const groups = new Map<string, AircraftModelPart[]>();
  for (const part of model.parts) {
    const key = `${part.texture}|${part.doubleSided}|${part.cutout ?? false}`;
    groups.set(key, [...(groups.get(key) ?? []), part]);
  }
  return [...groups.values()].map((parts) => {
    const first = parts[0] as AircraftModelPart;
    if (parts.length === 1) return first;
    const join = (pick: (part: AircraftModelPart) => Float32Array) => {
      const all = new Float32Array(parts.reduce((sum, part) => sum + pick(part).length, 0));
      let offset = 0;
      for (const part of parts) {
        all.set(pick(part), offset);
        offset += pick(part).length;
      }
      return all;
    };
    return {
      ...first,
      positions: join((part) => part.positions),
      normals: join((part) => part.normals),
      uvs: join((part) => part.uvs),
      ...(parts.every((part) => part.anchors) && {
        anchors: join((part) => part.anchors as Float32Array),
      }),
    };
  });
}

/**
 * Places objects of X-Plane's library into one scene, each file read once, and keeps the lamps
 * they declare. Every corner is marked with its object (see `anchorParts`).
 */
function createPlacer(sceneryRoot: string, lightTable: LightTable) {
  const { textures, load } = createTextureStore(
    sceneryRoot,
    [sceneryRoot],
    sceneryRoot,
    DISTANT_TEXTURE_PX
  );
  const model = emptyModel(textures);
  const parsed = new Map<string, Obj8Model | null>();
  const lamps: HangarLight[] = [];
  const seen: SeenLamp[] = [];

  const place = async (objPath: string, placement: AgpPlacement) => {
    if (!isInside(sceneryRoot, objPath)) return;
    let obj = parsed.get(objPath);
    if (obj === undefined) {
      const text = await readIfFile(objPath);
      obj = text ? parseObj8(text.toString('utf-8')) : null;
      if (obj) reportUnread(objPath, obj);
      parsed.set(objPath, obj);
      await yieldToEventLoop();
    }
    if (!obj) return;
    const objDir = path.dirname(objPath);
    // No normal maps out here: at this distance they would cost a texture and show nothing.
    const picture = (surface: Obj8Surface): Promise<PartSurface> =>
      load(objDir, surface.texture).then((texture) =>
        pictureOnly({ texture, normalMap: null, gloss: null, metalness: null })
      );
    const first = model.parts.length;
    addParts(
      model,
      obj,
      placement,
      await picture(obj.header),
      obj.header.draped ? await picture(obj.header.draped) : undefined,
      await loadLits(obj, objDir, load)
    );
    anchorParts(model.parts.slice(first));
    lamps.push(...placedLamps(obj, placement, lightTable));
    seen.push(...placedSeenLamps(obj, placement, lightTable));
  };
  return { model, load, place, lamps, seen };
}

/**
 * The apron outside the hangar for the 3D preview, from X-Plane's own library: parked
 * aircraft, ramp equipment, neighbouring hangars, a control tower, and a ring of trees of the
 * given belt drawn on crossed cards. Whatever the installation lacks is left out; null when
 * nothing at all was found.
 *
 * @param sceneryRoot X-Plane's default scenery folder; nothing outside it is read
 * @param lightTable X-Plane's own table of lights, which says what each lamp named here does
 */
export async function loadApronScenery(
  sceneryRoot: string,
  belt: TreeBelt,
  lightTable: LightTable
): Promise<AircraftModel | null> {
  const airportRoot = path.join(sceneryRoot, AIRPORT);
  const { model, place, load, lamps, seen } = createPlacer(sceneryRoot, lightTable);

  for (const standing of STANDING) {
    const file = path.join(airportRoot, standing.object);
    if (!standing.object.endsWith('.agp')) {
      await place(file, standing);
      continue;
    }
    const agp = await readIfFile(file);
    if (!agp) continue;
    for (const inner of parseAgp(agp.toString('utf-8'))) {
      if (inner.object.startsWith('lib/')) continue;
      const [x, z] = turn(inner.x, inner.z, standing.heading);
      await place(path.resolve(path.dirname(file), inner.object), {
        object: inner.object,
        x: x + standing.x,
        z: z + standing.z,
        height: inner.height,
        heading: inner.heading + standing.heading,
      });
    }
  }
  model.parts = joined(model);

  const forestDir = path.join(sceneryRoot, FORESTS);
  const forestText = await readIfFile(path.join(forestDir, FOREST_OF[belt]));
  const forest = forestText ? parseForest(forestText.toString('utf-8')) : null;
  // The file names its texture in capitals that the file on disk does not always have.
  const atlas = forest
    ? ((await load(forestDir, forest.texture)) ??
      (await load(forestDir, forest.texture.toLowerCase())))
    : null;
  if (forest && atlas) {
    const random = seededRandom(WOODS.seed);
    const positions: number[] = [];
    const uvs: number[] = [];
    let clump: [number, number] = [0, 0];
    for (let i = 0; i < WOODS.clumps * WOODS.treesInClump; i++) {
      // A new clump every so many trees: evenly over the belt's area, so no side is thinner.
      if (i % WOODS.treesInClump === 0) {
        const away = Math.sqrt(WOODS.from ** 2 + random() * (WOODS.to ** 2 - WOODS.from ** 2));
        const bearing = toRadians(random() * 360);
        clump = [away * Math.sin(bearing), -away * Math.cos(bearing)];
      }
      const tree = pickTree(forest, random);
      const off = WOODS.clumpRadius * Math.sqrt(random());
      const round = toRadians(random() * 360);
      const cards = treeCards(
        {
          tree,
          x: clump[0] + off * Math.sin(round),
          z: clump[1] + off * Math.cos(round),
          height: tree.minHeight + random() * (tree.maxHeight - tree.minHeight),
          turned: random() * Math.PI,
        },
        forest.scale
      );
      positions.push(...cards.positions);
      uvs.push(...cards.uvs);
    }
    // Leaves are lit as if they faced the sky: a card's own normal would light one side only.
    const normals = new Float32Array(positions.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    model.parts.push({
      positions: new Float32Array(positions),
      normals,
      uvs: new Float32Array(uvs),
      doubleSided: true,
      glass: false,
      cutout: true,
      texture: atlas,
      normalMap: null,
      gloss: null,
      metalness: null,
    });
    model.triangleCount += positions.length / 9;
  }

  if (model.parts.length === 0) return null;

  // The ground and the sky: X-Plane's apron concrete and its moon, each under a key of its own
  // folder so neither can be taken for one of the scenery's textures.
  const sharp = createTextureStore(sceneryRoot, [sceneryRoot], sceneryRoot, PAVEMENT_TEXTURE_PX);
  const polPath = path.join(sceneryRoot, PAVEMENT);
  const pol = await readIfFile(polPath);
  const paved = pol ? parsePavement(pol.toString('utf-8')) : null;
  const pavedStem = paved ? await sharp.load(path.dirname(polPath), paved.texture) : null;
  const pavedTexture = pavedStem ? sharp.textures[pavedStem] : undefined;
  const pavementKey = `pavement/${pavedStem}`;
  if (pavedTexture) model.textures[pavementKey] = pavedTexture;

  const linPath = path.join(sceneryRoot, TAXI_LINE);
  const lin = await readIfFile(linPath);
  const line = lin ? parsePaintedLine(lin.toString('utf-8')) : null;
  const lineStem = line ? await sharp.load(path.dirname(linPath), line.texture) : null;
  const lineTexture = lineStem ? sharp.textures[lineStem] : undefined;
  const lineKey = `pavement/${lineStem}`;
  if (lineTexture) model.textures[lineKey] = lineTexture;

  const resources = path.dirname(sceneryRoot);
  const sky = createTextureStore(resources, [resources], resources);
  const moonStem = await sky.load(sceneryRoot, MOON);
  const moonTexture = moonStem ? sky.textures[moonStem] : undefined;
  const moonKey = `sky/${moonStem}`;
  if (moonTexture) model.textures[moonKey] = moonTexture;

  model.extras = {
    seen,
    pavement: paved && pavedTexture ? { texture: pavementKey, tile: paved.tile } : null,
    taxiLine: line && lineTexture ? { ...line, texture: lineKey } : null,
    moon: moonTexture ? moonKey : null,
    lamps,
  };
  return model;
}

/**
 * The ground equipment round an aircraft parked on the ramp (see `planRampEquipment`), from
 * X-Plane's library, in the apron scenery's frame. Null when none of it was found.
 *
 * @param sceneryRoot X-Plane's default scenery folder; nothing outside it is read
 */
export async function loadRampEquipment(
  sceneryRoot: string,
  placements: RampPlacement[],
  lightTable: LightTable
): Promise<AircraftModel | null> {
  const airportRoot = path.join(sceneryRoot, AIRPORT);
  const { model, place, lamps, seen } = createPlacer(sceneryRoot, lightTable);
  for (const placement of placements) {
    const object = RAMP_EQUIPMENT[placement.kind];
    await place(path.join(airportRoot, object), { ...placement, object, height: 0 });
  }
  if (model.parts.length === 0) return null;
  model.parts = joined(model);
  model.extras = {
    seen,
    lamps,
    pavement: null,
    taxiLine: null,
    moon: null,
  };
  return model;
}
