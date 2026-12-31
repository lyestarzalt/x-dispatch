import { Matrix3, Matrix4, Vector3 } from 'three';
import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Meters } from '@/types/units';

/** One channel of a texture file, relative to the OBJ's folder. */
export interface Obj8Channel {
  file: string;
  channel: 'r' | 'g' | 'b' | 'a';
}

/**
 * The textures of a surface. An object names them one of two ways. The older: `TEXTURE_NORMAL`,
 * one file with the normal's X and Y in red and green, gloss in alpha, and metalness in blue
 * when the object says `NORMAL_METALNESS`. X-Plane 12's: `TEXTURE_MAP normal` (X and Y in red and
 * green), and `TEXTURE_MAP material_gloss` (the material in red, gloss in green) or
 * `TEXTURE_MAP gloss` (gloss in red). The specification calls red "material-dependent"; it is
 * read as metalness only where the object says `NORMAL_METALNESS`.
 */
export interface Obj8Surface {
  /** Albedo. */
  texture: string | null;
  /** The normal's X and Y in red and green; Z is rebuilt. */
  normal: string | null;
  gloss: Obj8Channel | null;
  metalness: Obj8Channel | null;
}

/** What an OBJ8 file says about its own material. */
export interface Obj8Header extends Obj8Surface {
  glass: boolean;
  /**
   * The textures of the triangles draped on the ground (`TEXTURE_DRAPED`); null when the object
   * names none, and they take the object's own.
   */
  draped: Obj8Surface | null;
  /**
   * The night texture (`TEXTURE_LIT`): what the surface gives off by itself, such as a lit
   * window or a lamp's face. `nits` is the luminance of its white (`GLOBAL_luminance`); null
   * when the object does not say, and the specification gives no figure to fall back on.
   */
  lit: { file: string; nits: number | null } | null;
}

/**
 * What becomes of a texture's alpha. X-Plane blends unless told otherwise: a pixel shows through
 * by as much as its alpha leaves. `GLOBAL_no_blend` and `ATTR_no_blend` cut instead, every pixel
 * either there or not, at the alpha given (a half when none is). The `shadow_blend` pair blends
 * the picture and cuts the shadow.
 */
export interface Obj8Blend {
  /** The alpha under which a pixel is not drawn; null where the surface is blended. */
  cutoff: number | null;
  /** The alpha under which a pixel casts no shadow; null where the object gives none. */
  shadowCutoff: number | null;
}

const BLENDED: Obj8Blend = { cutoff: null, shadowCutoff: null };
/** The cutoff of an `ATTR_no_blend` line that gives none. */
const HALF_ALPHA = 0.5;

/**
 * `ATTR_light_level`: how bright the night texture is on these triangles, in place of X-Plane's
 * own choice (full by night, none by day). `ratio` is where the dataref stands between the two
 * values given, 0 to 1, in the pose this reader reads (see `POWERED`); `nits` the luminance at 1,
 * null when the line gives none.
 */
export interface Obj8LightLevel {
  ratio: number;
  nits: number | null;
}

/** Triangles of one OBJ8 in a fixed pose, ready for a GPU buffer. Positions in metres. */
export interface Obj8Mesh {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /** Drawn from both sides (`ATTR_no_cull`). */
  doubleSided: boolean;
  /**
   * Laid on the ground (`ATTR_draped`): X-Plane draws these before every object, so a floor at
   * the same height covers them.
   */
  draped: boolean;
  /** `ATTR_poly_os`: above 0, drawn over whatever lies at the same depth. */
  polygonOffset: number;
  /** Null where X-Plane itself decides how bright the night texture is. */
  lightLevel: Obj8LightLevel | null;
  blend: Obj8Blend;
  /**
   * How near the object must be for this to be drawn, where it is detail the object adds up
   * close (see `Obj8Pose.wholeWhenLayered`); null for what is drawn at every distance.
   */
  withinM: Meters | null;
  /**
   * The corners that ride on a landing gear's strut (its wheel and lower leg), as ranges of
   * corner numbers, each with X-Plane's number for the gear.
   */
  gearRanges: { gear: number; start: number; end: number }[];
  /**
   * The corners of each part that moves (see `Obj8Pose.moving`), as ranges of corner numbers
   * with the part's place in `Obj8Model.parts`. They come after every corner that stays put.
   */
  partRanges: { part: number; start: number; end: number }[];
}

/** The pose asked of the parts that X-Plane moves. */
export interface Obj8Pose {
  /** How far each landing gear's strut is pushed in, by X-Plane's gear number; 0 when left out. */
  strutCompression?: Meters[];
  /** Values for datarefs by name, in place of the ones the pose has by itself (`restValue`). */
  values?: Record<string, number>;
  /**
   * The datarefs whose animations are kept as animations: what they carry is read in the pose
   * all the same, and listed as a part with the chain that moves it (`Obj8Model.parts`).
   */
  moving?: (dataref: string) => boolean;
  /**
   * How far off the object is seen from. An object may hold itself several times over, each
   * for a range of distance (`ATTR_LOD`); left out, the nearest is read. Given, the ranges that
   * hold this distance are read, or the farthest-reaching ones when it lies beyond them all.
   */
  seenFromM?: Meters;
  /**
   * With `seenFromM`: an object whose ranges all start at 0 is read whole. Such an object has
   * no lighter version for far off, it only adds parts as it comes nearer (a jet bridge's
   * rotunda keeps half its shell for under 500 m), and a map is looked at from close by too.
   * Each mesh says how near it is drawn from (`Obj8Mesh.withinM`), for the caller to show it by.
   */
  wholeWhenLayered?: boolean;
}

