import type { Candela, Meters } from './units';

/** A texture file's bytes, as read from the aircraft folder (DDS already cut down to preview size). */
export interface AircraftModelTexture {
  format: 'dds' | 'png';
  data: Uint8Array;
}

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
  normalMap: string | null;
  /** The normal map's blue channel is metalness. */
  normalMetalness: boolean;
}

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
}

/** An aircraft's exterior, gear down, for the 3D preview. x right wing, y up, z tail. */
export interface AircraftModel {
  parts: AircraftModelPart[];
  /** The aircraft's own lamps; none on a building. */
  lights: AircraftLight[];
  textures: Record<string, AircraftModelTexture>;
  /** Corners of the box around every part. */
  boundsMin: [Meters, Meters, Meters];
  boundsMax: [Meters, Meters, Meters];
  triangleCount: number;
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
  /** Walls, frames, roof and floor, seen from inside. */
  structure: AircraftModel;
  /** The door leaves, as X-Plane draws them: slid open to the two sides. */
  door: AircraftModel | null;
  lights: HangarLight[];
}
