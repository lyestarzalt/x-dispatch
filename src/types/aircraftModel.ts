import type { MovingControl } from '@/lib/aircraftModel/movingParts';
import type { Obj8Motion } from '@/lib/aircraftModel/obj8';
import type { Candela, Degrees, Meters, Milliseconds, Nits } from './units';

/** A texture file's bytes, as read from the aircraft folder (DDS already cut down to preview size). */
export interface AircraftModelTexture {
  format: 'dds' | 'png';
  data: Uint8Array;
}

/**
 * Another livery's textures, to lay over a model read with the first: each texture either livery
 * paints, read as the new one has it. `reload` when the model must be read again instead, because
 * a livery brings objects of its own (the Super Cub's Redbull adds a camera).
 */
export type LiveryPaint =
  { reload: true } | { reload: false; textures: Record<string, AircraftModelTexture> };

/** One draw of the aircraft: triangles that share a material. Positions in metres, aircraft space. */
export interface AircraftModelPart {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  doubleSided: boolean;
  glass: boolean;
  /** A picture cut out by its alpha, like a tree drawn on crossed cards. */
  cutout?: boolean;
  /** Keys into `AircraftModel.textures`. */
  texture: string | null;
  /** The normal's X and Y in red and green; Z is rebuilt. */
  normalMap: string | null;
  /** Where the surface's gloss and metalness are kept; null for a surface that has none. */
  gloss: TextureChannel | null;
  metalness: TextureChannel | null;
  /**
   * Where coplanar faces settle: below 0 it lies on the ground under every ordinary face (a
   * draped triangle), above 0 it is drawn over what shares its depth (`ATTR_poly_os`).
   */
  layer?: number;
  /**
   * What becomes of the texture's alpha (X-Plane's blend modes). `cutoff` is the alpha under
   * which a pixel is not drawn, null where the surface is blended and shows through by as much
   * as its alpha leaves; `shadowCutoff` the alpha under which it casts no shadow, null where
   * the object gives none. Left out by parts made here, which are cut at half.
   */
  blend?: { cutoff: number | null; shadowCutoff: number | null };
  /**
   * The night texture, where the surface gives off light of its own and its luminance is known.
   * `level` is how far it is on, 0 to 1; null leaves that to the hour, full by night and off
   * by day.
   */
  lit?: { texture: string; nits: Nits; level: number | null };
  /**
   * The corners that belong to a moving part (its place in `AircraftModel.moving`), as ranges
   * of corner numbers. They come after every corner that stays put.
   */
  ranges?: { part: number; start: number; end: number }[];
  /**
   * The dataref its object is hidden by while not 0 (`AcfObject.hideDataref`): a part the
   * pilot can switch off, and one a known add-on starts with hidden (see `addonParts`).
   */
  hiddenBy?: string;
  /**
   * Scenery only: for each corner, the object it belongs to as that object's middle on the
   * ground (x, z) and how far it reaches from there, three numbers a corner, so a whole
   * object can be set aside together.
   */
  anchors?: Float32Array;
}

/**
 * A part of the aircraft that moves: flap, gear leg, door. Its triangles are read where the
 * aircraft's resting pose has them; `chain` carries them anywhere else.
 */
export interface AircraftMovingPart {
  chain: Obj8Motion[];
  /** The chain's transform in the resting pose, 16 numbers column by column. */
  rest: number[];
  /** Where the part's object stands on the aircraft: the transform from its space to this one. */
  frame: number[];
  controls: MovingControl[];
}

/** One channel of a texture, by its key in `AircraftModel.textures`. */
export interface TextureChannel {
  texture: string;
  channel: 'r' | 'g' | 'b' | 'a';
}

/** The textures of one part. */
export type PartSurface = Pick<AircraftModelPart, 'texture' | 'normalMap' | 'gloss' | 'metalness'>;

export type AircraftLightKind = 'navigation' | 'beacon' | 'strobe' | 'landing' | 'taxi';

/** A lamp on the aircraft, from the light its own object declares. Aircraft space. */
export interface AircraftLight {
  kind: AircraftLightKind;
  position: [Meters, Meters, Meters];
  /** Linear red, green, blue. */
  color: [number, number, number];
  /** On the lamp's axis; null when the declaration does not say. */
  intensity: Candela | null;
  /** Unit vector the lamp points along; null for one that shines all round. */
  direction: [number, number, number] | null;
  /** Cosine of the angle between the lamp's axis and the edge of its beam; -1 all round. */
  coneCos: number;
  /** The moving part that carries the lamp (its place in `AircraftModel.moving`), if one does. */
  part?: number;
}

/** Where one object of a scene stands, for the developer panel's plan of the preview. */
export interface PlacedObject {
  /** The object's file name. */
  object: string;
  /** The box around it on the ground, in the model's own space: least and greatest x and z. */
  min: [Meters, Meters];
  max: [Meters, Meters];
}