/**
 * One step of what carries a moving part, from the object down to the part: a transform that
 * never changes, or one a dataref drives. `keys` pair a dataref value with a place or an angle
 * in degrees; `held` keeps the first and last key beyond their values (a keyframe table), where
 * the two-value forms run on past them. `loop` above 0 wraps the dataref by that much.
 */
export type Obj8Motion =
  | { kind: 'fixed'; matrix: number[] }
  | {
      kind: 'move';
      dataref: string;
      keys: [number, [number, number, number]][];
      held: boolean;
      loop: number;
    }
  | {
      kind: 'turn';
      dataref: string;
      axis: [number, number, number];
      keys: [number, number][];
      held: boolean;
      loop: number;
    };

/** A part of the object that moves: what carries it, and where that put it in the pose read. */
export interface Obj8MovingPart {
  chain: Obj8Motion[];
  /** The chain's transform in the pose read, 16 numbers column by column. */
  rest: number[];
}

/**
 * A `LIGHT_PARAM` or `LIGHT_NAMED` line: a light from `lights.txt`, with the values its
 * definition asks for (none for a named light).
 */
export interface Obj8Light {
  /** Its name in X-Plane's `lights.txt`. */
  name: string;
  /**
   * Metres, in the object's space, where the animations around the light carry it. A light is
   * listed when it shows with the battery and the light switches on.
   */
  position: [number, number, number];
  params: string[];
  /** Those animations, for turning a direction the values give. */
  orientation: Matrix4;
  /** The moving part that carries the light (its place in `Obj8Model.parts`), if one does. */
  part: number | null;
  /**
   * Set for a light X-Plane keeps turning (an airport beacon's lamps): a point on the axis it
   * turns about and the axis, in the object's space.
   */
  spin: { pivot: [number, number, number]; axis: [number, number, number] } | null;
}

/** The dataref that turns an airport beacon's head, round and round for as long as it is dark. */
const BEACON_TURNS = 'sim/graphics/animation/airport_beacon_rotation';

export interface Obj8Model {
  header: Obj8Header;
  lights: Obj8Light[];
  /** The parts that move, when the pose asks for them (`Obj8Pose.moving`); none otherwise. */
  parts: Obj8MovingPart[];
  /**
   * One for each way of drawing the object uses: single or double sided, draped or not, and
   * each polygon offset.
   */
  meshes: Obj8Mesh[];
  /**
   * The directives this reader has never heard of, each once. Empty for every object in X-Plane
   * 12.4's own folders that follows the specification; anything here is a newer directive or a
   * misspelt one, and is worth a look.
   */
  unread: string[];
  /** The most each gear's strut compresses in this object's animations, by gear number. */
  gearTravel: Meters[];
}

/**
 * The pose is the one X-Plane shows with every dataref at 0, except the landing gear, which is
 * down: aircraft that key their gear on a deploy ratio are retracted at 0. Only the deploy
 * ratios are set (`gear/deploy_ratio`, `acf_gear_deploy`, the older `movingparts/gear1def`), and
 * the handle that commands them. Strut compression (`gear/tire_vertical_deflection_mtr`, the
 * older `parts/tire_vrt_def_veh`) is a length in metres, taken from the pose and 0 without one.
 */
const GEAR_DOWN = /gear.*deploy|gear\d*def\b|gear_handle_down/i;
const STRUT_COMPRESSION = /tire_vertical_deflection_mtr|tire_vrt_def_veh/;

/** The gear whose strut compression a dataref reads, or null for any other dataref. */
function strutGear(name: string | undefined): number | null {
  if (!name || !STRUT_COMPRESSION.test(name)) return null;
  return Number(/\[(\d+)\]/.exec(name)?.[1] ?? 0);
}

/** The short forms (`ANIM_trans` with 6 numbers, `ANIM_rotate` with 5) have no range: a fixed transform. */
function interpolate(v1: number, v2: number, a: number, b: number, x: number): number {
  if (v1 === v2 || Number.isNaN(v1) || Number.isNaN(v2) || Number.isNaN(b)) return a;
  return a + ((b - a) * (x - v1)) / (v2 - v1);
}

/**
 * Value of a keyframe table at `x`, held at both ends. A table may list its keys from the
 * lowest dataref value up or from the highest down (the A330's struts do the latter).
 */
function keyed<T extends number | number[]>(listed: [number, T][], x: number): T | null {
  const last = listed[listed.length - 1];
  const keys = last && (listed[0]?.[0] ?? 0) > last[0] ? [...listed].reverse() : listed;
  const first = keys[0];
  if (!first) return null;
  if (x <= first[0]) return first[1];
  for (let i = 1; i < keys.length; i++) {
    const [v1, a] = keys[i - 1] as [number, T];
    const [v2, b] = keys[i] as [number, T];
    if (x > v2) continue;
    const f = v2 === v1 ? 0 : (x - v1) / (v2 - v1);
    if (Array.isArray(a) && Array.isArray(b)) {
      return a.map((ai, k) => ai + ((b[k] ?? ai) - ai) * f) as T;
    }
    return ((a as number) + ((b as number) - (a as number)) * f) as T;
  }
  return (keys[keys.length - 1] as [number, T])[1];
}

/** The largest dataref value a keyframe table is keyed on. */
function mostKeyed(keys: [number, unknown][]): number {
  return Math.max(0, ...keys.map(([value]) => value));
}

/**
 * The datarefs that are 1 where a light is concerned: the lights are read with the battery and
 * their switches on. An aircraft's own (plugin) switches are not known and stay at 0.
 */
