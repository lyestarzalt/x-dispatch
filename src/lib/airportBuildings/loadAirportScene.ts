/**
 * The buildings of one of X-Plane's own airports as X-Plane builds them, for the map: each
 * facade's walls and roof laid on its outline, each library object placed where the airport's
 * scenery tile puts it, all with X-Plane's textures. Metres about the airport's reference
 * point: x east, y up, z south.
 *
 * Electron-free and logger-free: it runs on a worker thread.
 */
import * as fs from 'fs';
import * as path from 'path';
import { Vector3 } from 'three';
import { tileFolder } from '@/lib/addonManager/scenery/tiles';
import { parseAgp } from '@/lib/aircraftModel/agp';
import {
  type FacadeBuilding,
  type TriangleSoup,
  buildFacade,
  builtHeight,
  parseFacadeBuilding,
} from '@/lib/aircraftModel/facadeBuilding';
import {
  type StripFacade,
  buildStripFacade,
  parseFacadeStrips,
} from '@/lib/aircraftModel/facadeStrips';
import { type LightTable, resolveLight } from '@/lib/aircraftModel/lightTable';
import { turn } from '@/lib/aircraftModel/loadHangarScene';
import {
  type TextureStore,
  createTextureStore,
  isInside,
  readLightTable,
} from '@/lib/aircraftModel/modelFiles';
import { type Obj8Mesh, type Obj8Model, parseObj8 } from '@/lib/aircraftModel/obj8';
import type { DsfPlacements } from '@/lib/parsers/dsf/placements';
import { toRadians } from '@/lib/utils/geomath/sphere';
import { METERS_PER_DEG_LAT } from '@/lib/utils/units/constants';
import type { AircraftModelTexture } from '@/types/aircraftModel';
import type { Degrees, Meters } from '@/types/units';
import { type CompactGeometry, compactGeometry } from './compactGeometry';
import {
  FIELD_MODEL_DIR,
  WINDSOCK_LIFTS,
  WINDSOCK_LIFT_DATAREF,
  fieldObjectFile,
  isNearOnly,
  isWindsock,
} from './fieldObjects';
import { ringArea } from './footprint';
import { JETWAY_MODEL_DIR, jetwayModelFile, jetwayPose } from './jetways';
import {
  AIRPORT_LIBRARY,
  type AirportBuildingsRequest,
  CUSTOM_SCENERY,
  DEFAULT_SCENERY,
  GLOBAL_AIRPORTS,
  airportLibrary,
  buildingTiles,
  footprintOf,
  readText,
  sceneryLibrary,
  tilePlacements,
} from './loadAirportBuildings';
import { raisedFaces } from './raisedFaces';
import { SAM_FILES, type SamPark, parseSamJetways, samPose, sharedSamPark } from './samJetways';
import {
  isFenceFacade,
  isParkedObject,
  isSceneFacade,
  isSceneSized,
  maySceneObject,
} from './select';
import { type TextureCut, fitTextures } from './textureBudget';

/** Buildings are seen from a few hundred metres on the map: a quarter of X-Plane's texture is plenty. */
const MAP_TEXTURE_PX = 1024;
/** How far from an add-on airport's reference point its pack's pieces are taken as its own. */
const PACK_REACH_M: Meters = 8000;
/** A placed object this near a jet bridge in the pack's SAM file is that jet bridge. */
const SAM_MATCH_M: Meters = 2;
/**
 * How far off the map looks at an airport: each object is read in the version X-Plane keeps
 * for that distance, a jet bridge in a third of the triangles it has up close.
 */
const MAP_VIEW_DISTANCE_M: Meters = 1000;
/**
 * How an object is read for the map: its lighter version where it has one, and whole where it
 * only adds parts up close, which a map zoomed in on a stand shows as holes if left out. Those
 * parts say how near they are drawn from, and the map shows them by that.
 */
const MAP_VIEW = { seenFromM: MAP_VIEW_DISTANCE_M, wholeWhenLayered: true } as const;
/**
 * How a windsock, a beacon or a PAPI unit is read: as from beside it. Each is a few hundred
 * triangles, an airport has a handful, and from 1,000 m X-Plane keeps only their lights.
 */
