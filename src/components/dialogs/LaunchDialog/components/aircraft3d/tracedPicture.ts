import {
  BufferAttribute,
  BufferGeometry,
  type Camera,
  CubeCamera,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  type Material,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  type Object3D,
  type PerspectiveCamera,
  PointLight,
  RGBAFormat,
  RectAreaLight,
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
import type { Meters, Milliseconds } from '@/types/units';
import { SCENERY_REACH } from './outdoors';
import { LIGHT_TIGHT, LIT_FACE } from './photometry';
import {
  TRACE_SAMPLES,
  type TraceChoice,
  type TraceProgress,
  type TraceReading,
  tracedPictureSize,
} from './traceSupport';
import { createTracedMaterials } from './tracedMaterials';
import { whiteBalance } from './whiteBalance';

type TracedMaterials = ReturnType<typeof createTracedMaterials>;

/**
 * Nobody turns the view while a picture is traced, so each frame may keep the graphics card
 * busy this long; and the work a frame is given where the card cannot time itself.
 */
const FRAME = { targetMs: 120, untimedSteps: 4_000_000 };
/** A ray is followed through this many bounces: enough for light to get round a hall. */
const BOUNCES = 8;
/** The surroundings are kept as a panorama this size. */
const SURROUNDINGS_PX = { width: 4096, height: 2048, face: 1024 };

/** A traced lamp hangs this far out of its fitting, which would shade it from every ray. */
const CLEAR_OF_FITTING: Meters = 0.6;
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

/** What a sheet that only keeps light out is traced as: a black wall, from either side. */
const BLACK_WALL = new MeshStandardMaterial({ color: 0x000000, roughness: 1, side: DoubleSide });

function lightTight(object: Object3D): object is Mesh {
  return object instanceof Mesh && object.userData[LIGHT_TIGHT] === true;
}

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
 * exactly where the eye saw it, and the light that comes in from it. The sheets that keep a
 * hall light-tight are no part of it: they are traced as walls (see `solidCopy`), and left in
 * they would shut the sky out of the panorama from every side but the door's.
 */
function surroundings(gl: WebGLRenderer, scene: Scene, camera: Camera): DataTexture {
  const hidden: Object3D[] = [];
  eachShown(scene, camera, (object) => {
    if (lightTight(object) || (object instanceof Mesh && traceable(object.material))) {
      hidden.push(object);
    }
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
 * scene where it stands, the sheets that keep a hall light-tight as black walls, and the lamps
 * that are lit. The geometry is shared, under a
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
  const beam = new Vector3();
  const ahead = new Vector3();
  eachShown(scene, camera, (object) => {
    if (lightTight(object)) {
      const wall = new Mesh(object.geometry, BLACK_WALL);
      wall.matrixAutoUpdate = false;
      wall.matrix.copy(object.matrixWorld);
      copy.add(wall);
      return;
    }
    if (object instanceof Mesh && traceable(object.material)) {
      const source = object.geometry as BufferGeometry;
      const geometry = new BufferGeometry();
      geometry.setIndex(source.index);
      // A moving part is a stretch of the corners its buffers hold (see `buildAircraft`): only
      // that stretch is the part. The tracer reads whole buffers, so it is given the stretch.
      const { start, count } = source.drawRange;
      const whole = source.index !== null || !Number.isFinite(count);
      for (const [name, attribute] of Object.entries(source.attributes)) {
        const { itemSize } = attribute;
        geometry.setAttribute(
          name,
          whole
            ? attribute
            : new BufferAttribute(
                (attribute.array as Float32Array).subarray(
                  start * itemSize,
                  (start + count) * itemSize
                ),
                itemSize
              )
        );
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
    at.setFromMatrixPosition(object.matrixWorld);
    if (!(object instanceof SpotLight)) {
      const light = object.clone();
      light.castShadow = false;
      light.position.copy(at);
      copy.add(light);
      if (light instanceof DirectionalLight) {
        light.target.position.setFromMatrixPosition(
          (object as DirectionalLight).target.matrixWorld
        );
        copy.add(light.target);
      }
      return;
    }
    beam.setFromMatrixPosition(object.target.matrixWorld).sub(at).normalize();
    at.addScaledVector(beam, CLEAR_OF_FITTING);
    const faceRadius = object.userData[LIT_FACE] as Meters | undefined;
    if (faceRadius) {
      // A hall lamp is traced as what it is, a round lit face of its own size whose brightness
      // gives the lamp's candela straight below it: its shadows have soft edges, and its light
      // falls off to the side as a flat face's does. (The tracer's own spotlight lit the hall
      // far too dimly once given a size, which left the picture grey.)
      const face = new RectAreaLight(
        object.color,
        object.intensity / (Math.PI * faceRadius ** 2),
        2 * faceRadius,
        2 * faceRadius
      );
      (face as RectAreaLight & { isCircular: boolean }).isCircular = true;
      face.position.copy(at);
      face.lookAt(ahead.copy(at).add(beam));
      copy.add(face);
      return;
    }
    const light = object.clone();
    light.castShadow = false;
    light.position.copy(at);
    light.target.position.setFromMatrixPosition(object.target.matrixWorld);
    copy.add(light, light.target);
  });
  copy.updateMatrixWorld(true);
  return copy;
}

/**
 * The view as a path-traced picture: light followed as it bounces round the hall, in place of
 * the shortcuts the preview draws with. It is traced on a second renderer made for the one
 * picture and thrown away after, so the preview's own drawing is left as it was.
 *
 * @returns the picture as a PNG; null when it was called off or the canvas could not give one
 * @throws when this computer has no WebGPU, or the tracer fails
 */
export async function tracePicture(
  gl: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  options: {
    /**
     * The sky can light what is in view: false inside a hall with its door shut. A tracer shares
     * its rays between the lamps and the sky by how bright each is, with no regard for walls, so
     * a daylit sky that cannot get in would take nearly all of them and leave the lamps' light
     * as grain.
     */
    skyGetsIn: boolean;
    /** The picture's size and how long it is worked on. */
    choice: TraceChoice;
    /**
     * Has the scene's textures hold their decoded pictures again, and resolves to what frees
     * them: the tracer's renderer takes each picture from memory, where the preview keeps none
     * once its own graphics card has it (see `BuiltAircraft.pictures`).
     */
    pictures?: () => Promise<() => void>;
    /**
     * Called once the picture is traced, with the rays this computer followed a millisecond
     * while it was: what the next picture's wait is told from (see `traceEstimate`).
     */
    onPace?: (raysPerMs: number) => void;
    onProgress?: (progress: TraceProgress) => void;
    signal?: AbortSignal;
  }
): Promise<Blob | null> {
  const { skyGetsIn, choice, pictures, onPace, onProgress, signal } = options;
  // All that is read from the preview is read now, in the frame that drew it: its picture is
  // gone from the canvas once the frame is handed over, and the scene may move on.
  const size = tracedPictureSize(gl.domElement, choice.size);
  const samples = TRACE_SAMPLES[choice.quality];
  const drawn = createImageBitmap(gl.domElement);
  const exposure = gl.toneMappingExposure;
  const panorama = surroundings(gl, scene, camera);
  const materials = createTracedMaterials(gl);
  const traced = solidCopy(scene, camera, materials);
  // The sky lights the hall and shows in its paint, but is not itself traced into the picture:
  // a panorama is too coarse to look at, so the preview's own picture shows through there.
  traced.environment = skyGetsIn ? panorama : null;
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
    const [
      { WebGPURenderer, RenderTarget, QuadMesh, MeshBasicNodeMaterial },
      { texture, vec3, vec4 },
      { WebGPUPathTracer, OIDNDenoiser },
      { initUNetFromURL },
      weights,
    ] = await Promise.all([
      import('three/webgpu'),
      import('three/tsl'),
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
    tracer.maxSamples = samples;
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
    // The pace is read between the first rays and the last: before them the card is still
    // being prepared, which the next picture's size and rays have no part in.
    const paced: { first: TraceReading | null; latest: TraceReading | null } = {
      first: null,
      latest: null,
    };
    tracer.addEventListener('progress', (event) => {
      if (event.stage === 'rendering' && event.progress) {
        paced.latest = { done: event.progress, at: performance.now() };
        paced.first ??= paced.latest;
      }
      onProgress?.({ stage: event.stage, done: event.progress });
    });
    const putAway = await pictures?.();
    if (putAway) made.push({ dispose: putAway });
    if (calledOff()) return null;
    await tracer.setScene(traced, eye);
    if (calledOff()) return null;
    const finished = await new Promise<boolean>((resolve) => {
      const step = () => {
        if (calledOff()) {
          // The tracer reads its counts back from the card a few times a second: it is given
          // a moment to finish the read in hand before it is put away, or that read fails loose.
          tracer.pause = true;
          return void setTimeout(() => resolve(false), WIND_DOWN_MS);
        }
        tracer.renderSample();
        if (!tracer.complete) return void requestAnimationFrame(step);
        resolve(true);
      };
      step();
    });
    if (!finished) return null;
    if (paced.first && paced.latest && paced.latest.at > paced.first.at) {
      const rays = size.width * size.height * samples * (paced.latest.done - paced.first.done);
      if (rays > 0) onPace?.(rays / (paced.latest.at - paced.first.at));
    }
    // The traced light goes through the same camera as the preview's: the exposure the preview
    // settled on (see `AutoExposure`), its white balance (see `WhiteBalanceEffect`), then the
    // renderer's tone curve. Both pictures are of the same light in the same units, so where the
    // preview's shortcuts are right the two come out alike. The tracer hands its picture over
    // with each colour already times its cover, which is undone for the balance and the curve.
    const light = new RenderTarget(size.width, size.height, { type: HalfFloatType });
    made.push(light);
    tracer.renderTo(light);
    const seen = texture(light.texture);
    const developed = new MeshBasicNodeMaterial({ transparent: true });
    developed.colorNode = vec4(seen.rgb.div(seen.a.max(1e-4)).mul(vec3(...whiteBalance())), seen.a);
    made.push(developed);
    // A WebGPU canvas keeps its picture only until the frame is handed over: it is drawn and
    // laid over the preview's picture in one go.
    renderer.setRenderTarget(null);
    new QuadMesh(developed).render(renderer);
    const sheet = document.createElement('canvas');
    Object.assign(sheet, size);
    const pen = sheet.getContext('2d');
    if (!pen) return null;
    pen.drawImage(canvas, 0, 0);
    const backdrop = await drawn;
    pen.globalCompositeOperation = 'destination-over';
    pen.drawImage(backdrop, 0, 0, size.width, size.height);
    return await new Promise<Blob | null>((resolve) => sheet.toBlob(resolve, 'image/png'));
  } finally {
    for (const thing of made.reverse()) thing.dispose();
    void drawn.then((backdrop) => backdrop.close());
  }
}
