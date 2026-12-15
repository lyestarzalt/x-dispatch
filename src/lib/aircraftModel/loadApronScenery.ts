import * as path from 'path';
import { toRadians } from '@/lib/utils/geomath/sphere';
import { yieldToEventLoop } from '@/lib/utils/yieldToEventLoop';
import type { AircraftModel, AircraftModelPart } from '@/types/aircraftModel';
import type { Degrees, Meters } from '@/types/units';
import { type AgpPlacement, parseAgp } from './agp';
import { parseForest, pickTree, seededRandom, treeCards } from './forest';
import { addParts, emptyModel, turn } from './loadHangarScene';
import { createTextureStore, isInside, readIfFile } from './modelFiles';
import { type Obj8Model, parseObj8 } from './obj8';
import { type TreeBelt } from './treeBelt';

/** X-Plane's default scenery, inside the X-Plane folder: the airport library and the forests. */
export { TREE_BELTS } from './treeBelt';
export const DEFAULT_SCENERY_DIR = path.join('Resources', 'default scenery');
const AIRPORT = 'airport scenery';
const FORESTS = '900 forests';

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
    };
  });
}

/**
 * The apron outside the hangar for the 3D preview, from X-Plane's own library: parked
 * aircraft, ramp equipment, neighbouring hangars, a control tower, and a ring of trees of the
 * given belt drawn on crossed cards. Whatever the installation lacks is left out; null when
 * nothing at all was found.
 *
 * @param sceneryRoot X-Plane's default scenery folder; nothing outside it is read
 */
export async function loadApronScenery(
  sceneryRoot: string,
  belt: TreeBelt
): Promise<AircraftModel | null> {
  const airportRoot = path.join(sceneryRoot, AIRPORT);
  const { textures, load } = createTextureStore(
    sceneryRoot,
    [sceneryRoot],
    sceneryRoot,
    DISTANT_TEXTURE_PX
  );
  const model = emptyModel(textures);
  const parsed = new Map<string, Obj8Model | null>();

  const place = async (objPath: string, placement: AgpPlacement) => {
    if (!isInside(sceneryRoot, objPath)) return;
    let obj = parsed.get(objPath);
    if (obj === undefined) {
      const text = await readIfFile(objPath);
      obj = text ? parseObj8(text.toString('utf-8')) : null;
      parsed.set(objPath, obj);
      await yieldToEventLoop();
    }
    if (!obj) return;
    const objDir = path.dirname(objPath);
    const texture = await load(objDir, obj.header.texture);
    // No normal maps out here: at this distance they would cost a texture and show nothing.
    addParts(model, obj, placement, texture, null);
  };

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
      normalMetalness: false,
    });
    model.triangleCount += positions.length / 9;
  }

  return model.parts.length > 0 ? model : null;
}
