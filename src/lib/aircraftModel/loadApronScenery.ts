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
import type { Meters } from '@/types/units';
import { type AgpPlacement, parseAgp } from './agp';
import {
  APRON_FENCES,
  APRON_GREENERY,
  APRON_PAINT,
  APRON_STANDING,
  FENCE_FILE,
  PAINT_FILES,
  type PaintKind,
  type PlantKind,
} from './apronLayout';
import { layFence, parseFacadeFence } from './facade';
import { parseForest, pickByShare, pickTree, seededRandom, treeCards } from './forest';
import { type Forest3D, type Gathered, parseForest3D, plantMesh } from './forest3d';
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
import { paintRibbons } from './paintedLines';
import { type TreeBelt } from './treeBelt';

/** X-Plane's default scenery, inside the X-Plane folder: the airport library and the forests. */
export { TREE_BELTS } from './treeBelt';
export const DEFAULT_SCENERY_DIR = path.join('Resources', 'default scenery');
const AIRPORT = 'airport scenery';
const FORESTS = '900 forests';
/** The concrete X-Plane lays on aprons, and the moon it draws (in `Resources/bitmaps`). */
const PAVEMENT = path.join('sim objects', 'apt_pavement', 'pavement', 'concrete_1a.pol');
const LINES_DIR = path.join('sim objects', 'apt_lines');
const DECALS = '1000 decals';
const TAXI_LINE = path.join(LINES_DIR, PAINT_FILES.taxi);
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

/**
 * A draped polygon's texture and the ground one copy of it covers (`TEXTURE`, `SCALE`), and the
 * decal library it names (`DECAL_LIB`), if any.
 */
export function parsePavement(
  text: string
): { texture: string; tile: [Meters, Meters]; decal: string | null } | null {
  const texture = /^TEXTURE\s+(\S+)/m.exec(text)?.[1];
  const scale = /^SCALE\s+(\S+)\s+(\S+)/m.exec(text);
  const decal = /^DECAL_LIB\s+(\S+)/m.exec(text)?.[1] ?? null;
  const tile: [Meters, Meters] = [Number(scale?.[1]), Number(scale?.[2])];
  return texture && tile[0] > 0 && tile[1] > 0 ? { texture, tile, decal } : null;
}

/**
 * The large-scale layer of an X-Plane decal (`.dcl`): its `DECAL_PARAMS` line, whose first
 * number is how many copies of the texture go in a metre and whose last word is the texture.
 * The `DECAL_PARAMS_PROJ` grain beside it is left out: the concrete's own texture has that.
 */
export function parseDecalModulator(text: string): { texture: string; tile: Meters } | null {
  const line = /^DECAL_PARAMS\s+(.+)$/m.exec(text)?.[1]?.trim().split(/\s+/);
  const perMetre = Number(line?.[0]);
  const texture = line?.[line.length - 1];
  return texture && perMetre > 0 && /\.(png|dds)$/i.test(texture)
    ? { texture, tile: 1 / perMetre }
    : null;
}

/**
 * X-Plane 12's summer forests, whose plants are 3D meshes on one shared texture: the trees of
 * each belt, and the grass the weeds are taken from.
 */
const FORESTS_3D = path.join('1200 forests', 'sum');
const GREENERY_OF: Record<TreeBelt, { trees: string; weeds: string }> = {
  taiga: { trees: 'coni_vcld.for', weeds: 'ptmix_grass_green_1.for' },
  mixed: { trees: 'mixed_cld.for', weeds: 'ptmix_grass_green_1.for' },
  broadleaf: { trees: 'broad_tmp.for', weeds: 'ptmix_grass_green_1.for' },
  mediterranean: { trees: 'mixed_wrm_dry.for', weeds: 'ptmix_grass_dry_1.for' },
  tropical: { trees: 'broad_vhot.for', weeds: 'ptmix_grass_green_1.for' },
};
/** A tree is tall from this height; below it, it is the growth at a wood's edge. */
const TALL_TREE: Meters = 6;
/**
 * A plant is drawn only where it stands taller than this share of its distance from the door
 * (about half a degree seen from there): a tuft or a stump out at the woods would be a few
 * pixels, paid for in triangles.
 */