const CLOSE_VIEW = { seenFromM: 0 } as const;
/**
 * How near, in X-Plane's own terms, what is parked on an apron or in a car park is drawn from:
 * a baggage cart is a dot from further off, and a large airport has thousands.
 */
export const PARKED_WITHIN_M: Meters = 600;
/**
 * A fence built from a mesh (posts, wire, a blast deflector's ribs) is as many triangles as the
 * terminals when it runs round a large airport: one with more than this many a metre is cut
 * into squares of ground, each drawn only from close by. A fence that is a flat picture is
 * drawn whole.
 */
const HEAVY_FENCE_TRIANGLES_PER_M = 4;
const FENCE_SQUARE_M: Meters = 400;
/** How near, in X-Plane's own terms, the middle of a square must be for its fences to be drawn. */
const FENCE_WITHIN_M: Meters = 300;
/** Roofs are spread over this many heights, this far apart, so no two that overlap share one. */
const ROOF_STEPS = 9;
const ROOF_STEP_M: Meters = 0.03;

/**
 * One surface of the scene: walls joined by material, or a surface of an object placed many
 * times. A wall's `anchors` name, for each corner, the middle (x, z) of the building it is
 * part of: the map stands a whole building at the ground's height there, so its roof stays
 * level where the ground is not. A fence's corners name themselves and follow the ground.
 */
export interface ScenePiece extends CompactGeometry {
  /** Its key in the scene's textures. */
  texture: string | null;
  /** The key of its night texture (lit windows, a lamp's face); null when it has none. */
  lit: string | null;
  doubleSided: boolean;
  /** The opacity below which it is cut away; null for one that blends. */
  cutoff: number | null;
  /**
   * How near, in X-Plane's own terms, the object must be for this to be drawn: the detail it
   * adds up close (a jet bridge's tunnel and cabin). Null for what is always drawn.
   */
  withinM: Meters | null;
  /**
   * Lies just in front of another surface (an advertisement on a wall, or what the object
   * itself marks with `ATTR_poly_os`): drawn pulled towards the camera, or the two flicker.
   */
  raised: boolean;
  /**
   * For walls drawn only from close by (a square of heavy fence): the x and z `withinM` is
   * measured from. Null for an object's piece, which is measured from the object's places.
   */
  around: readonly [Meters, Meters] | null;
}

/**
 * An object the airport places, once, with everywhere it stands: a lamp mast or a jet bridge
 * is one model at hundreds of places, and the map draws it that way.
 */
export interface SceneObject {
  pieces: ScenePiece[];
  /** Four numbers a place: x, y, z in the scene's metres, then the heading in degrees. */
  places: Float32Array;
  /**
   * Two numbers a place: the x and z whose ground height the object stands at. Its own, or
   * the middle of the building that carries it, so what is on a roof stays on that roof.
   */
  anchors: Float32Array;
  /**
   * Its lamps, `LAMP_NUMBERS` numbers each: x, y, z in the object's own metres; linear red,
   * green and blue, 0 to 1; then the light it throws: the unit vector its beam points along
   * and the cosine of the beam's half angle, all 0 for a lamp that is seen but lights nothing.
   * Empty for an object without lamps.
   */
  lamps: Float32Array;
  /**
   * Set for what is parked (a baggage cart, a car): each place is drawn only while the camera
   * is this near it, in X-Plane's own terms. Null for what is drawn at every place.
   */
  nearM: Meters | null;
  /**
   * Set for a windsock: which of `WINDSOCK_LIFTS` the sock is held at here. The same windsocks
   * come once for each lift, and the map draws the one the wind asks for, turned into the wind.
   */
  sockLift: number | null;
}

export interface AirportScene {
  /** Where the model's origin is on the map. */
  origin: { latitude: Degrees; longitude: Degrees };
  textures: Record<string, AircraftModelTexture>;
  /** The walls and roofs, each built for its own outline, joined by material. */
  walls: ScenePiece[];
  objects: SceneObject[];
  /**
   * Every triangle drawn at any distance, each object counted at each of its places. What is
   * drawn only from close by (parked things, heavy fences) is not counted.
   */
  triangles: number;
  /** What the airport places that this could not build, for the log. */
  skipped: number;
  /** What was done to its textures to keep them within `SCENE_TEXTURE_BYTES`, for the log. */
  texturesCut?: TextureCut;
}

