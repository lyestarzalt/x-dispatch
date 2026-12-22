import {
  type Camera,
  CustomBlending,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  type Mesh,
  NearestFilter,
  NoBlending,
  type Object3D,
  OneFactor,
  PerspectiveCamera,
  Plane,
  type PlaneGeometry,
  type Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  type WebGLProgramParametersWithUniforms,
  WebGLRenderTarget,
  type WebGLRenderer,
  ZeroFactor,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { Meters } from '@/types/units';

/**
 * The mirrored picture is drawn at this share of the view's width and height: the floor shows
 * it blurred wherever it is not glossy, and a quarter of the pixels is enough for that.
 */
const MIRROR_SHARE = 0.5;
/** It never has more pixels than this, so a large window costs no more than a small one. */
const MOST_MIRROR_PX = 1024 * 1024;
const UP = new Vector3(0, 1, 0);
/**
 * The walls stand on the floor's edge, this far in at most: the strip under them mirrors nothing,
 * or the mirror would look out between their sheets at the daylight behind.
 */
const UNDER_THE_WALLS: Meters = 0.6;
/** Directions the floor's reflection is gathered from, for every pixel of it. */
const MIRROR_TAPS = 16;
/** A reflected ray that meets nothing (the sky) is taken to end this far off. */
const MIRROR_REACH: Meters = 10_000;

const WHOLE_PICTURE = /* glsl */ `
varying vec2 vAt;
void main() {
	vAt = position.xy;
	gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;
/**
 * Marks which of the mirrored picture is a reflection in this floor at all. The mirrored camera
 * sits under the floor, and only what it sees looking up through the floor's own rectangle is
 * reflected in it. The rest of its view is not: level and downwards the sky's shader fills it
 * with a bright haze that nothing clips, and just above level it looks out under the foot of the
 * walls at the apron and the sky, which showed as a band of daylight along the wall.
 * Blended over the picture, this keeps the colour and sets alpha to 1 where the view comes up
 * through the floor, and writes nothing at all where it does not, so that a blur can leave
 * those pixels out.
 */
const THROUGH_FLOOR_ONLY = /* glsl */ `
uniform vec4 lens;
uniform mat4 toFloor;
uniform vec2 halfFloor;
uniform float outside;
varying vec2 vAt;
void main() {
	// The floor's own space: it lies in the plane z = 0, facing +z.
	vec3 eye = toFloor[ 3 ].xyz;
	vec3 ray = mat3( toFloor ) * vec3( ( vAt.x + lens.z ) / lens.x, ( vAt.y + lens.w ) / lens.y, - 1.0 );
	vec2 through = eye.xy - ray.xy * ( eye.z / ray.z );
	bool reflected = ray.z > 0.0 && all( lessThanEqual( abs( through ), halfFloor ) );
	// Drawn in two parts (see capture): the reflection keeps its colour and is marked 1, the
	// rest is written 0. Multiplying the rest by 0 instead leaves no number where a pixel is
	// brighter than the buffer holds.
	if ( reflected == ( outside > 0.5 ) ) discard;
	gl_FragColor = vec4( 0.0, 0.0, 0.0, reflected ? 1.0 : 0.0 );
}
`;

export interface FloorMirror {
  /** Given to the floor's material as `onBeforeCompile`: adds the reflection to its shading. */
  patch: (shader: WebGLProgramParametersWithUniforms) => void;
  /**
   * Draws the scene as the floor sees it. Called before every frame the floor is drawn in.
   *
   * @param leftOut what the mirror does not show: lamps' lit faces, a hand's breadth across at
   *   tens of thousands of cd/m², which the blur of a rough floor would spread over all of it as
   *   a flat glow. Their light reaches the floor as the lamps' own, through its shading.
   */
  capture: (
    gl: WebGLRenderer,
    scene: Scene,
    camera: Camera,
    floor: Object3D,
    leftOut?: Object3D | null
  ) => void;
  dispose: () => void;
}

/**
 * Whether floors show their mirrored picture. It is drawn for the camera, so a view of the hall
 * from anywhere else (a probe's, a reflection map's) is taken without it.
 */
export const floorMirrorShown = { value: 1 };

/**
 * Whether the camera is moving. The mirror is then drawn at half its share across, a quarter of
 * its pixels: its picture is blurred on most floors, and the full one comes back at rest.
 */
export const floorMirrorMoving = { value: false };

/** The mirrored picture's size for a view of this size, in pixels. */
export function mirrorSize(
  width: number,
  height: number,
  moving = false
): { width: number; height: number } {
  const most = Math.min(MIRROR_SHARE, Math.sqrt(MOST_MIRROR_PX / Math.max(1, width * height)));
  const share = moving ? most / 2 : most;
  return {
    width: Math.max(1, Math.round(width * share)),
    height: Math.max(1, Math.round(height * share)),
  };
}

/**
 * A level floor as a mirror. The scene is drawn once more from the camera's mirror image under
 * the floor, and that picture is the light the floor reflects: the material's own physically
 * based shading weighs it, by the angle and the roughness, as it would any reflected light.
 * A rough floor gathers it over the spread of its microfacets, across the distance the light
 * still has to go below the floor, read from the mirrored picture's depth: sharp where a tyre
 * stands on the floor, softer up the fuselage.
 */
export function createFloorMirror(): FloorMirror {
  const depth = new DepthTexture(1, 1);
  depth.minFilter = NearestFilter;
  depth.magFilter = NearestFilter;
  const target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: true,
    depthTexture: depth,
  });
  const mirrored = new PerspectiveCamera();
  const unproject = new Matrix4();
  const texels = new Vector2(1, 1);
  const lens = new Vector2(1, 1);
  const drawn = new Vector2();
  const eye = new Vector3();
  const ahead = new Vector3();
  const onFloor = new Vector3();
  const rotation = new Matrix4();
  const plane = new Plane();
  const clip = new Vector4();
  const corner = new Vector4();
  const throughFloorOnly = new ShaderMaterial({
    uniforms: {
      lens: { value: new Vector4() },
      toFloor: { value: new Matrix4() },
      halfFloor: { value: new Vector2() },
      outside: { value: 0 },
    },
    vertexShader: WHOLE_PICTURE,
    fragmentShader: THROUGH_FLOOR_ONLY,
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: ZeroFactor,
    blendDst: OneFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: ZeroFactor,
  });
  const mask = new FullScreenQuad(throughFloorOnly);

  return {
    patch(shader) {
      shader.uniforms.floorMirror = { value: target.texture };
      shader.uniforms.floorMirrorDepth = { value: depth };
      shader.uniforms.floorMirrorView = { value: mirrored.matrixWorldInverse };
      shader.uniforms.floorMirrorProjection = { value: mirrored.projectionMatrix };
      shader.uniforms.floorMirrorUnproject = { value: unproject };
      shader.uniforms.floorMirrorTexels = { value: texels };
      shader.uniforms.floorMirrorLens = { value: lens };
      shader.uniforms.floorMirrorShown = floorMirrorShown;
      shader.vertexShader =
        `uniform mat4 floorMirrorView;\nvarying vec3 vFloorMirror;\n${shader.vertexShader}`.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvFloorMirror = ( floorMirrorView * modelMatrix * vec4( transformed, 1.0 ) ).xyz;'
        );
      shader.fragmentShader = `uniform sampler2D floorMirror;
uniform sampler2D floorMirrorDepth;
uniform mat4 floorMirrorView;
uniform mat4 floorMirrorProjection;
uniform mat4 floorMirrorUnproject;
uniform vec2 floorMirrorTexels;
uniform vec2 floorMirrorLens;
uniform float floorMirrorShown;
varying vec3 vFloorMirror;
${shader.fragmentShader}`.replace(
        '#include <lights_fragment_end>',
        /* glsl */ `if ( floorMirrorShown > 0.0 ) {
          vec4 onFloor = floorMirrorProjection * vec4( vFloorMirror, 1.0 );
          vec2 at = onFloor.xy / onFloor.w * 0.5 + 0.5;
          // Where the reflected ray meets the scene, in the mirrored camera's view.
          float z = texture2D( floorMirrorDepth, at ).r * 2.0 - 1.0;
          vec4 hit = floorMirrorUnproject * vec4( at * 2.0 - 1.0, z, 1.0 );
          float beyond = min( distance( hit.xyz / hit.w, vFloorMirror ), ${MIRROR_REACH.toFixed(1)} );
          if ( ! ( beyond >= 0.0 ) ) beyond = ${MIRROR_REACH.toFixed(1)};
          // From this view's space into the mirrored camera's.
          mat3 toMirror = mat3( floorMirrorView ) * transpose( mat3( viewMatrix ) );
          // The light a rough floor sends to the eye comes from every direction its microfacets
          // can turn it from, each weighed by how many facets face that way (GGX). Those
          // directions are drawn by that weight, and each is read from the mirrored picture at
          // a level as coarse as the share of the lobe it stands for (Colbert and Krivanek,
          // "GPU-Based Importance Sampling", GPU Gems 3). A bright door far off the mirror
          // direction then counts for what the lobe's tail gives it, and no more.
          float alpha = max( material.roughness * material.roughness, 1e-3 );
          vec3 across = normalize( abs( normal.z ) < 0.999 ? cross( vec3( 0.0, 0.0, 1.0 ), normal ) : vec3( 1.0, 0.0, 0.0 ) );
          vec3 along = cross( normal, across );
          vec4 gathered = vec4( 0.0 );
          float weighed = 0.0;
          for ( int i = 0; i < ${MIRROR_TAPS}; i ++ ) {
            // The Hammersley point set: evenly spread, the same for every pixel and frame.
            uint bits = uint( i );
            bits = ( bits << 16u ) | ( bits >> 16u );
            bits = ( ( bits & 0x55555555u ) << 1u ) | ( ( bits & 0xAAAAAAAAu ) >> 1u );
            bits = ( ( bits & 0x33333333u ) << 2u ) | ( ( bits & 0xCCCCCCCCu ) >> 2u );
            bits = ( ( bits & 0x0F0F0F0Fu ) << 4u ) | ( ( bits & 0xF0F0F0F0u ) >> 4u );
            bits = ( ( bits & 0x00FF00FFu ) << 8u ) | ( ( bits & 0xFF00FF00u ) >> 8u );
            vec2 drawn = vec2( ( float( i ) + 0.5 ) / ${MIRROR_TAPS}.0, float( bits ) * 2.3283064365386963e-10 );
            float cosFacet2 = ( 1.0 - drawn.x ) / ( 1.0 + ( alpha * alpha - 1.0 ) * drawn.x );
            float cosFacet = sqrt( cosFacet2 );
            float sinFacet = sqrt( 1.0 - cosFacet2 );
            float turn = 6.2831853 * drawn.y;
            vec3 facet = ( across * cos( turn ) + along * sin( turn ) ) * sinFacet + normal * cosFacet;
            float eyeOnFacet = dot( geometryViewDir, facet );
            vec3 from = 2.0 * eyeOnFacet * facet - geometryViewDir;
            // Light from under the floor's own level reaches no facet.
            float fromAbove = dot( nonPerturbedNormal, from );
            if ( eyeOnFacet <= 0.0 || fromAbove <= 0.0 ) continue;
            // The reflectance over the chance the direction was drawn with, less what is the
            // same for all of them: the facets' shadowing of the light, and the facet's tilt.
            float fromNormal = max( dot( normal, from ), 1e-3 );
            float shadowing = 2.0 * fromNormal / ( fromNormal + sqrt( alpha * alpha + ( 1.0 - alpha * alpha ) * fromNormal * fromNormal ) );
            float weight = shadowing * eyeOnFacet / cosFacet;
            weighed += weight;
            vec3 fromMirrored = toMirror * from;
            vec4 seen = floorMirrorProjection * vec4( vFloorMirror + beyond * fromMirrored, 1.0 );
            vec2 seenAt = seen.xy / seen.w * 0.5 + 0.5;
            // Past the picture's edge there is no reflection to read: the room's map stands in.
            if ( seen.w <= 0.0 || any( greaterThan( abs( seenAt - 0.5 ), vec2( 0.5 ) ) ) ) continue;
            // That was as far off as the middle of the lobe meets the scene. What is seen there
            // may stand nearer or further (the sky beside an engine): the direction is followed
            // as far as that instead, and read where it ends.
            vec4 met = floorMirrorUnproject * vec4( seenAt * 2.0 - 1.0, texture2D( floorMirrorDepth, seenAt ).r * 2.0 - 1.0, 1.0 );
            float reach = min( distance( met.xyz / met.w, vFloorMirror ), ${MIRROR_REACH.toFixed(1)} );
            if ( ! ( reach >= 0.0 ) ) reach = ${MIRROR_REACH.toFixed(1)};
            seen = floorMirrorProjection * vec4( vFloorMirror + reach * fromMirrored, 1.0 );
            seenAt = seen.xy / seen.w * 0.5 + 0.5;
            if ( seen.w <= 0.0 || any( greaterThan( abs( seenAt - 0.5 ), vec2( 0.5 ) ) ) ) continue;
            // The solid angle this direction stands for, in texels of the mirrored picture.
            float facets = alpha * alpha / ( 3.1415927 * pow2( cosFacet2 * ( alpha * alpha - 1.0 ) + 1.0 ) );
            float standsFor = 4.0 * eyeOnFacet / ( ${MIRROR_TAPS}.0 * facets * cosFacet );
            float texelsPerMetre = floorMirrorLens.y * floorMirrorTexels.y / seen.w;
            float level = 0.5 * log2( standsFor * pow2( reach * texelsPerMetre ) ) + 1.0;
            // Only the pixels that are a reflection hold anything (see THROUGH_FLOOR_ONLY), so
            // the alpha gathered is the share of the lobe that is one.
            gathered += weight * textureLod( floorMirror, seenAt, max( level, 0.0 ) );
          }
          vec4 mirrored = gathered / max( weighed, 1e-4 );
          // Laid over the room's own reflection map by that share.
          radiance = radiance * ( 1.0 - min( mirrored.a, 1.0 ) ) + mirrored.rgb;
        }
        #include <lights_fragment_end>`
      );
    },

    capture(gl, scene, camera, floor, leftOut) {
      onFloor.setFromMatrixPosition(floor.matrixWorld);
      eye.setFromMatrixPosition(camera.matrixWorld);
      // A camera under the floor sees no reflection in it.
      if (eye.y <= onFloor.y) return;
      gl.getDrawingBufferSize(drawn);
      const size = mirrorSize(drawn.x, drawn.y, floorMirrorMoving.value);
      if (target.width !== size.width || target.height !== size.height) {
        target.setSize(size.width, size.height);
      }
      texels.set(size.width, size.height);
      rotation.extractRotation(camera.matrixWorld);
      ahead.set(0, 0, -1).applyMatrix4(rotation).add(eye);
      // The camera and the point it looks at, both mirrored in the floor.
      mirrored.position.copy(eye).sub(onFloor).reflect(UP).add(onFloor);
      ahead.sub(onFloor).reflect(UP).add(onFloor);
      mirrored.up.set(0, 1, 0).applyMatrix4(rotation).reflect(UP);
      mirrored.lookAt(ahead);
      mirrored.updateMatrixWorld();
      mirrored.matrixWorldInverse.copy(mirrored.matrixWorld).invert();
      mirrored.projectionMatrix.copy(camera.projectionMatrix);
      const projection = mirrored.projectionMatrix.elements;
      // Half the picture per unit of distance across, per unit of depth.
      lens.set((projection[0] ?? 1) / 2, (projection[5] ?? 1) / 2);
      throughFloorOnly.uniforms.lens?.value.set(
        projection[0] ?? 1,
        projection[5] ?? 1,
        projection[8] ?? 0,
        projection[9] ?? 0
      );
      // From the mirrored camera's space into the floor's own.
      throughFloorOnly.uniforms.toFloor?.value
        .copy(floor.matrixWorld)
        .invert()
        .multiply(mirrored.matrixWorld);
      const { width = Infinity, height = Infinity } =
        (floor as Mesh<PlaneGeometry>).geometry?.parameters ?? {};
      throughFloorOnly.uniforms.halfFloor?.value.set(
        width / 2 - UNDER_THE_WALLS,
        height / 2 - UNDER_THE_WALLS
      );

      // Nothing under the floor is drawn: the near plane is tilted to lie in the floor
      // (Lengyel, "Oblique View Frustum Depth Projection and Clipping").
      plane.setFromNormalAndCoplanarPoint(UP, onFloor).applyMatrix4(mirrored.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      corner.set(
        (Math.sign(clip.x) + (projection[8] ?? 0)) / (projection[0] ?? 1),
        (Math.sign(clip.y) + (projection[9] ?? 0)) / (projection[5] ?? 1),
        -1,
        (1 + (projection[10] ?? 0)) / (projection[14] ?? 1)
      );
      clip.multiplyScalar(2 / clip.dot(corner));
      projection[2] = clip.x;
      projection[6] = clip.y;
      projection[10] = clip.z + 1;
      projection[14] = clip.w;
      unproject.copy(mirrored.projectionMatrix).invert();

      const drawnTo = gl.getRenderTarget();
      const shadowsFollowed = gl.shadowMap.autoUpdate;
      const leftOutShown = leftOut?.visible ?? false;
      floor.visible = false;
      if (leftOut) leftOut.visible = false;
      gl.shadowMap.autoUpdate = false;
      gl.setRenderTarget(target);
      gl.clear();
      gl.render(scene, mirrored);
      const cleared = gl.autoClear;
      gl.autoClear = false;
      const part = throughFloorOnly.uniforms.outside;
      if (part) {
        part.value = 0;
        throughFloorOnly.blending = CustomBlending;
        mask.render(gl);
        part.value = 1;
        throughFloorOnly.blending = NoBlending;
        mask.render(gl);
      }
      gl.autoClear = cleared;
      gl.setRenderTarget(drawnTo);
      gl.shadowMap.autoUpdate = shadowsFollowed;
      floor.visible = true;
      if (leftOut) leftOut.visible = leftOutShown;
    },

    dispose() {
      mask.dispose();
      throughFloorOnly.dispose();
      target.dispose();
      depth.dispose();
    },
  };
}