const LEAST_SEEN = 0.01;
/** Beyond this from the door a plant is drawn by its lighter mesh, as X-Plane does further off. */
const FULL_MESH_REACH: Meters = 120;
/** The leaves are seen up close at the near stands: their texture keeps more than the rest. */
const LEAVES_TEXTURE_PX = 2048;

const FOREST_OF: Record<TreeBelt, string> = {
  taiga: 'taiga.for',
  mixed: 'mixed.for',
  broadleaf: 'broadleaf.for',
  mediterranean: 'med_forest.for',
  tropical: 'tropical.for',
};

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
 * The apron's painted lines (see `APRON_PAINT`), from X-Plane's own line files, as one draped
 * part: every line shares the one texture, each its own strip of it.
 */
async function addPaint(
  sceneryRoot: string,
  model: AircraftModel,
  load: (dir: string, name: string) => Promise<string | null>
): Promise<void> {
  const linesDir = path.join(sceneryRoot, LINES_DIR);
  const strips = new Map<PaintKind, NonNullable<ReturnType<typeof parsePaintedLine>>>();
  for (const kind of Object.keys(PAINT_FILES) as PaintKind[]) {
    const text = await readIfFile(path.join(linesDir, PAINT_FILES[kind]));
    const strip = text ? parsePaintedLine(text.toString('utf-8')) : null;
    if (strip) strips.set(kind, strip);
  }
  const texture = [...strips.values()][0]?.texture;
  // One texture for all of them, as X-Plane ships them; a line naming another is left out.
  const key = texture ? await load(linesDir, texture) : null;
  if (!texture || !key) return;
  const ribbons = paintRibbons(
    APRON_PAINT.flatMap((line) => {
      const strip = strips.get(line.kind);
      return strip && strip.texture === texture ? [{ points: line.points, strip }] : [];
    })
  );
  if (ribbons.positions.length === 0) return;
  model.parts.push({
    ...ribbons,
    doubleSided: false,
    glass: false,
    texture: key,
    normalMap: null,
    gloss: null,
    metalness: null,
    layer: -1,
  });
  model.triangleCount += ribbons.positions.length / 9;
}

/**
 * A fence post a few centimetres thick is under a pixel past this from the door, where it would
 * only shimmer: further out the chain link and its rails stand alone.
 */
const POSTS_REACH: Meters = 120;

/**
 * The fence round the airside (see `APRON_FENCES`), from X-Plane's airport fence facade: its
 * chain-link segments as one part, the posts they carry placed as the objects they are.
 */
async function addFence(
  airportRoot: string,
  model: AircraftModel,
  place: (objPath: string, placement: AgpPlacement) => Promise<void>,
  load: (dir: string, name: string) => Promise<string | null>
): Promise<void> {
  const facPath = path.join(airportRoot, FENCE_FILE);
  const text = await readIfFile(facPath);
  const fence = text ? parseFacadeFence(text.toString('utf-8')) : null;
  if (!fence) return;
  const facDir = path.dirname(facPath);
  const texture = await load(facDir, fence.texture);
  if (!texture) return;
  const gathered: Gathered = { positions: [], normals: [], uvs: [] };
  for (const [from, to] of APRON_FENCES) {
    const { laid, attached } = layFence(fence, from, to);
    for (const { segment, x, z, heading } of laid) {
      plantMesh(segment.mesh, x, z, 1, toRadians(heading), gathered);
    }
    for (const post of attached) {
      if (Math.hypot(post.x, post.z) < POSTS_REACH) {
        await place(path.resolve(facDir, post.object), post);
      }
    }
  }
  if (gathered.positions.length === 0) return;
  model.parts.push({
    positions: new Float32Array(gathered.positions),
    normals: new Float32Array(gathered.normals),
    uvs: new Float32Array(gathered.uvs),
    doubleSided: true,
    glass: false,
    // The chain link is a picture cut out by its alpha (`NO_BLEND`).
    cutout: true,
    texture,
    normalMap: null,
    gloss: null,
    metalness: null,
  });
  model.triangleCount += gathered.positions.length / 9;
}

/** Which of a forest's plants a planting of this kind may be, where it stands. */
function plantsFor(forest: Forest3D, kind: PlantKind, away: Meters): Forest3D['plants'] {
  const seen = forest.plants.filter((plant) => plant.maxHeight >= away * LEAST_SEEN);
  if (kind === 'tree') return seen.filter((plant) => plant.minHeight >= TALL_TREE);
  if (kind === 'undergrowth') return seen.filter((plant) => plant.minHeight < TALL_TREE);
  return seen;
}