/** Triangles gathered under one material, in pieces joined at the end. */
interface Gathered {
  texture: string | null;
  lit: string | null;
  doubleSided: boolean;
  cutoff: number | null;
  positions: Float32Array[];
  normals: Float32Array[];
  uvs: Float32Array[];
  anchors: Float32Array[];
  around: readonly [Meters, Meters] | null;
}

/** The triangles of a surface whose flag is `wanted`; null when none is. */
function cut(
  mesh: Pick<Obj8Mesh, 'positions' | 'normals' | 'uvs'>,
  flags: Uint8Array,
  wanted: number
): Pick<Obj8Mesh, 'positions' | 'normals' | 'uvs'> | null {
  const count = flags.reduce((sum, flag) => sum + (flag === wanted ? 1 : 0), 0);
  if (count === 0) return null;
  if (count === flags.length) return mesh;
  const positions = new Float32Array(count * 9);
  const normals = new Float32Array(count * 9);
  const uvs = new Float32Array(count * 6);
  let at = 0;
  flags.forEach((flag, i) => {
    if (flag !== wanted) return;
    positions.set(mesh.positions.subarray(i * 9, i * 9 + 9), at * 9);
    normals.set(mesh.normals.subarray(i * 9, i * 9 + 9), at * 9);
    uvs.set(mesh.uvs.subarray(i * 6, i * 6 + 6), at * 6);
    at++;
  });
  return { positions, normals, uvs };
}

function joined(pieces: Float32Array[]): Float32Array {
  const out = new Float32Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
  let at = 0;
  for (const piece of pieces) {
    out.set(piece, at);
    at += piece.length;
  }
  return out;
}

/** Lamps of one object nearer each other than this are one glow on a map. */
const LAMP_MERGE_M: Meters = 1;

/**
 * An object's lamps, each place once (a mast names one light for the lamp as seen and one for
 * what it throws): where it is, its colour from X-Plane's light table with the brightest
 * channel at 1, and the steady beam it throws if the table gives it one. A light the table
 * does not have is left out, since nothing says what colour it is.
 */
export function lampsOf(model: Pick<Obj8Model, 'lights'>, table: LightTable): Float32Array {
  const kept: { at: [number, number, number]; colour: number[] | null; beam: number[] | null }[] =
    [];
  const shade = (color: number[]): number[] | null => {
    const peak = Math.max(...color);
    return peak > 0 ? color.map((channel) => Math.max(channel, 0) / peak) : null;
  };
  for (const light of model.lights) {
    const resolved = resolveLight(table, light.name, light.params);
    if (!resolved) continue;
    const seen = resolved.seen[0] ? shade(resolved.seen[0].color) : null;
    const thrown = resolved.thrown.find((effect) => !effect.flash);
    const thrownColour = thrown ? shade(thrown.color) : null;
    if (!seen && !thrownColour) continue;
    // The beam is given in the light's own frame: the animations around it turn it.
    const aim = thrown?.direction
      ? new Vector3(...thrown.direction).transformDirection(light.orientation)
      : new Vector3(0, -1, 0);
    const beam =
      thrown && thrownColour ? [aim.x, aim.y, aim.z, thrown.direction ? thrown.width : 0] : null;
    const [x, y, z] = light.position;
    const lamp = kept.find(
      (other) => Math.hypot(other.at[0] - x, other.at[1] - y, other.at[2] - z) < LAMP_MERGE_M
    );
    if (lamp) {
      // What is seen gives the lamp its colour; what it throws stands in until then.
      if (seen && resolved.seen.length > 0) lamp.colour = seen;
      lamp.beam ??= beam;
    } else {
      kept.push({ at: [x, y, z], colour: seen ?? thrownColour, beam });
    }
  }
  return Float32Array.from(
    kept.flatMap((lamp) => [
      ...lamp.at,
      ...(lamp.colour ?? [1, 1, 1]),
      ...(lamp.beam ?? [0, 0, 0, 0]),
    ])
  );
}