const POWERED = /^sim\/cockpit2?\/(electrical\/battery_on|switches\/\w*(light|beacon)\w*_on)/;

/**
 * The directives read and deliberately not acted on, each with why. Anything that is neither
 * here nor handled by `parseObj8` lands in `Obj8Model.unread`. "not drawn" marks the ones that
 * change the picture in X-Plane and do not change it here yet.
 */
export const OBJ8_LEFT_OUT: Record<string, string> = {
  // Tables and structure.
  POINT_COUNTS: 'placement: table sizes, the tables are read as they come',
  VLINE: 'not drawn: line vertices',
  VLIGHT: 'not drawn: deprecated coloured lights',
  LINES: 'not drawn: lines',
  LIGHTS: 'not drawn: deprecated coloured lights',
  LIGHT_CUSTOM: 'not drawn: a light textured from the object',
  LIGHT_SPILL_CUSTOM: 'not drawn: a spill light with its own figures',
  TRIS_break: 'placement: a batching hint',
  // Lighting and material state.
  TEXTURE_DRAPED_LIT: 'not drawn: the night texture of draped triangles',
  TEXTURE_MODULATOR: 'not drawn: detail texture',
  TEXTURE_CONTROL: 'not drawn: detail texture',
  TEXTURE_TERRAIN: 'not drawn: detail texture',
  DECAL_LIB: 'not drawn: detail decals',
  DECAL_PARAMS: 'not drawn: detail decals',
  NORMAL_DECAL_PARAMS: 'not drawn: detail decals',
  NORMAL_TRANSLUCENCY: 'not drawn: light through thin surfaces',
  SUPER_ROUGHNESS: 'not drawn: roughness scale',
  DITHER_ALPHA: 'not drawn: dithered transparency',
  SNOW_ALBEDO_LUMA: 'not drawn: snow cover',
  GLOBAL_specular: 'not drawn: gloss is always read at full strength, as X-Plane 12 objects set it',
  SPECULAR: 'not drawn: the same for draped triangles',
  ATTR_shiny_rat: 'not drawn: gloss is always read at full strength',
  GLOBAL_tint: 'not drawn: variation between copies of one object',
  GLOBAL_no_shadow: 'not drawn: every object casts a shadow',
  ATTR_shadow: 'not drawn: every object casts a shadow',
  ATTR_no_shadow: 'not drawn: every object casts a shadow',
  ATTR_shade_flat: 'not drawn: deprecated flat shading',
  ATTR_shade_smooth: 'not drawn: the default shading',
  ATTR_diffuse_rgb: 'not drawn: deprecated material colour',
  ATTR_emission_rgb: 'not drawn: deprecated material colour',
  ATTR_ambient_rgb: 'not drawn: deprecated and ignored by X-Plane',
  ATTR_specular_rgb: 'not drawn: deprecated and ignored by X-Plane',
  ATTR_reset: 'not drawn: resets the deprecated material colours',
  ATTR_no_depth: 'not drawn: depth test off',
  ATTR_depth: 'not drawn: the default depth test',
  EMITTER: 'not drawn: particles',
  PARTICLE_SYSTEM: 'not drawn: particles',
  smoke_black: 'not drawn: deprecated smoke',
  smoke_white: 'not drawn: deprecated smoke',
  RAIN_scale: 'not drawn: rain on glass',
  RAIN_friction: 'not drawn: rain on glass',
  THERMAL_texture: 'not drawn: ice on glass',
  THERMAL_source: 'not drawn: ice on glass',
  THERMAL_source2: 'not drawn: ice on glass',
  WIPER_texture: 'not drawn: wipers on glass',
  WIPER_param: 'not drawn: wipers on glass',
  WEATHER: 'not drawn: rain and snow on the surface',
  WEATHER_TRANSPARENT: 'not drawn: rain and snow on the surface',
  // The cockpit: the preview shows the aircraft from outside, with its panel dark.
  COCKPIT_REGION: 'cockpit: panel texture',
  GLOBAL_cockpit_lit: 'cockpit: panel texture',
  ATTR_cockpit: 'cockpit: panel texture',
  ATTR_cockpit_region: 'cockpit: panel texture',
  ATTR_cockpit_lit_only: 'cockpit: panel texture',
  ATTR_cockpit_device: 'cockpit: avionics screen',
  ATTR_no_cockpit: 'cockpit: panel texture',
  ATTR_hud_glass: 'cockpit: head-up display',
  ATTR_hud_reset: 'cockpit: head-up display',
  ATTR_axis_detented: 'cockpit: click handling',
  ATTR_axis_detent_range: 'cockpit: click handling',
  MAGNET: 'cockpit: where a tablet mounts in VR',
  ATTACHMENT: 'cockpit: where a VR controller holds things',
  ATTR_cockpit_hud: 'cockpit: head-up display',
  // Physics and the camera.
  ATTR_hard: 'physics: collision surface',
  ATTR_hard_deck: 'physics: collision surface',
  ATTR_no_hard: 'physics: collision surface',
  ATTR_solid_camera: 'physics: camera collision',
  ATTR_no_solid_camera: 'physics: camera collision',
  ATTR_landing_gear: 'physics: gear geometry for the flight model',
  slung_load_weight: 'physics: weight as a slung load',
  // How X-Plane places and orders the object in its scenery.
  ATTR_layer_group: 'placement: drawing order among scenery',
  ATTR_layer_group_draped: 'placement: drawing order among scenery',
  ATTR_LOD_draped: 'placement: how far draped triangles are drawn',
  SLOPE_LIMIT: 'placement: the slopes the object accepts',
  TILTED: 'placement: follows the slope of the ground',
  REQUIRE_WET: 'placement: over water only',
  REQUIRE_DRY: 'placement: over land only',
  LOAD_CENTER: 'placement: texture paging',
  EXPORT: 'placement: library path',
  DEBUG: 'placement: a note for the exporter',
};

