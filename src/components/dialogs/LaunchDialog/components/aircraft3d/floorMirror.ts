import {
  type Camera,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  type Object3D,
  PerspectiveCamera,
  Plane,
  type Scene,
  Vector3,
  Vector4,
  type WebGLProgramParametersWithUniforms,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';

/** Side of the mirrored picture, in pixels. */
const MIRROR_PX = 1024;
/**
 * A rough patch of floor reads the mirrored picture this many sizes down, which blurs it: the
 * sealer is glossy where it pooled and dull where the concrete shows through.
 */
const BLUR_LEVELS = 4;
/** How far the floor's grain bends the reflection, as a share of the picture. */
const RIPPLE = 0.04;
/**
 * How fast the reflection fades as the view turns from glancing to straight down. A bare
 * surface falls with the fifth power; a floor under a coat of sealer holds on longer.
 */
const GLANCE_FALLOFF = 3;
const UP = new Vector3(0, 1, 0);
/** Maps clip space (-1 to 1) onto a texture (0 to 1). */
const TO_TEXTURE = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

export interface FloorMirror {
  /** Given to the floor's material as `onBeforeCompile`: adds the reflection to its shading. */
  patch: (shader: WebGLProgramParametersWithUniforms) => void;
  /** Draws the scene as the floor sees it. Called before every frame the floor is drawn in. */
  capture: (gl: WebGLRenderer, scene: Scene, camera: Camera, floor: Object3D) => void;
  dispose: () => void;
}

/**
 * A level floor as a mirror. The scene is drawn once more from the camera's mirror image under
 * the floor, and the floor adds that picture to its own light the way a sealed surface does:
 * faint looking straight down, strong at a glancing angle, blurred where the surface is rough.
 */
export function createFloorMirror(): FloorMirror {
  const target = new WebGLRenderTarget(MIRROR_PX, MIRROR_PX, {
    type: HalfFloatType,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: true,
  });
  const textureMatrix = new Matrix4();
  const mirrored = new PerspectiveCamera();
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
      shader.uniforms.floorMirrorMatrix = { value: textureMatrix };
      shader.vertexShader =
        `uniform mat4 floorMirrorMatrix;\nvarying vec4 vFloorMirror;\n${shader.vertexShader}`.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvFloorMirror = floorMirrorMatrix * vec4( transformed, 1.0 );'
        );
      shader.fragmentShader =
        `uniform sampler2D floorMirror;\nvarying vec4 vFloorMirror;\n${shader.fragmentShader}`.replace(
          '#include <lights_fragment_end>',
          /* glsl */ `#include <lights_fragment_end>
        {
          vec2 at = vFloorMirror.xy / vFloorMirror.w + ( normal.xy - nonPerturbedNormal.xy ) * ${RIPPLE.toFixed(3)};
          vec3 seen = textureLod( floorMirror, at, material.roughness * ${BLUR_LEVELS.toFixed(1)} ).rgb;
          float facing = saturate( dot( geometryNormal, geometryViewDir ) );
          float glance = 0.04 + 0.96 * pow( 1.0 - facing, ${GLANCE_FALLOFF.toFixed(1)} );
          reflectedLight.indirectSpecular = mix( reflectedLight.indirectSpecular, seen * glance, 1.0 - material.roughness * material.roughness );
        }`
        );
    },

    capture(gl, scene, camera, floor) {
      onFloor.setFromMatrixPosition(floor.matrixWorld);
      eye.setFromMatrixPosition(camera.matrixWorld);
      // A camera under the floor sees no reflection in it.
      if (eye.y <= onFloor.y) return;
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
      textureMatrix
        .copy(TO_TEXTURE)
        .multiply(mirrored.projectionMatrix)
        .multiply(mirrored.matrixWorldInverse)
        .multiply(floor.matrixWorld);

      // Nothing under the floor is drawn: the near plane is tilted to lie in the floor
      // (Lengyel, "Oblique View Frustum Depth Projection and Clipping").
      plane.setFromNormalAndCoplanarPoint(UP, onFloor).applyMatrix4(mirrored.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const projection = mirrored.projectionMatrix.elements;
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
    },
  };
}
