import {
  BufferGeometry,
  type Camera,
  CubeCamera,
  DataTexture,
  DirectionalLight,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  type Material,
  Mesh,
  type MeshStandardMaterial,
  NeutralToneMapping,
  type Object3D,
  type PerspectiveCamera,
  PointLight,
  RGBAFormat,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SpotLight,
  Vector3,
  WebGLCubeRenderTarget,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { Milliseconds } from '@/types/units';
import { SCENERY_REACH } from './outdoors';
import type { TraceProgress } from './traceSupport';
import { createTracedMaterials } from './tracedMaterials';

type TracedMaterials = ReturnType<typeof createTracedMaterials>;

/**
 * Rays followed for every pixel of the picture. Few, for a path tracer: what grain they leave is
 * taken out by a denoiser, which costs seconds where the rays to do without it cost minutes.
 */
const SAMPLES = 32;
/** A traced picture is this long on its long side: every pixel costs, and it has no jagged edges to hide. */
const LONG_SIDE_PX = 2560;
/**
 * Nobody turns the view while a picture is traced, so each frame may keep the graphics card
 * busy this long; and the work a frame is given where the card cannot time itself.
 */
const FRAME = { targetMs: 120, untimedSteps: 4_000_000 };
/** A ray is followed through this many bounces: enough for light to get round a hall. */
const BOUNCES = 8;
/** The surroundings are kept as a panorama this size. */
const SURROUNDINGS_PX = { width: 4096, height: 2048, face: 1024 };

/** A traced lamp hangs this far below where it is drawn from, and is this big. */
const LAMP = { clearOfFitting: 0.6, radius: 0.25 };
/** A tracer that is called off is left this long to finish what it has in hand. */
const WIND_DOWN_MS: Milliseconds = 600;
const UNWRAP_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;
/** A cube map laid out as a panorama, in the layout three reads an equirectangular map by. */
const UNWRAP_FRAGMENT = /* glsl */ `
uniform samplerCube cube;
varying vec2 vUv;
void main() {
	float around = ( vUv.x - 0.5 ) * 6.2831853;
	float up = ( vUv.y - 0.5 ) * 3.1415927;
	vec3 direction = vec3( cos( up ) * cos( around ), sin( up ), cos( up ) * sin( around ) );
	gl_FragColor = vec4( textureCube( cube, direction ).rgb, 1.0 );
}
`;

function traceable(material: Material | Material[]): material is MeshStandardMaterial {
  return !Array.isArray(material) && (material as MeshStandardMaterial).isMeshStandardMaterial;
}

/** Every object that is drawn, with whatever it stands in. */
function eachShown(root: Object3D, camera: Camera, visit: (object: Object3D) => void): void {
  if (!root.visible) return;
  if (root.layers.test(camera.layers)) visit(root);
  for (const child of root.children) eachShown(child, camera, visit);
}

/**
 * What a path tracer cannot follow rays through (the sky, the apron, whatever is drawn by a
 * shader of its own) as a panorama seen from the camera: the backdrop of the traced picture,
 * exactly where the eye saw it, and the light that comes in from it.
 */
function surroundings(gl: WebGLRenderer, scene: Scene, camera: Camera): DataTexture {
  const hidden: Object3D[] = [];
  eachShown(scene, camera, (object) => {
    if (object instanceof Mesh && traceable(object.material)) hidden.push(object);
  });
  for (const object of hidden) object.visible = false;
  const cube = new WebGLCubeRenderTarget(SURROUNDINGS_PX.face, { type: HalfFloatType });
  const around = new CubeCamera(0.5, SCENERY_REACH, cube);
  camera.getWorldPosition(around.position);
  around.update(gl, scene);
  for (const object of hidden) object.visible = true;

  const { width, height } = SURROUNDINGS_PX;
  const flat = new WebGLRenderTarget(width, height, { type: HalfFloatType, depthBuffer: false });
  const unwrap = new ShaderMaterial({
    uniforms: { cube: { value: cube.texture } },
    vertexShader: UNWRAP_VERTEX,
    fragmentShader: UNWRAP_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(unwrap);
  const drawnTo = gl.getRenderTarget();
  gl.setRenderTarget(flat);
  quad.render(gl);
  const pixels = new Uint16Array(width * height * 4);
  gl.readRenderTargetPixels(flat, 0, 0, width, height, pixels);
  gl.setRenderTarget(drawnTo);
  quad.dispose();
  unwrap.dispose();
  flat.dispose();
  cube.dispose();

  const panorama = new DataTexture(pixels, width, height, RGBAFormat, HalfFloatType);
  panorama.mapping = EquirectangularReflectionMapping;
  panorama.colorSpace = LinearSRGBColorSpace;
  panorama.minFilter = panorama.magFilter = LinearFilter;
  panorama.wrapS = RepeatWrapping;
  panorama.needsUpdate = true;
  return panorama;
}

/**
 * The scene as a path tracer takes it: every solid thing with its own material, flat in one
 * scene where it stands, and the lamps that are lit. The area light in the door is left out: it
 * stands in for the sky, which lights the traced hall by itself. The geometry is shared, under a
 * wrapper of its own so that what the tracer adds to it never reaches the preview.
 */
export function solidCopy(
  scene: Scene,
  camera: Camera,
  materials: Pick<TracedMaterials, 'of'>
): Scene {
  scene.updateMatrixWorld(true);
  const copy = new Scene();
  const at = new Vector3();
  eachShown(scene, camera, (object) => {
    if (object instanceof Mesh && traceable(object.material)) {
      const source = object.geometry as BufferGeometry;
      const geometry = new BufferGeometry();
      geometry.setIndex(source.index);
      for (const [name, attribute] of Object.entries(source.attributes)) {
        geometry.setAttribute(name, attribute);
      }
      for (const group of source.groups) {
        geometry.addGroup(group.start, group.count, group.materialIndex);
      }
      const mesh = new Mesh(geometry, materials.of(object.material));
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(object.matrixWorld);
      copy.add(mesh);
      return;
    }
    const lit =
      (object instanceof SpotLight ||
        object instanceof DirectionalLight ||
        object instanceof PointLight) &&
      object.intensity > 0;
    if (!lit) return;
    const light = object.clone();
    light.castShadow = false;
    light.position.copy(at.setFromMatrixPosition(object.matrixWorld));
    copy.add(light);
    if (light instanceof SpotLight || light instanceof DirectionalLight) {
      const aimed = (object as SpotLight | DirectionalLight).target;
      light.target.position.setFromMatrixPosition(aimed.matrixWorld);
      copy.add(light.target);
    }
    if (light instanceof SpotLight) {
      // A lamp sits inside its fitting, which would shade it from every ray: it is hung just
      // clear of it, and given the size of a real lamp so that its shadows have soft edges.
      const down = light.target.position.clone().sub(light.position).normalize();
      light.position.addScaledVector(down, LAMP.clearOfFitting);
      (light as SpotLight & { radius: number }).radius = LAMP.radius;
    }
  });
  copy.updateMatrixWorld(true);
  return copy;
}

/**
 * The view as a path-traced picture: light followed as it bounces round the hall, in place of
 * the shortcuts the preview draws with. It is traced on a second renderer made for the one
 * picture and thrown away after, so the preview's own drawing is left as it was.
 *
 * @param skyGain how much brighter the sky lights the hall than it is drawn outside the door
 * @returns the picture as a PNG; null when it was called off or the canvas could not give one
 * @throws when this computer has no WebGPU, or the tracer fails
 */
export async function tracePicture(
  gl: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  options: {
    skyGain: number;
    onProgress?: (progress: TraceProgress) => void;
    signal?: AbortSignal;
  }
): Promise<Blob | null> {
  const { skyGain, onProgress, signal } = options;
  // All that is read from the preview is read now, in the frame that drew it: its picture is
  // gone from the canvas once the frame is handed over, and the scene may move on.
  const { width, height } = gl.domElement;
  const scale = Math.min(1, LONG_SIDE_PX / Math.max(width, height));
  const size = { width: Math.round(width * scale), height: Math.round(height * scale) };
  const drawn = createImageBitmap(gl.domElement);
  const exposure = gl.toneMappingExposure;
  const panorama = surroundings(gl, scene, camera);
  const materials = createTracedMaterials(gl);
  const traced = solidCopy(scene, camera, materials);
  // The sky lights the hall and shows in its paint, but is not itself traced into the picture:
  // a panorama is too coarse to look at, so the preview's own picture shows through there.
  traced.environment = panorama;
  traced.environmentIntensity = skyGain;
  traced.background = null;
  const eye = camera.clone();
  camera.getWorldPosition(eye.position);
  camera.getWorldQuaternion(eye.quaternion);
  // The preview shifts its lens a little for every frame it gathers: the picture looks straight.
  eye.updateProjectionMatrix();
  eye.updateMatrixWorld(true);

  // Whatever was made so far is put away on every way out, called off or not.
  const made: { dispose: () => void }[] = [panorama, materials];
  const calledOff = () => signal?.aborted ?? false;
  try {
    if (calledOff()) return null;
    const [{ WebGPURenderer }, { WebGPUPathTracer, OIDNDenoiser }, { initUNetFromURL }, weights] =
      await Promise.all([
        import('three/webgpu'),
        import('three-gpu-pathtracer/webgpu'),
        import('oidn-webgpu'),
        import('@/assets/denoiser/rt_hdr_alb_nrm.tza?url'),
      ]);
    if (calledOff()) return null;
    const canvas = document.createElement('canvas');
    const renderer = new WebGPURenderer({
      canvas,
      antialias: false,
      alpha: true,
      trackTimestamp: true,
    });
    made.push(renderer);
    await renderer.init();
    if (calledOff()) return null;
    if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) {
      throw new Error('WebGPU is not available');
    }
    renderer.setPixelRatio(1);
    renderer.setSize(size.width, size.height, false);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = exposure;

    const tracer = new WebGPUPathTracer(renderer);
    made.push(tracer);
    tracer.maxSamples = SAMPLES;
    tracer.maxBounces = BOUNCES;
    tracer.targetFrameTime = FRAME.targetMs;
    tracer.frameBudget = FRAME.untimedSteps;
    tracer.dynamicLowRes = false;
    tracer.renderDelay = 0;
    tracer.fadeDuration = 0;
    const denoiser = new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: weights.default });
    // A denoiser that fails is done without: the picture is finished with the grain left in.
    denoiser.addEventListener('error', () => tracer.setDenoiser(null));
    tracer.setDenoiser(denoiser);
    tracer.addEventListener('progress', (event) => {
      onProgress?.({ stage: event.stage, done: event.progress });
    });
    await tracer.setScene(traced, eye);
    if (calledOff()) return null;
    return await new Promise<Blob | null>((resolve) => {
      const step = () => {
        if (calledOff()) {
          // The tracer reads its counts back from the card a few times a second: it is given
          // a moment to finish the read in hand before it is put away, or that read fails loose.
          tracer.pause = true;
          return void setTimeout(() => resolve(null), WIND_DOWN_MS);
        }
        tracer.renderSample();
        if (!tracer.complete) return void requestAnimationFrame(step);
        // A WebGPU canvas keeps its picture only until the frame is handed over: it is laid
        // over the preview's picture now.
        const sheet = document.createElement('canvas');
        Object.assign(sheet, size);
        const pen = sheet.getContext('2d');
        if (!pen) return resolve(null);
        pen.drawImage(canvas, 0, 0);
        void drawn.then((backdrop) => {
          pen.globalCompositeOperation = 'destination-over';
          pen.drawImage(backdrop, 0, 0, size.width, size.height);
          backdrop.close();
          sheet.toBlob(resolve, 'image/png');
        });
      };
      step();
    });
  } finally {
    for (const thing of made.reverse()) thing.dispose();
    void drawn.then((backdrop) => backdrop.close());
  }
}