/**
 * A pose rounded to whole numbers, and angles to ten degrees, so jet bridges parked nearly
 * alike are one model: half a metre of tunnel or five degrees of cabin are not seen on a map.
 */
function sharedPose(pose: Record<string, number>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(pose).map(([dataref, value]) => [
      dataref,
      dataref.endsWith('rotation') ? Math.round(value / 10) * 10 : Math.round(value),
    ])
  );
}

let lightTables: { xplanePath: string; table: LightTable } | null = null;

/** X-Plane's table of lights, read once for an installation. */
async function lightTableOf(xplanePath: string): Promise<LightTable> {
  if (lightTables?.xplanePath !== xplanePath) {
    lightTables = { xplanePath, table: await readLightTable(xplanePath) };
  }
  return lightTables.table;
}

const facades = new Map<string, FacadeBuilding | null>();
const objects = new Map<string, Obj8Model | null>();

async function facadeAt(file: string): Promise<FacadeBuilding | null> {
  const known = facades.get(file);
  if (known !== undefined) return known;
  const text = await readText(file);
  const facade = text === null ? null : parseFacadeBuilding(text);
  facades.set(file, facade);
  return facade;
}

const stripFacades = new Map<string, StripFacade | null>();

async function stripFacadeAt(file: string): Promise<StripFacade | null> {
  const known = stripFacades.get(file);
  if (known !== undefined) return known;
  const text = await readText(file);
  const facade = text === null ? null : parseFacadeStrips(text);
  stripFacades.set(file, facade);
  return facade;
}

async function objectAt(file: string): Promise<Obj8Model | null> {
  const known = objects.get(file);
  if (known !== undefined) return known;
  const text = await readText(file);
  let model: Obj8Model | null;
  try {
    model = text === null ? null : parseObj8(text, { ...MAP_VIEW });
  } catch {
    model = null;
  }
  objects.set(file, model);
  return model;
}

/** Whether each object file names a SAM dataref, found when it is first read. */
const movedBySam = new Map<string, boolean>();

/**
 * An object as it stands on the airport: as it is, or, for a jet bridge the SAM plugin moves,
 * parked as its pack says (`park`) in place of folded away.
 */
async function placedObjectAt(file: string, park: SamPark | null): Promise<Obj8Model | null> {
  if (movedBySam.get(file) === false) return objectAt(file);
  const text = await readText(file);
  const values = text === null ? {} : samPose(text, park);
  movedBySam.set(file, text !== null && text.includes('sam/jetway/'));
  if (text === null || Object.keys(values).length === 0) return objectAt(file);
  try {
    return parseObj8(text, { values, ...MAP_VIEW });
  } catch {
    return null;
  }
}

/** An object with its moving parts set as asked: read afresh, since each jet bridge is parked its own way. */
async function posedObjectAt(
  file: string,
  values: Record<string, number>,
  close: boolean
): Promise<Obj8Model | null> {
  const text = await readText(file);
  try {
    return text === null ? null : parseObj8(text, { values, ...(close ? CLOSE_VIEW : MAP_VIEW) });
  } catch {
    return null;
  }
}

/**
 * The airport's buildings as one scene. Null when the airport has none this can build.
 */
