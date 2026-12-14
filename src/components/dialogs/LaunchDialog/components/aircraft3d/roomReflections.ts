import { ShaderChunk, Vector3, type WebGLProgramParametersWithUniforms } from 'three';
import type { Meters } from '@/types/units';

/** Far enough that a reflection aimed at it is the plain direction: no room set. */
const NO_ROOM: Meters = 1e6;

/**
 * The room the reflection map was photographed in, shared by every material that mirrors it.
 * A reflection map alone treats the room as infinitely far, so a lamp's reflection stays put on
 * the paint as the camera moves. Knowing the walls, each pixel aims at the point of the room its
 * reflection really hits, and the reflection slides over the aircraft as it does in a real hall.
 */
const room = {
  roomMin: { value: new Vector3().setScalar(-NO_ROOM) },
  roomMax: { value: new Vector3().setScalar(NO_ROOM) },
  roomOrigin: { value: new Vector3() },
};

/** Sets the room: its two opposite corners and the point the reflection map was taken from. */
export function setReflectionRoom(min: Vector3, max: Vector3, takenFrom: Vector3): void {
  room.roomMin.value.copy(min);
  room.roomMax.value.copy(max);
  room.roomOrigin.value.copy(takenFrom);
}

export function clearReflectionRoom(): void {
  room.roomMin.value.setScalar(-NO_ROOM);
  room.roomMax.value.setScalar(NO_ROOM);
  room.roomOrigin.value.setScalar(0);
}

const AIM_AT_ROOM = /* glsl */ `
uniform vec3 roomMin;
uniform vec3 roomMax;
uniform vec3 roomOrigin;
varying vec3 vRoomPosition;
// Where a ray from this pixel meets the room's walls, as seen from where the map was taken.
vec3 aimAtRoom( vec3 direction ) {
	vec3 toWall = ( mix( roomMin, roomMax, step( 0.0, direction ) ) - vRoomPosition ) / direction;
	float reach = min( min( toWall.x, toWall.y ), toWall.z );
	return vRoomPosition + direction * reach - roomOrigin;
}
`;
const WORLD_REFLECTION =
  'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );';

/** Shader patch: mirror reflections are aimed at the room's walls (see `room`). */
export function aimReflectionsAtRoom(shader: WebGLProgramParametersWithUniforms): void {
  Object.assign(shader.uniforms, room);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vRoomPosition;')
    .replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvRoomPosition = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;'
    );
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <envmap_physical_pars_fragment>',
    AIM_AT_ROOM +
      ShaderChunk.envmap_physical_pars_fragment.replace(
        WORLD_REFLECTION,
        `${WORLD_REFLECTION}\n\t\t\treflectVec = aimAtRoom( reflectVec );`
      )
  );
}
