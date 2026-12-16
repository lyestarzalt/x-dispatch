import {
  type Camera,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  NearestFilter,
  type Object3D,
  PerspectiveCamera,
  Plane,
  type Scene,
  Vector2,
  Vector3,
  Vector4,
  type WebGLProgramParametersWithUniforms,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';

/**
 * The mirrored picture is drawn at this share of the view's width and height: the floor shows
 * it blurred wherever it is not glossy, and a quarter of the pixels is enough for that.
 */
const MIRROR_SHARE = 0.5;
/** It never has more pixels than this, so a large window costs no more than a small one. */
const MOST_MIRROR_PX = 1024 * 1024;
const UP = new Vector3(0, 1, 0);

export interface FloorMirror {
  /** Given to the floor's material as `onBeforeCompile`: adds the reflection to its shading. */
  patch: (shader: WebGLProgramParametersWithUniforms) => void;
  /** Draws the scene as the floor sees it. Called before every frame the floor is drawn in. */
  capture: (gl: WebGLRenderer, scene: Scene, camera: Camera, floor: Object3D) => void;
  dispose: () => void;
}

/** The mirrored picture's size for a view of this size, in pixels. */
export function mirrorSize(width: number, height: number): { width: number; height: number } {
  const share = Math.min(MIRROR_SHARE, Math.sqrt(MOST_MIRROR_PX / Math.max(1, width * height)));
  return {
    width: Math.max(1, Math.round(width * share)),
    height: Math.max(1, Math.round(height * share)),
  };
}

/**
 * A level floor as a mirror. The scene is drawn once more from the camera's mirror image under
 * the floor, and that picture is the light the floor reflects: the material's own physically
 * based shading weighs it, by the angle and the roughness, as it would any reflected light.
 * A rough floor blurs it by the spread of its microfacets over the distance the light still has
 * to go below the floor, read from the mirrored picture's depth: sharp where a tyre stands on
 * the floor, softer up the fuselage.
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

  return {
    patch(shader) {
      shader.uniforms.floorMirror = { value: target.texture };
      shader.uniforms.floorMirrorDepth = { value: depth };
      shader.uniforms.floorMirrorView = { value: mirrored.matrixWorldInverse };
      shader.uniforms.floorMirrorProjection = { value: mirrored.projectionMatrix };
      shader.uniforms.floorMirrorUnproject = { value: unproject };
      shader.uniforms.floorMirrorTexels = { value: texels };
      shader.uniforms.floorMirrorLens = { value: lens };
      shader.vertexShader =
        `uniform mat4 floorMirrorView;\nvarying vec3 vFloorMirror;\n${shader.vertexShader}`.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvFloorMirror = ( floorMirrorView * modelMatrix * vec4( transformed, 1.0 ) ).xyz;'
        );
      shader.fragmentShader = `uniform sampler2D floorMirror;
uniform sampler2D floorMirrorDepth;
uniform mat4 floorMirrorProjection;
uniform mat4 floorMirrorUnproject;
uniform vec2 floorMirrorTexels;
uniform vec2 floorMirrorLens;
varying vec3 vFloorMirror;
${shader.fragmentShader}`.replace(
        '#include <lights_fragment_end>',
        /* glsl */ `{
          vec4 onFloor = floorMirrorProjection * vec4( vFloorMirror, 1.0 );
          vec2 at = onFloor.xy / onFloor.w * 0.5 + 0.5;
          // Where the reflected ray meets the scene, in the mirrored camera's view.
          float z = texture2D( floorMirrorDepth, at ).r * 2.0 - 1.0;
          vec4 hit = floorMirrorUnproject * vec4( at * 2.0 - 1.0, z, 1.0 );
          hit.xyz /= hit.w;
          float beyond = distance( hit.xyz, vFloorMirror );
          // Picture widths per metre at that distance from the camera.
          vec2 perMetre = floorMirrorLens / max( -hit.z, 1e-3 );
          // The grain of the floor tilts the reflected ray twice as far as it tilts the surface.
          at += ( normal.xy - nonPerturbedNormal.xy ) * 2.0 * beyond * perMetre;
          // A GGX microfacet lobe spreads the reflected ray by about twice its alpha.
          float alpha = material.roughness * material.roughness;
          float spread = 2.0 * alpha * beyond * perMetre.y * floorMirrorTexels.y;
          radiance = textureLod( floorMirror, at, log2( max( 1.0, 2.0 * spread ) ) ).rgb;
        }
        #include <lights_fragment_end>`
      );
    },

    capture(gl, scene, camera, floor) {
      onFloor.setFromMatrixPosition(floor.matrixWorld);
      eye.setFromMatrixPosition(camera.matrixWorld);
      // A camera under the floor sees no reflection in it.
      if (eye.y <= onFloor.y) return;
      gl.getDrawingBufferSize(drawn);
      const size = mirrorSize(drawn.x, drawn.y);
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
      floor.visible = false;
      gl.shadowMap.autoUpdate = false;
      gl.setRenderTarget(target);
      gl.clear();
      gl.render(scene, mirrored);
      gl.setRenderTarget(drawnTo);
      gl.shadowMap.autoUpdate = shadowsFollowed;
      floor.visible = true;
    },

    dispose() {
      target.dispose();
      depth.dispose();
    },
  };
}