/**
 * The trees, undergrowth and weeds round the apron (see `APRON_GREENERY`), from X-Plane 12's
 * own 3D forests, as one part: every plant of them shares the one texture. Each forest file is
 * read once; a plant too small to be seen where it stands is left out, and a far one takes its
 * lighter mesh.
 */
async function addGreenery(
  sceneryRoot: string,
  belt: TreeBelt,
  model: AircraftModel
): Promise<void> {
  const dir = path.join(sceneryRoot, FORESTS_3D);
  const read = async (file: string): Promise<Forest3D | null> => {
    const text = await readIfFile(path.join(dir, file));
    const forest = text ? parseForest3D(text.toString('utf-8')) : null;
    await yieldToEventLoop();
    return forest;
  };
  const files = GREENERY_OF[belt];
  const trees = await read(files.trees);
  const weeds = await read(files.weeds);
  const texture = trees?.texture ?? weeds?.texture;
  if (!texture) return;
  const leaves = createTextureStore(sceneryRoot, [sceneryRoot], sceneryRoot, LEAVES_TEXTURE_PX);
  const stem = await leaves.load(dir, texture);
  const picture = stem ? leaves.textures[stem] : undefined;
  if (!picture) return;

  const random = seededRandom(WOODS.seed + 1);
  const gathered: Gathered = { positions: [], normals: [], uvs: [] };
  for (const planting of APRON_GREENERY) {
    // A forest that names another texture than the first is left out: it would be its own draw.
    const forest = planting.kind === 'weeds' ? weeds : trees;
    if (!forest || forest.texture !== texture) continue;
    const away = Math.hypot(planting.x, planting.z);
    const plants = plantsFor(forest, planting.kind, away);
    if (plants.length === 0) continue;
    const plant = pickByShare(plants, random);
    const name = away > FULL_MESH_REACH ? plant.meshes[plant.meshes.length - 1] : plant.meshes[0];
    const mesh = name ? forest.meshes.get(name) : undefined;
    if (!mesh) continue;
    const height = plant.minHeight + random() * (plant.maxHeight - plant.minHeight);
    plantMesh(
      mesh,
      planting.x,
      planting.z,
      height / plant.minHeight,
      random() * 2 * Math.PI,
      gathered
    );
  }
  if (gathered.positions.length === 0) return;
  const key = `leaves/${stem}`;
  model.textures[key] = picture;
  model.parts.push({
    positions: new Float32Array(gathered.positions),
    normals: new Float32Array(gathered.normals),
    uvs: new Float32Array(gathered.uvs),
    doubleSided: true,
    glass: false,
    cutout: true,
    texture: key,
    normalMap: null,
    gloss: null,
    metalness: null,
  });
  model.triangleCount += gathered.positions.length / 9;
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

  for (const standing of APRON_STANDING) {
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
  await addFence(airportRoot, model, place, load);
  model.parts = joined(model);
  await addPaint(sceneryRoot, model, load);

  await addGreenery(sceneryRoot, belt, model);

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
  // The decal is named by its library path (`lib/g10/decals/x.dcl`); the decals folder
  // keeps it under its own name.
  const dclPath = paved?.decal ? path.join(sceneryRoot, DECALS, path.basename(paved.decal)) : null;
  const dcl = dclPath ? await readIfFile(dclPath) : null;
  const modulator = dcl ? parseDecalModulator(dcl.toString('utf-8')) : null;
  const wearStem =
    dclPath && modulator ? await sharp.load(path.dirname(dclPath), modulator.texture) : null;
  const wearTexture = wearStem ? sharp.textures[wearStem] : undefined;
  const wearKey = `pavement/${wearStem}`;
  if (wearTexture) model.textures[wearKey] = wearTexture;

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
    pavement:
      paved && pavedTexture
        ? {
            texture: pavementKey,
            tile: paved.tile,
            wear: modulator && wearTexture ? { texture: wearKey, tile: modulator.tile } : null,
          }
        : null,
    taxiLine: line && lineTexture ? { ...line, texture: lineKey } : null,
    moon: moonTexture ? moonKey : null,
    lamps,
  };
  return model;
}