export async function loadAirportScene(
  request: AirportBuildingsRequest
): Promise<AirportScene | null> {
  // Lamps and city buildings come from X-Plane's other libraries, so textures are looked for
  // anywhere under its default scenery.
  const metersPerDegLon = METERS_PER_DEG_LAT * Math.cos(toRadians(request.latitude));
  const east = (longitude: Degrees): Meters => (longitude - request.longitude) * metersPerDegLon;
  const south = (latitude: Degrees): Meters => -(latitude - request.latitude) * METERS_PER_DEG_LAT;
  const packDir = request.pack
    ? path.join(request.xplanePath, CUSTOM_SCENERY, path.basename(request.pack))
    : null;
  const library = packDir
    ? await sceneryLibrary(request.xplanePath)
    : await airportLibrary(request.xplanePath);
  // An add-on airport names its own pieces by their path in its folder, and shared ones by
  // library path as X-Plane's airports do.
  const own = new Map<string, string | undefined>();
  // X-Plane's own airports do the same for the few that have models made for them (Innsbruck's
  // terminal, Seattle's): those sit in the Global Airports folder beside the tiles.
  const ownDir = packDir ?? path.join(request.xplanePath, path.dirname(GLOBAL_AIRPORTS));
  const fileOf = async (name: string): Promise<string | undefined> => {
    if (name === '') return library.get(name);
    const shared = packDir ? undefined : library.get(name);
    if (shared) return shared;
    if (!own.has(name)) {
      const local = path.join(ownDir, name.replace(/\\/g, '/'));
      const there = await fs.promises.stat(local).then(
        (found) => found.isFile(),
        () => false
      );
      own.set(name, there && isInside(ownDir, local) ? local : library.get(name));
    }
    return own.get(name);
  };
  const files = library;
  /**
   * X-Plane's airports mark each piece with its airport. Add-on tiles seldom do, and a pack's
   * tile holds little else, so there a piece counts when it stands within reach of the airport.
   */
  const ofAirport = (tagged: string | null, longitude: Degrees, latitude: Degrees): boolean => {
    if (tagged !== null || !packDir) return tagged === request.icao;
    return Math.hypot(east(longitude), south(latitude)) <= PACK_REACH_M;
  };
  // Textures sit beside their object: under X-Plane's default scenery or in the pack.
  const root = request.xplanePath;
  const store: TextureStore = createTextureStore(root, [root], root, MAP_TEXTURE_PX);

  const groups = new Map<string, Gathered>();
  const gather = (
    texture: string | null,
    lit: string | null,
    doubleSided: boolean,
    cutoff: number | null,
    soup: { positions: ArrayLike<number>; normals: ArrayLike<number>; uvs: ArrayLike<number> },
    /** The middle of the building these are part of; null when each corner follows the ground. */
    anchor: readonly [Meters, Meters] | null,
    /** The middle of the square of ground they are drawn near; null for what is always drawn. */
    around: readonly [Meters, Meters] | null = null
  ) => {
    if (soup.positions.length === 0) return;
    const key = `${texture ?? ''}|${lit ?? ''}|${doubleSided ? 2 : 1}|${cutoff ?? 'blend'}|${around?.join() ?? ''}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        texture,
        lit,
        doubleSided,
        cutoff,
        positions: [],
        normals: [],
        uvs: [],
        anchors: [],
        around,
      };
      groups.set(key, group);
    }
    group.positions.push(Float32Array.from(soup.positions));
    group.normals.push(Float32Array.from(soup.normals));
    group.uvs.push(Float32Array.from(soup.uvs));
    const corners = Math.floor(soup.positions.length / 3);
    const anchors = new Float32Array(corners * 2);
    for (let i = 0; i < corners; i++) {
      anchors[2 * i] = anchor ? anchor[0] : (soup.positions[3 * i] ?? 0);
      anchors[2 * i + 1] = anchor ? anchor[1] : (soup.positions[3 * i + 2] ?? 0);
    }
    group.anchors.push(anchors);
  };

  let skipped = 0;

  /** Each object with its places, by its file and how its moving parts are set. */
  const placed = new Map<
    string,
    {
      file: string;
      pose: Record<string, number> | undefined;
      park: SamPark | null;
      places: number[];
      anchors: number[];
      close: boolean;
      nearM: Meters | null;
      sockLift: number | null;
    }
  >();
  // The jet bridges a plugin moves, where the pack's own file says they stand.
  const samJetways: { x: Meters; z: Meters; park: SamPark }[] = [];
  for (const name of packDir ? SAM_FILES : []) {
    const xml = await readText(path.join(packDir ?? '', name));
    if (xml === null) continue;
    for (const jetway of parseSamJetways(xml)) {
      samJetways.push({
        x: east(jetway.longitude),
        z: south(jetway.latitude),
        park: sharedSamPark(jetway),
      });
    }
    break;
  }
  /** The parked pose the pack gives the jet bridge standing here; null when it lists none. */
  const samParkAt = (x: Meters, z: Meters): SamPark | null => {
    let best: SamPark | null = null;
    let bestGap = SAM_MATCH_M;
    for (const jetway of samJetways) {
      const gap = Math.hypot(jetway.x - x, jetway.z - z);
      if (gap <= bestGap) {
        best = jetway.park;
        bestGap = gap;
      }
    }
    return best;
  };
  const placeObject = (
    file: string,
    x: Meters,
    y: Meters,
    z: Meters,
    heading: Degrees,
    pose?: Record<string, number>,
    /** The building that carries it; itself when it stands on the ground. */
    anchor: readonly [Meters, Meters] = [x, z],
    as: { close?: boolean; nearM?: Meters; sockLift?: number } = {}
  ): void => {
    const park = samJetways.length > 0 && !as.close ? samParkAt(x, z) : null;
    const kind = `${as.close ? 'c' : ''}${as.nearM ?? ''}`;
    const key =
      pose || park ? `${file}|${kind}|${JSON.stringify(pose ?? park)}` : `${file}|${kind}`;
    let entry = placed.get(key);
    if (!entry) {
      entry = {
        file,
        pose,
        park,
        places: [],
        anchors: [],
        close: as.close ?? false,
        nearM: as.nearM ?? null,
        sockLift: as.sockLift ?? null,
      };
      placed.set(key, entry);
    }
    entry.places.push(x, y, z, heading);
    entry.anchors.push(anchor[0], anchor[1]);
  };

  let roofs = 0;
  const addTile = async (placements: DsfPlacements): Promise<void> => {
    for (const polygon of placements.polygons) {
      const start = polygon.windings[0]?.[0];
      if (!ofAirport(polygon.airport, start?.[0] ?? NaN, start?.[1] ?? NaN)) continue;
      const name = placements.polygonNames[polygon.definition] ?? '';
      // By its name first, so that nothing else is read; its height is known once it is.
      const fence = isFenceFacade(name);
      if (!fence && !isSceneFacade(name, Infinity)) continue;
      const file = await fileOf(name);
      const facade = file ? await facadeAt(file) : null;
      // An airport may ask for less than the facade's lowest floor (0 is common in add-on
      // airports) and X-Plane builds that floor: what counts is how tall it then stands.
      const standsM = facade ? builtHeight(facade, polygon.param) : polygon.param;
      if (!fence && !isSceneFacade(name, standsM)) continue;
      const strips = file && !facade ? await stripFacadeAt(file) : null;
      const kind = facade ?? strips;
      const corners = polygon.windings[0] ?? [];
      if (!file || !kind || corners.length < (kind.ring ? 3 : 2)) {
        skipped++;
        continue;
      }
      // A corner's third number is its wall when the corner has three or five.
      const hasWall = corners[0]?.length === 3 || corners[0]?.length === 5;
      const outline = corners.map((c): [Meters, Meters] => [east(c[0] ?? 0), south(c[1] ?? 0)]);
      const wallChoice = corners.map((c) => (hasWall ? Math.round(c[2] ?? 0) : null));
      // A building stands whole at the ground under its middle; a fence follows the ground.
      const middle: [Meters, Meters] | null = kind.ring
        ? [
            outline.reduce((sum, corner) => sum + corner[0], 0) / outline.length,
            outline.reduce((sum, corner) => sum + corner[1], 0) / outline.length,
          ]
        : null;
      const built = facade
        ? buildFacade(facade, outline, wallChoice, polygon.param)
        : {
            ...buildStripFacade(kind as StripFacade, outline, wallChoice, polygon.param),
            attached: [],
          };
      // Neighbouring pieces of one terminal put their roofs at the same height where they
      // overlap, and two surfaces at one depth flicker: each roof sits a little apart.
      const lift = (roofs++ % ROOF_STEPS) * ROOF_STEP_M;
      for (let i = 1; i < built.roof.positions.length; i += 3) {
        built.roof.positions[i] = (built.roof.positions[i] ?? 0) + lift;
      }
      const dir = path.dirname(file);
      // A heavy fence goes with the square of ground it starts in.
      let around: [Meters, Meters] | null = null;
      if (fence) {
        let lengthM = 0;
        outline.forEach((corner, i) => {
          const before = outline[i - 1];
          if (before) lengthM += Math.hypot(corner[0] - before[0], corner[1] - before[1]);
        });
        const count = (built.walls.positions.length + built.roof.positions.length) / 9;
        const first = outline[0];
        if (first && count > HEAVY_FENCE_TRIANGLES_PER_M * lengthM) {
          around = [
            (Math.floor(first[0] / FENCE_SQUARE_M) + 0.5) * FENCE_SQUARE_M,
            (Math.floor(first[1] / FENCE_SQUARE_M) + 0.5) * FENCE_SQUARE_M,
          ];
        }
      }
      gather(
        await store.load(dir, kind.wallTexture),
        await store.load(dir, kind.wallLit),
        // A fence is seen from both sides.
        fence,
        null,
        built.walls,
        middle,
        around
      );
      gather(
        await store.load(dir, kind.roofTexture ?? kind.wallTexture),
        null,
        false,
        null,
        built.roof satisfies TriangleSoup,
        middle,
        around
      );
      for (const held of built.attached) {
        // A facade names its own objects by file and shared ones (a floodlight) by library path.
        const shared = held.object.startsWith('lib/');
        if (shared && !maySceneObject(held.object)) continue;
        const heldFile = shared ? files.get(held.object) : path.join(dir, held.object);
        if (heldFile?.toLowerCase().endsWith('.obj')) {
          placeObject(
            heldFile,
            held.x,
            held.y,
            held.z,
            held.heading,
            undefined,
            middle ?? undefined,
            // What stands along a fence (a pole, a sign, a small floodlight) is seen from close by.
            fence ? { nearM: PARKED_WITHIN_M } : {}
          );
        }
      }
    }
    for (const object of placements.objects) {
      if (!ofAirport(object.airport, object.longitude, object.latitude)) continue;
      const name = placements.objectNames[object.definition] ?? '';
      let parked = isParkedObject(name);
      if (!parked && !maySceneObject(name)) continue;
      const file = await fileOf(name);
      if (!file) continue;
      if (!parked) {
        const footprint = await footprintOf(file, files);
        if (!footprint) continue;
        // What is too small to be seen from afar (a barrier, a stack of goods, a dumpster) is
        // drawn from close by, with what is parked.
        parked = !isSceneSized(ringArea(footprint.hull), footprint.heightM);
      }
      const as = parked ? { nearM: PARKED_WITHIN_M } : {};
      const x = east(object.longitude);
      const z = south(object.latitude);
      if (!file.toLowerCase().endsWith('.agp')) {
        placeObject(file, x, 0, z, object.heading, undefined, undefined, as);
        continue;
      }
      const text = await readText(file);
      for (const inner of text ? parseAgp(text) : []) {
        const innerFile = inner.object.startsWith('lib/')
          ? files.get(inner.object)
          : path.join(path.dirname(file), inner.object);
        if (!innerFile || !innerFile.toLowerCase().endsWith('.obj')) continue;
        const [dx, dz] = turn(inner.x, inner.z, object.heading);
        placeObject(
          innerFile,
          x + dx,
          inner.height,
          z + dz,
          object.heading + inner.heading,
          undefined,
          [x, z],
          as
        );
      }
    }
  };

  for (const tile of buildingTiles(request.latitude, request.longitude)) {
    const folder = tileFolder(tile);
    if (!folder) continue;
    const placements = await tilePlacements(
      packDir
        ? path.join(packDir, 'Earth nav data', folder, `${tile}.dsf`)
        : path.join(request.xplanePath, GLOBAL_AIRPORTS, folder, `${tile}.dsf`)
    );
    if (placements) await addTile(placements);
  }
  for (const jetway of request.jetways ?? []) {
    placeObject(
      path.join(request.xplanePath, AIRPORT_LIBRARY, JETWAY_MODEL_DIR, jetwayModelFile(jetway)),
      east(jetway.longitude),
      0,
      south(jetway.latitude),
      jetway.heading,
      sharedPose(jetwayPose(jetway))
    );
  }
  for (const item of request.fieldObjects ?? []) {
    const file = path.join(
      request.xplanePath,
      DEFAULT_SCENERY,
      FIELD_MODEL_DIR,
      fieldObjectFile(item.kind)
    );
    const x = east(item.longitude);
    const z = south(item.latitude);
    if (!isWindsock(item.kind)) {
      placeObject(file, x, 0, z, item.heading, undefined, undefined, {
        close: true,
        ...(isNearOnly(item.kind) ? { nearM: PARKED_WITHIN_M } : {}),
      });
      continue;
    }
    // A windsock is kept once for each lift of its sock: the map shows the one for the wind.
    WINDSOCK_LIFTS.forEach((lift, sockLift) => {
      placeObject(file, x, 0, z, 0, { [WINDSOCK_LIFT_DATAREF]: lift }, undefined, {
        close: true,
        sockLift,
      });
    });
  }
  const objects: SceneObject[] = [];
  const lightTable = await lightTableOf(request.xplanePath);
  let triangles = 0;
  for (const entry of placed.values()) {
    const read = entry.pose
      ? await posedObjectAt(entry.file, entry.pose, entry.close)
      : entry.close
        ? await posedObjectAt(entry.file, {}, true)
        : await placedObjectAt(entry.file, entry.park);
    let meshes = read?.meshes.filter((mesh) => !mesh.draped && mesh.positions.length > 0) ?? [];
    // What is parked is shown from close by only, and then without what it adds closer still.
    if (entry.nearM !== null && meshes.some((mesh) => mesh.withinM === null)) {
      meshes = meshes.filter((mesh) => mesh.withinM === null);
    }
    if (!read || meshes.length === 0) {
      if (!read) skipped += entry.places.length / 4;
      continue;
    }
    const texture = await store.load(path.dirname(entry.file), read.header.texture);
    const lit = await store.load(path.dirname(entry.file), read.header.lit?.file ?? null);
    // A surface the object lays just in front of another is drawn apart from the rest.
    const raisedIn = raisedFaces(meshes.map((mesh) => mesh.positions));
    const pieces: ScenePiece[] = [];
    meshes.forEach((mesh, i) => {
      const flags = raisedIn[i] ?? new Uint8Array(0);
      if (mesh.polygonOffset > 0) flags.fill(1);
      for (const raised of [false, true]) {
        const part = cut(mesh, flags, raised ? 1 : 0);
        if (!part) continue;
        pieces.push({
          ...compactGeometry(part.positions, part.normals, part.uvs),
          texture,
          lit,
          doubleSided: mesh.doubleSided,
          cutoff: mesh.blend.cutoff,
          withinM: mesh.withinM,
          raised,
          around: null,
        });
      }
    });
    objects.push({
      pieces,
      places: Float32Array.from(entry.places),
      anchors: Float32Array.from(entry.anchors),
      // A parked cart's lamps are not lit, and a windsock's one lamp is kept with its first lift.
      lamps:
        entry.nearM !== null || (entry.sockLift ?? 0) > 0
          ? new Float32Array(0)
          : lampsOf(read, lightTable),
      nearM: entry.nearM,
      sockLift: entry.sockLift,
    });
    const each = meshes.reduce((sum, mesh) => sum + mesh.positions.length / 9, 0);
    // Of a windsock's lifts one is drawn at a time.
    if (entry.nearM === null && (entry.sockLift ?? 0) === 0) {
      triangles += (each * entry.places.length) / 4;
    }
  }
  if (groups.size === 0 && objects.length === 0) return null;

  let wallTriangles = 0;
  const walls: ScenePiece[] = [...groups.values()].map((group) => {
    const positions = joined(group.positions);
    if (!group.around) wallTriangles += positions.length / 9;
    return {
      ...compactGeometry(
        positions,
        joined(group.normals),
        joined(group.uvs),
        joined(group.anchors)
      ),
      texture: group.texture,
      lit: group.lit,
      doubleSided: group.doubleSided,
      cutoff: group.cutoff,
      withinM: group.around ? FENCE_WITHIN_M : null,
      raised: false,
      around: group.around,
    };
  });
  triangles += wallTriangles;
  const texturesCut = fitTextures(store.textures);
  return {
    origin: { latitude: request.latitude, longitude: request.longitude },
    textures: store.textures,
    walls,
    objects,
    triangles,
    skipped,
    texturesCut,
  };
}