/** Every manipulator, present and future, is click handling in the cockpit. */
const MANIPULATOR = /^ATTR_manip_/;
/** The file's first three lines: line endings, version, `OBJ`. */
const PREAMBLE = /^(I|A|OBJ|\d+)$/;

/** The rendering settings an `IF` line may test. X-Plane 12 has all of them on. */
const CONDITIONS = new Set(['GLOBAL_LIGHTING', 'GLOBAL_SHADOWS', 'SCENERY_SHADOWS', 'VERSION10']);

/** Whether `IF <var>` or `IF NOT <var>` holds, from the words after `IF`. */
function conditionHolds(words: string[]): boolean {
  const negated = words[0] === 'NOT';
  return CONDITIONS.has(words[negated ? 1 : 0] ?? '') !== negated;
}

interface Draw {
  offset: number;
  count: number;
  matrix: Matrix4;
  doubleSided: boolean;
  draped: boolean;
  polygonOffset: number;
  lightLevel: Obj8LightLevel | null;
  blend: Obj8Blend;
  /** The gear whose strut this draw rides on, if any. */
  gear: number | null;
  /** The moving part this draw belongs to, if any. */
  part: number | null;
  /** See `Obj8Mesh.withinM`. */
  withinM: Meters | null;
}

/** What is done with one of an object's distance ranges. */
interface LodChoice {
  read: boolean;
  /** See `Obj8Mesh.withinM`. */
  withinM: Meters | null;
}

/**
 * Which of an object's distance ranges are read: those starting at 0 when no distance is
 * given; else those holding the distance, or, beyond them all, those that reach farthest.
 */
function lodChoice(
  text: string,
  seenFromM: Meters | undefined,
  wholeWhenLayered = false
): (near: number, far: number) => LodChoice {
  const always = (read: boolean): LodChoice => ({ read, withinM: null });
  if (seenFromM === undefined) return (near) => always(near === 0);
  const ranges = [...text.matchAll(/^[ \t]*ATTR_LOD[ \t]+(\S+)[ \t]+(\S+)/gm)].map(
    (found) => [Number(found[1]), Number(found[2])] as const
  );
  if (wholeWhenLayered && ranges.length > 1 && ranges.every(([near]) => near === 0)) {
    // What reaches farthest is the object itself; the rest is detail for up close.
    const reach = Math.max(...ranges.map(([, far]) => far));
    return (_near, far) => ({ read: true, withinM: far < reach ? far : null });
  }
  if (ranges.some(([near, far]) => near <= seenFromM && seenFromM < far)) {
    return (near, far) => always(near <= seenFromM && seenFromM < far);
  }
  const farthest = Math.max(...ranges.map(([, far]) => far));
  return (_near, far) => always(far === farthest);
}

/** The value a dataref has in the pose this reader reads by itself: gear down, all else at 0. */
export function restValue(dataref: string): number {
  return GEAR_DOWN.test(dataref) ? 1 : 0;
}

/** A dataref's value as a looping animation reads it: the remainder, never negative. */
function looped(value: number, loop: number): number {
  return loop > 0 ? value - Math.floor(value / loop) * loop : value;
}

/** The transform one step of a chain gives with its dataref at `value`. */
function motionMatrix(motion: Obj8Motion, valueOf: (dataref: string) => number): Matrix4 {
  if (motion.kind === 'fixed') return new Matrix4().fromArray(motion.matrix);
  const x = looped(valueOf(motion.dataref), motion.loop);
  if (motion.kind === 'move') {
    const [first, last] = [motion.keys[0], motion.keys[motion.keys.length - 1]];
    const at = motion.held
      ? keyed(motion.keys, x)
      : first && last
        ? first[1].map((a, k) => interpolate(first[0], last[0], a, last[1][k] ?? a, x))
        : null;
    return new Matrix4().makeTranslation(at?.[0] ?? 0, at?.[1] ?? 0, at?.[2] ?? 0);
  }
  const [first, last] = [motion.keys[0], motion.keys[motion.keys.length - 1]];
  const angle = motion.held
    ? keyed(motion.keys, x)
    : first && last
      ? interpolate(first[0], last[0], first[1], last[1], x)
      : null;
  return axisRotation(...motion.axis, angle ?? 0);
}

/** Where a chain carries its part with the datarefs at the values given. */
export function chainMatrix(chain: Obj8Motion[], valueOf: (dataref: string) => number): Matrix4 {
  const matrix = new Matrix4();
  for (const motion of chain) matrix.multiply(motionMatrix(motion, valueOf));
  return matrix;
}

function axisRotation(x: number, y: number, z: number, degrees: number): Matrix4 {
  return new Matrix4().makeRotationAxis(new Vector3(x, y, z).normalize(), toRadians(degrees));
}

