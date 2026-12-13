import type { Meters } from './units';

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
  /** Keys into `AircraftModel.textures`. */
  texture: string | null;
  normalMap: string | null;
  /** The normal map's blue channel is metalness. */
  normalMetalness: boolean;
}

/** An aircraft's exterior, gear down, for the 3D preview. x right wing, y up, z tail. */
export interface AircraftModel {
  parts: AircraftModelPart[];
  textures: Record<string, AircraftModelTexture>;
  /** Corners of the box around every part. */
  boundsMin: [Meters, Meters, Meters];
  boundsMax: [Meters, Meters, Meters];
  triangleCount: number;
}