/** An aircraft's exterior, gear down, for the 3D preview. x right wing, y up, z tail. */
export interface AircraftModel {
  /** Where the pilot's eyes are, as the aircraft file states them, in the model's own space. */
  pilotEye?: [Meters, Meters, Meters];
  /** The nose-up attitude the model is pitched to, as the aircraft rests on its gear. */
  restPitch?: Degrees;
  /**
   * Texture keys its objects name that no file answered when it was read: another livery that
   * has one of them cannot be laid over it (see `paintFits`).
   */
  missingTextures?: string[];
  /** How long the main process took to read it, for the developer panel's timings. */
  readMs?: Milliseconds;
  parts: AircraftModelPart[];
  /** The aircraft's own lamps; none on a building. */
  lights: AircraftLight[];
  /** The parts that move; left out where nothing does (a building). */
  moving?: AircraftMovingPart[];
  textures: Record<string, AircraftModelTexture>;
  /** Corners of the box around every part. */
  boundsMin: [Meters, Meters, Meters];
  boundsMax: [Meters, Meters, Meters];
  triangleCount: number;
  /** What a scene is made of, object by object; left out for an aircraft. */
  placed?: PlacedObject[];
  /** With the apron's scenery: X-Plane's own textures for the ground and the sky. */
  extras?: ApronExtras;
}

/** Textures of X-Plane's that the outdoors is drawn with, as keys into the model's `textures`. */
export interface ApronExtras {
  /**
   * The apron's concrete and the size of the ground one copy of it covers (its `.pol`'s
   * `SCALE`), with the stains and streaks X-Plane lays over it at a larger scale: its decal's
   * modulator and the ground one copy of that covers.
   */
  pavement: {
    texture: string;
    tile: [Meters, Meters];
    wear: { texture: string; tile: Meters } | null;
  } | null;
  /**
   * The paint of a taxiway centre line (a `.lin`): the strip of the texture that holds it, from
   * `left` to `right` as shares of the texture's width, and the ground the whole texture covers,
   * across the line and along it.
   */
  taxiLine: { texture: string; left: number; right: number; covers: [Meters, Meters] } | null;
  /** The moon's whole surface as a map, the near side in the middle. */
  moon: string | null;
  /** The lamps the apron's own objects declare (floodlight masts), in the scenery's space. */
  lamps: HangarLight[];
  /** Those lamps as the eye sees them: mast heads, obstruction lights, the beacon. */
  seen: SeenLamp[];
}

/**
 * A lamp as the eye sees it, from X-Plane's table of lights (see `lightTable`), where a
 * placement puts it.
 */
export interface SeenLamp {
  position: [Meters, Meters, Meters];
  /** Linear red, green, blue, as the table gives them. */
  color: [number, number, number];
  /** On the lamp's axis. */
  intensity: Candela;
  /** Unit vector the lamp points along; null for one that shows all round. */
  direction: [number, number, number] | null;
  /** The cosine of the angle off its axis at which the lamp no longer shows (see `LightEffect`). */
  width: number;
  /** Frequency in hertz, phase in seconds and amplitude (see `flashLevel`); null for a steady lamp. */
  flash: [number, number, number] | null;
  /** Lit by day as well. */
  byDay: boolean;
  /** For a lamp that keeps turning about the vertical (a beacon's): where its axis stands. */
  spinAbout: [Meters, Meters] | null;
}

/** A lamp of the hangar, from the light X-Plane's own object declares. */
export interface HangarLight {
  position: [Meters, Meters, Meters];
  /** Unit vector the lamp points along. */
  direction: [number, number, number];
  /** Linear red, green, blue, each 0 to 1. */
  color: [number, number, number];
  intensity: Candela;
  /** Cosine of the angle between the lamp's axis and the edge of its beam. */
  coneCos: number;
}

/**
 * X-Plane's own maintenance hangar, read from the pilot's installation. The door stands at the
 * origin across x and the hall runs back along negative z; y is up, the floor at 0.
 */
export interface HangarScene {
  /** How long the main process took to read it, for the developer panel's timings. */
  readMs?: Milliseconds;
  /** Walls, frames, roof and floor, seen from inside. */
  structure: AircraftModel;
  /** The door leaves, as X-Plane draws them: slid open to the two sides. */
  door: AircraftModel | null;
  /** Equipment standing along the walls (stairs, a tug, extinguishers); null when none was found. */
  props: AircraftModel | null;
  /** The hangar's outer walls and roof, for a camera standing outside; null when not found. */
  shell: AircraftModel | null;
  lights: HangarLight[];
  /**
   * Which of `props`'s parts each piece of equipment is, in their order: the hall is enlarged for
   * a large aircraft (see `scaleHangarScene`) and each piece is moved out to the walls whole.
   */
  propLayout?: HangarPropLayout[];
  /** How much larger than X-Plane's this hall is drawn: 1 as read (see `scaleHangarScene`). */
  scale?: number;
}

/**
 * Where a piece of equipment stands in the hall. X-Plane's hangar comes empty, so this is the
 * preview's choice: `along` is metres back from the door on a side wall and metres right of
 * the middle on the back wall, `inset` how far its origin is from the wall.
 */
export interface HangarProp {
  object: string;
  wall: 'left' | 'right' | 'back';
  along: Meters;
  inset: Meters;
  heading: Degrees;
}

/** One piece of equipment in `HangarScene.props`: what it is and how many parts it has there. */
export interface HangarPropLayout {
  prop: HangarProp;
  parts: number;
}