/** Reads an OBJ8 text file into baked triangles: animations resolved, hidden parts left out. */
export function parseObj8(text: string, pose: Obj8Pose = {}): Obj8Model {
  const header: Obj8Header = {
    texture: null,
    normal: null,
    gloss: null,
    metalness: null,
    glass: false,
    draped: null,
    lit: null,
  };
  let litFile: string | null = null;
  let litNits: number | null = null;
  let lightLevel: Obj8LightLevel | null = null;
  // The blending the object starts in, the one in force, and the draped triangles' own.
  let globalBlend: Obj8Blend = BLENDED;
  let blend: Obj8Blend | null = null;
  let drapedBlend: Obj8Blend = BLENDED;
  const ratio = (word: string | undefined): number => {
    const given = Number(word);
    return word !== undefined && Number.isFinite(given) ? given : HALF_ALPHA;
  };
  const cut = (word: string | undefined): Obj8Blend => {
    const at = ratio(word);
    return { cutoff: at, shadowCutoff: at };
  };
  // What the texture lines say, put together once the whole file is read: `NORMAL_METALNESS`
  // may come before or after the texture it speaks of.
  const named = {
    classicNormal: null as string | null,
    mapNormal: null as string | null,
    materialGloss: null as string | null,
    glossOnly: null as string | null,
    metalness: false,
    drapedTexture: null as string | null,
    drapedNormal: null as string | null,
  };
  /** A file name after an optional scale number; names may hold spaces. */
  const fileAfterScale = (t: string[]): string | null =>
    (t.length > 2 && !Number.isNaN(Number(t[1])) ? t.slice(2) : t.slice(1)).join(' ') || null;
  const unread = new Set<string>();
  // `IF` blocks, innermost last: whether the lines are read, and whether a branch has held yet.
  const conditions: { reading: boolean; held: boolean }[] = [];
  const vt: number[] = [];
  const idx: number[] = [];
  const draws: Draw[] = [];
  const lights: Obj8Light[] = [];
  const gearTravel: Meters[] = [];
  const parts: Obj8MovingPart[] = [];
  let top: {
    m: Matrix4;
    visible: boolean;
    lit: boolean;
    gear: number | null;
    spin: Obj8Light['spin'];
    /** What carries this group as far as its last moving step, and `m` right after that step. */
    chain: Obj8Motion[];
    atMoving: Matrix4 | null;
    /** The transforms that never change, since the last moving step. */
    since: Matrix4;
    part: number | null;
  } = {
    m: new Matrix4(),
    visible: true,
    lit: true,
    gear: null,
    spin: null,
    chain: [],
    atMoving: null,
    since: new Matrix4(),
    part: null,
  };
  /** A transform that stays as read. */
  const fixed = (matrix: Matrix4): void => {
    top.m.multiply(matrix);
    if (pose.moving) top.since.multiply(matrix);
  };
  /** A transform a dataref drives: kept as a step of the chain when the pose asks for it. */
  const driven = (motion: Exclude<Obj8Motion, { kind: 'fixed' }>, atRest: Matrix4): void => {
    const [first, last] = [motion.keys[0], motion.keys[motion.keys.length - 1]];
    if (!pose.moving?.(motion.dataref) || !first || !last || first[0] === last[0]) {
      return fixed(atRest);
    }
    top.chain = [...top.chain, { kind: 'fixed', matrix: top.since.toArray() }, motion];
    top.since = new Matrix4();
    top.m.multiply(atRest);
    top.atMoving = top.m.clone();
    top.part = null;
  };
  /** The moving part the group now being read belongs to, listed when first asked for. */
  const partNow = (): number | null => {
    if (!top.atMoving) return null;
    if (top.part === null) {
      top.part = parts.push({ chain: top.chain, rest: top.atMoving.toArray() }) - 1;
    }
    return top.part;
  };
  // An object may hold the same thing several times over, each for a range of distance
  // (`ATTR_LOD`). Only the nearest is read, which X-Plane has start at 0, unless the pose
  // says how far off the object is seen from.
  const readRange = lodChoice(text, pose.seenFromM, pose.wholeWhenLayered);
  let nearest = true;
  let withinM: Meters | null = null;
  /** Lamps are kept from the nearest version too: a far one often leaves them out. */
  let lampsHere = true;
  /** The value a dataref has in this pose; an animation on a strut marks what it moves. */
  const datarefValue = (name: string | undefined, most = 0): number => {
    const given = name === undefined ? undefined : pose.values?.[name];
    if (given !== undefined) return given;
    const gear = strutGear(name);
    if (gear === null) return restValue(name ?? '');
    top.gear = gear;
    if (most > (gearTravel[gear] ?? 0)) gearTravel[gear] = most;
    return pose.strutCompression?.[gear] ?? 0;
  };
  const stack = [top];
  let noCull = false;
  let drawEnabled = true;
  let draped = false;
  let polygonOffset = 0;
  /**
   * The amount a looping animation wraps its dataref by: `ANIM_keyframe_loop` comes on the line
   * after the animation it belongs to. 0 when the next line is anything else.
   */
  const loopAhead = (from: number): number => {
    const found = /^\s*ANIM_keyframe_loop\s+(\S+)/.exec(text.slice(from, from + 80));
    return found ? Number(found[1]) || 0 : 0;
  };
  let rotation: { axis: [number, number, number]; dref?: string; keys: [number, number][] } | null =
    null;
  let translation: { dref?: string; keys: [number, [number, number, number]][] } | null = null;

  let lineStart = 0;
  while (lineStart < text.length) {
    let lineEnd = text.indexOf('\n', lineStart);
    if (lineEnd === -1) lineEnd = text.length;
    const t = text.slice(lineStart, lineEnd).trim().split(/\s+/);
    lineStart = lineEnd + 1;
    const n = (i: number) => Number(t[i]);
    // Conditions change what the file is, once, on loading: the lines of a branch that does
    // not hold are not there.
    if (t[0] === 'IF') {
      const outer = conditions.every((each) => each.reading);
      const holds = outer && conditionHolds(t.slice(1));
      conditions.push({ reading: holds, held: holds || !outer });
      continue;
    }
    if (t[0] === 'ELSE') {
      const block = conditions[conditions.length - 1];
      if (block) {
        const holds = !block.held && (t[1] !== 'IF' || conditionHolds(t.slice(2)));
        block.reading = holds;
        block.held ||= holds;
      }
      continue;
    }
    if (t[0] === 'ENDIF') {
      conditions.pop();
      continue;
    }
    if (conditions.some((each) => !each.reading)) continue;
    switch (t[0]) {
      case 'TEXTURE':
        header.texture = t.slice(1).join(' ') || null;
        break;
      case 'TEXTURE_NORMAL':
        named.classicNormal = fileAfterScale(t);
        break;
      case 'TEXTURE_MAP': {
        const file = t.slice(2).join(' ') || null;
        if (t[1] === 'normal') named.mapNormal = file;
        else if (t[1] === 'material_gloss') named.materialGloss = file;
        else if (t[1] === 'gloss') named.glossOnly = file;
        else unread.add(`TEXTURE_MAP ${t[1] ?? ''}`.trim());
        break;
      }
      case 'TEXTURE_LIT':
        litFile = t.slice(1).join(' ') || null;
        break;
      // The specification spells it both ways.
      case 'GLOBAL_luminance':
      case 'GLOBAL_luminence':
        litNits = Number.isFinite(n(1)) ? n(1) : null;
        break;
      case 'ATTR_light_level': {
        const value = POWERED.test(t[3] ?? '') ? 1 : 0;
        const span = n(2) - n(1);
        lightLevel = {
          ratio: span === 0 ? 0 : Math.min(1, Math.max(0, (value - n(1)) / span)),
          nits: t[4] !== undefined && Number.isFinite(n(4)) ? n(4) : null,
        };
        break;
      }
      case 'ATTR_light_level_reset':
        lightLevel = null;
        break;
      case 'GLOBAL_no_blend':
        globalBlend = cut(t[1]);
        break;
      case 'GLOBAL_shadow_blend':
        globalBlend = { cutoff: null, shadowCutoff: ratio(t[1]) };
        break;
      // The draped triangles' own, among the standard shader's lines.
      case 'NO_BLEND':
        drapedBlend = cut(t[1]);
        break;
      case 'ATTR_no_blend':
        blend = cut(t[1]);
        break;
      case 'ATTR_blend':
        blend = BLENDED;
        break;
      case 'ATTR_shadow_blend':
        blend = { cutoff: null, shadowCutoff: ratio(t[1]) };
        break;
      case 'TEXTURE_DRAPED':
        named.drapedTexture = t.slice(1).join(' ') || null;
        break;
      case 'TEXTURE_DRAPED_NORMAL':
        named.drapedNormal = fileAfterScale(t);
        break;
      case 'NORMAL_METALNESS':
        named.metalness = true;
        break;
      case 'BLEND_GLASS':
        header.glass = true;
        break;
      case 'VT':
        vt.push(n(1), n(2), n(3), n(4), n(5), n(6), n(7), n(8));
        break;
      case 'IDX':
        idx.push(n(1));
        break;
      case 'IDX10':
        for (let i = 1; i <= 10; i++) idx.push(n(i));
        break;
      case 'ANIM_begin':
        top = {
          m: top.m.clone(),
          visible: top.visible,
          lit: top.lit,
          gear: top.gear,
          spin: top.spin,
          chain: top.chain,
          atMoving: top.atMoving,
          since: top.since.clone(),
          part: top.part,
        };
        stack.push(top);
        break;
      case 'ANIM_end':
        if (stack.length > 1) stack.pop();
        top = stack[stack.length - 1] ?? top;
        break;
      case 'ANIM_hide':
      case 'ANIM_show': {
        const x = datarefValue(t[3]);
        if (x >= n(1) && x <= n(2)) top.visible = t[0] === 'ANIM_show';
        const powered = POWERED.test(t[3] ?? '') ? 1 : x;
        if (powered >= n(1) && powered <= n(2)) top.lit = t[0] === 'ANIM_show';
        break;
      }
      case 'ANIM_keyframe_loop':
        // Read ahead by the animation it follows (see `loopAhead`).
        break;
      case 'ANIM_trans': {
        const loop = loopAhead(lineStart);
        const x = looped(datarefValue(t[9], Math.max(n(7), n(8)) || 0), loop);
        const atRest = new Matrix4().makeTranslation(
          interpolate(n(7), n(8), n(1), n(4), x),
          interpolate(n(7), n(8), n(2), n(5), x),
          interpolate(n(7), n(8), n(3), n(6), x)
        );
        const keys: [number, [number, number, number]][] = [
          [n(7), [n(1), n(2), n(3)]],
          [n(8), [n(4), n(5), n(6)]],
        ];
        driven({ kind: 'move', dataref: t[9] ?? '', keys, held: false, loop }, atRest);
        break;
      }
      case 'ANIM_rotate': {
        const loop = loopAhead(lineStart);
        const x = looped(datarefValue(t[8], Math.max(n(6), n(7)) || 0), loop);
        const atRest = axisRotation(n(1), n(2), n(3), interpolate(n(6), n(7), n(4), n(5), x));
        driven(
          {
            kind: 'turn',
            dataref: t[8] ?? '',
            axis: [n(1), n(2), n(3)],
            keys: [
              [n(6), n(4)],
              [n(7), n(5)],
            ],
            held: false,
            loop,
          },
          atRest
        );
        break;
      }
      case 'ANIM_rotate_begin':
        rotation = { axis: [n(1), n(2), n(3)], dref: t[4], keys: [] };
        break;
      case 'ANIM_rotate_key':
        rotation?.keys.push([n(1), n(2)]);
        break;
      case 'ANIM_rotate_end': {
        if (rotation?.dref === BEACON_TURNS) {
          const pivot = new Vector3().applyMatrix4(top.m);
          const axis = new Vector3(...rotation.axis).transformDirection(top.m);
          top.spin = { pivot: [pivot.x, pivot.y, pivot.z], axis: [axis.x, axis.y, axis.z] };
        }
        if (rotation) {
          const loop = loopAhead(lineStart);
          const angle = keyed(
            rotation.keys,
            looped(datarefValue(rotation.dref, mostKeyed(rotation.keys)), loop)
          );
          if (angle !== null) {
            driven(
              {
                kind: 'turn',
                dataref: rotation.dref ?? '',
                axis: rotation.axis,
                keys: rotation.keys,
                held: true,
                loop,
              },
              axisRotation(...rotation.axis, angle)
            );
          }
        }
        rotation = null;
        break;
      }
      case 'ANIM_trans_begin':
        translation = { dref: t[1], keys: [] };
        break;
      case 'ANIM_trans_key':
        translation?.keys.push([n(1), [n(2), n(3), n(4)]]);
        break;
      case 'ANIM_trans_end': {
        if (translation) {
          const loop = loopAhead(lineStart);
          const p = keyed(
            translation.keys,
            looped(datarefValue(translation.dref, mostKeyed(translation.keys)), loop)
          );
          if (p) {
            driven(
              {
                kind: 'move',
                dataref: translation.dref ?? '',
                keys: translation.keys,
                held: true,
                loop,
              },
              new Matrix4().makeTranslation(p[0] ?? 0, p[1] ?? 0, p[2] ?? 0)
            );
          }
        }
        translation = null;
        break;
      }
      case 'ATTR_no_cull':
        noCull = true;
        break;
      case 'ATTR_cull':
        noCull = false;
        break;
      case 'ATTR_draw_disable':
        drawEnabled = false;
        break;
      case 'ATTR_draw_enable':
        drawEnabled = true;
        break;
      case 'LIGHT_PARAM':
      case 'LIGHT_NAMED':
        if (t[1] && top.lit && (nearest || lampsHere)) {
          const at = new Vector3(n(2), n(3), n(4)).applyMatrix4(top.m);
          lights.push({
            name: t[1],
            position: [at.x, at.y, at.z],
            params: t.slice(5),
            orientation: top.m.clone(),
            part: partNow(),
            spin: top.spin,
          });
        }
        break;
      case 'ATTR_LOD':
        ({ read: nearest, withinM } = readRange(n(1), n(2)));
        lampsHere = n(1) === 0;
        // "State is fully independent for LODs": each starts from the defaults.
        noCull = false;
        drawEnabled = true;
        draped = false;
        polygonOffset = 0;
        lightLevel = null;
        blend = null;
        break;
      case 'ATTR_draped':
        draped = true;
        break;
      case 'ATTR_no_draped':
        draped = false;
        break;
      case 'ATTR_poly_os':
        polygonOffset = Math.max(0, n(1) || 0);
        break;
      case 'TRIS':
        if (top.visible && drawEnabled && nearest) {
          draws.push({
            offset: n(1),
            count: n(2),
            matrix: top.m.clone(),
            doubleSided: noCull,
            draped,
            polygonOffset: draped ? 0 : polygonOffset,
            lightLevel,
            blend: draped ? drapedBlend : (blend ?? globalBlend),
            gear: top.gear,
            part: partNow(),
            withinM,
          });
        }
        break;
      default: {
        const word = t[0] ?? '';
        const known =
          word === '' ||
          word.startsWith('#') ||
          word in OBJ8_LEFT_OUT ||
          MANIPULATOR.test(word) ||
          PREAMBLE.test(word);
        if (!known) unread.add(word);
      }
    }
  }

  const surface = (
    texture: string | null,
    classic: string | null,
    own: Pick<typeof named, 'mapNormal' | 'materialGloss' | 'glossOnly'> | null
  ): Obj8Surface => {
    const packed = own?.materialGloss ?? null;
    const glossFile = own?.glossOnly ?? null;
    return {
      texture,
      normal: own?.mapNormal ?? classic,
      gloss: packed
        ? { file: packed, channel: 'g' }
        : glossFile
          ? { file: glossFile, channel: 'r' }
          : classic
            ? { file: classic, channel: 'a' }
            : null,
      metalness: !named.metalness
        ? null
        : packed
          ? { file: packed, channel: 'r' }
          : classic
            ? { file: classic, channel: 'b' }
            : null,
    };
  };
  Object.assign(header, surface(header.texture, named.classicNormal, named));
  if (named.drapedTexture !== null || named.drapedNormal !== null) {
    header.draped = surface(named.drapedTexture ?? header.texture, named.drapedNormal, null);
  }

  if (litFile !== null) header.lit = { file: litFile, nits: litNits };
  const meshes: Obj8Mesh[] = [];
  const offsets = [...new Set(draws.map((draw) => draw.polygonOffset))].sort((a, b) => a - b);
  // Every level at which the night texture is off is one and the same: unlit.
  const lightKey = (level: Obj8LightLevel | null): string =>
    level === null ? '' : level.ratio === 0 ? 'off' : `${level.ratio}|${level.nits}`;
  // The night texture's level and the blending together: what the surface is drawn with.
  const levelKey = (draw: Draw): string =>
    `${lightKey(draw.lightLevel)}/${draw.blend.cutoff ?? 'blend'}/${draw.blend.shadowCutoff ?? ''}`;
  const levels = [...new Set(draws.map(levelKey))].sort();
  // What is always drawn first, then the detail for up close, nearest last.
  const reaches = [...new Set(draws.map((draw) => draw.withinM))].sort(
    (a, b) => (b ?? Infinity) - (a ?? Infinity)
  );
  for (const reach of reaches) {
    for (const isDraped of [false, true]) {
      for (const offset of offsets) {
        for (const level of levels) {
          for (const doubleSided of [false, true]) {
            const mine = draws.filter(
              (draw) =>
                draw.withinM === reach &&
                draw.draped === isDraped &&
                draw.polygonOffset === offset &&
                levelKey(draw) === level &&
                draw.doubleSided === doubleSided
            );
            const mesh = bake(vt, idx, mine);
            if (!mesh) continue;
            meshes.push({
              ...mesh,
              doubleSided,
              draped: isDraped,
              polygonOffset: offset,
              lightLevel: mine[0]?.lightLevel ?? null,
              blend: mine[0]?.blend ?? BLENDED,
              withinM: reach,
            });
          }
        }
      }
    }
  }
  return {
    header,
    meshes,
    lights,
    parts,
    gearTravel: Array.from(gearTravel, (most) => most ?? 0),
    unread: [...unread],
  };
}

