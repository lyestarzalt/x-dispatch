import { Matrix3, Matrix4, Vector3 } from 'three';
import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Meters } from '@/types/units';

/** What an OBJ8 file says about its own material. */
export interface Obj8Header {
  /** Albedo texture, relative to the OBJ's folder. */
  texture: string | null;
  /** Normal map (X-Plane packing: RG normal, B metalness when flagged, A gloss). */
  normal: string | null;
  normalMetalness: boolean;
  glass: boolean;
}

/** Triangles of one OBJ8 in a fixed pose, ready for a GPU buffer. Positions in metres. */
export interface Obj8Mesh {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /** Drawn from both sides (`ATTR_no_cull`). */
  doubleSided: boolean;
  /**
   * The corners that ride on a landing gear's strut (its wheel and lower leg), as ranges of
   * corner numbers, each with X-Plane's number for the gear.
   */
  gearRanges: { gear: number; start: number; end: number }[];
}

/** The pose asked of the parts that X-Plane moves. */
export interface Obj8Pose {
  /** How far each landing gear's strut is pushed in, by X-Plane's gear number; 0 when left out. */
  strutCompression?: Meters[];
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
  /** At most two: the single-sided triangles and the double-sided ones. */
  meshes: Obj8Mesh[];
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

interface Draw {
  offset: number;
  count: number;
  matrix: Matrix4;
  doubleSided: boolean;
  /** The gear whose strut this draw rides on, if any. */
  gear: number | null;
}

function axisRotation(x: number, y: number, z: number, degrees: number): Matrix4 {
  return new Matrix4().makeRotationAxis(new Vector3(x, y, z).normalize(), toRadians(degrees));
}

/** Reads an OBJ8 text file into baked triangles: animations resolved, hidden parts left out. */
export function parseObj8(text: string, pose: Obj8Pose = {}): Obj8Model {
  const header: Obj8Header = { texture: null, normal: null, normalMetalness: false, glass: false };
  const vt: number[] = [];
  const idx: number[] = [];
  const draws: Draw[] = [];
  const lights: Obj8Light[] = [];
  const gearTravel: Meters[] = [];
  let top: {
    m: Matrix4;
    visible: boolean;
    lit: boolean;
    gear: number | null;
    spin: Obj8Light['spin'];
  } = {
    m: new Matrix4(),
    visible: true,
    lit: true,
    gear: null,
    spin: null,
  };
  // An object may hold the same thing several times over, each for a range of distance
  // (`ATTR_LOD`). Only the nearest is read, which X-Plane has start at 0.
  let nearest = true;
  /** The value a dataref has in this pose; an animation on a strut marks what it moves. */
  const datarefValue = (name: string | undefined, most = 0): number => {
    const gear = strutGear(name);
    if (gear === null) return GEAR_DOWN.test(name ?? '') ? 1 : 0;
    top.gear = gear;
    if (most > (gearTravel[gear] ?? 0)) gearTravel[gear] = most;
    return pose.strutCompression?.[gear] ?? 0;
  };
  const stack = [top];
  let noCull = false;
  let drawEnabled = true;
  let rotation: { axis: [number, number, number]; dref?: string; keys: [number, number][] } | null =
    null;
  let translation: { dref?: string; keys: [number, number[]][] } | null = null;

  let lineStart = 0;
  while (lineStart < text.length) {
    let lineEnd = text.indexOf('\n', lineStart);
    if (lineEnd === -1) lineEnd = text.length;
    const t = text.slice(lineStart, lineEnd).trim().split(/\s+/);
    lineStart = lineEnd + 1;
    const n = (i: number) => Number(t[i]);
    switch (t[0]) {
      case 'TEXTURE':
        header.texture = t.slice(1).join(' ') || null;
        break;
      case 'TEXTURE_NORMAL':
        // An optional scale number may come before the file name.
        header.normal = (t.length > 2 && !Number.isNaN(n(1)) ? t.slice(2) : t.slice(1)).join(' ');
        header.normal ||= null;
        break;
      case 'NORMAL_METALNESS':
        header.normalMetalness = true;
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
      case 'ANIM_trans': {
        const x = datarefValue(t[9], Math.max(n(7), n(8)) || 0);
        top.m.multiply(
          new Matrix4().makeTranslation(
            interpolate(n(7), n(8), n(1), n(4), x),
            interpolate(n(7), n(8), n(2), n(5), x),
            interpolate(n(7), n(8), n(3), n(6), x)
          )
        );
        break;
      }
      case 'ANIM_rotate':
        top.m.multiply(
          axisRotation(
            n(1),
            n(2),
            n(3),
            interpolate(n(6), n(7), n(4), n(5), datarefValue(t[8], Math.max(n(6), n(7)) || 0))
          )
        );
        break;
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
          const angle = keyed(rotation.keys, datarefValue(rotation.dref, mostKeyed(rotation.keys)));
          if (angle !== null) top.m.multiply(axisRotation(...rotation.axis, angle));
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
          const p = keyed(
            translation.keys,
            datarefValue(translation.dref, mostKeyed(translation.keys))
          );
          if (p) top.m.multiply(new Matrix4().makeTranslation(p[0] ?? 0, p[1] ?? 0, p[2] ?? 0));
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
        if (t[1] && top.lit && nearest) {
          const at = new Vector3(n(2), n(3), n(4)).applyMatrix4(top.m);
          lights.push({
            name: t[1],
            position: [at.x, at.y, at.z],
            params: t.slice(5),
            orientation: top.m.clone(),
            spin: top.spin,
          });
        }
        break;
      case 'ATTR_LOD':
        nearest = n(1) === 0;
        break;
      case 'TRIS':
        if (top.visible && drawEnabled && nearest) {
          draws.push({
            offset: n(1),
            count: n(2),
            matrix: top.m.clone(),
            doubleSided: noCull,
            gear: top.gear,
          });
        }
        break;
    }
  }

  const meshes: Obj8Mesh[] = [];
  for (const doubleSided of [false, true]) {
    const mesh = bake(vt, idx, draws, doubleSided);
    if (mesh) meshes.push(mesh);
  }
  return { header, meshes, lights, gearTravel: Array.from(gearTravel, (most) => most ?? 0) };
}

/**
 * OBJ8 triangles are clockwise and three.js wants counter-clockwise, so two corners swap.
 * Checked against the stored normals: 39,710 of the Cessna 172's 39,721 faces agree once swapped.
 */
const CORNER_ORDER = [0, 2, 1] as const;

function bake(vt: number[], idx: number[], draws: Draw[], doubleSided: boolean): Obj8Mesh | null {
  const mine = draws.filter((d) => d.doubleSided === doubleSided);
  const corners = mine.reduce((sum, d) => sum + d.count - (d.count % 3), 0);
  if (corners === 0) return null;
  const positions = new Float32Array(corners * 3);
  const normals = new Float32Array(corners * 3);
  const uvs = new Float32Array(corners * 2);
  const p = new Vector3();
  const normal = new Vector3();
  const normalMatrix = new Matrix3();
  const gearRanges: Obj8Mesh['gearRanges'] = [];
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
    }
    if (draw.gear !== null && out > start) gearRanges.push({ gear: draw.gear, start, end: out });
  }
  return { positions, normals, uvs, doubleSided, gearRanges };
}