/**
 * OBJ8 triangles are clockwise and three.js wants counter-clockwise, so two corners swap.
 * Checked against the stored normals: 39,710 of the Cessna 172's 39,721 faces agree once swapped.
 */
const CORNER_ORDER = [0, 2, 1] as const;

const edgeA = new Vector3();
const edgeB = new Vector3();
/**
 * Gives each corner of the triangle starting at `first` that has no normal (a `VT` line of
 * `0 0 0`, as three corners of X-Plane's hangar have) the facing of the triangle itself. A
 * normal of no length cannot be lit: it comes out of the shader as a pixel that is not a number.
 * Answers false for a triangle that has no facing either, its corners being in one line (the
 * hangar's own case): it covers no area, and is left out.
 */
function faceNormals(positions: Float32Array, normals: Float32Array, first: number): boolean {
  const at = first * 3;
  const corner = (k: number) => at + k * 3;
  const bare = [0, 1, 2].filter((k) => {
    const n = corner(k);
    const [x = 0, y = 0, z = 0] = normals.subarray(n, n + 3);
    // Not "equal to nothing": a normal turned by a matrix that flattens it is not a number.
    return !(x * x + y * y + z * z > 0);
  });
  if (bare.length === 0) return true;
  const point = (k: number, into: Vector3) => into.fromArray(positions, corner(k));
  const origin = point(0, new Vector3());
  point(1, edgeA).sub(origin);
  point(2, edgeB).sub(origin);
  // Counter-clockwise from the front, the order the corners are written in.
  const facing = edgeA.cross(edgeB).normalize();
  if (!(facing.lengthSq() > 0)) return false;
  for (const k of bare) facing.toArray(normals, corner(k));
  return true;
}

function bake(
  vt: number[],
  idx: number[],
  mine: Draw[]
): Pick<Obj8Mesh, 'positions' | 'normals' | 'uvs' | 'gearRanges' | 'partRanges'> | null {
  // What moves comes after all that stays put, part by part; nothing is reordered otherwise.
  if (mine.some((draw) => draw.part !== null)) {
    mine = [...mine].sort((a, b) => (a.part ?? -1) - (b.part ?? -1));
  }
  const corners = mine.reduce((sum, d) => sum + d.count - (d.count % 3), 0);
  if (corners === 0) return null;
  const positions = new Float32Array(corners * 3);
  const normals = new Float32Array(corners * 3);
  const uvs = new Float32Array(corners * 2);
  const p = new Vector3();
  const normal = new Vector3();
  const normalMatrix = new Matrix3();
  const gearRanges: Obj8Mesh['gearRanges'] = [];
  const partRanges: Obj8Mesh['partRanges'] = [];
  let out = 0;
  for (const draw of mine) {
    const start = out;
    normalMatrix.getNormalMatrix(draw.matrix);
    for (let i = 0; i + 2 < draw.count; i += 3) {
      for (const k of CORNER_ORDER) {
        const v = (idx[draw.offset + i + k] ?? 0) * 8;
        p.set(vt[v] ?? 0, vt[v + 1] ?? 0, vt[v + 2] ?? 0).applyMatrix4(draw.matrix);
        normal
          .set(vt[v + 3] ?? 0, vt[v + 4] ?? 0, vt[v + 5] ?? 0)
          .applyMatrix3(normalMatrix)
          .normalize();
        positions.set([p.x, p.y, p.z], out * 3);
        normals.set([normal.x, normal.y, normal.z], out * 3);
        uvs.set([vt[v + 6] ?? 0, vt[v + 7] ?? 0], out * 2);
        out++;
      }
      if (!faceNormals(positions, normals, out - 3)) out -= 3;
    }
    if (draw.gear !== null && out > start) gearRanges.push({ gear: draw.gear, start, end: out });
    if (draw.part !== null && out > start) {
      const last = partRanges[partRanges.length - 1];
      if (last?.part === draw.part && last.end === start) last.end = out;
      else partRanges.push({ part: draw.part, start, end: out });
    }
  }
  if (out === 0) return null;
  return {
    positions: positions.slice(0, out * 3),
    normals: normals.slice(0, out * 3),
    uvs: uvs.slice(0, out * 2),
    gearRanges,
    partRanges,
  };
}
