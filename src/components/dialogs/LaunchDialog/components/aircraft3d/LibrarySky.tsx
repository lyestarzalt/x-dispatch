import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  AtmosphereParameters,
  type PrecomputedTextures,
  PrecomputedTexturesGenerator,
  SkyLightProbe,
  SkyMaterial,
  getSunLightColor,
} from '@takram/three-atmosphere';
import { Ellipsoid } from '@takram/three-geospatial';
import {
  Color,
  FloatType,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import logger from '@/lib/utils/loggerRenderer';
import type { Degrees, Meters } from '@/types/units';
import type { Direction, Rgb } from './atmosphere';
import { skyDrawnElsewhere } from './outdoors';
import { SCENE_PER_NIT } from './photometry';
import { type ClearSky, extinctionFor } from './skyLook';

const LUMA = new Vector3(0.2126, 0.7152, 0.0722);
const M_PER_KM = 1000;
const UP = new Vector3(0, 1, 0);
/** Where the sky just above the horizon is read, and at how many bearings round it. */
const LOW_SKY: { altitude: Degrees; bearings: number } = { altitude: 1.7, bearings: 8 };

/**
 * The air of Bruneton's precomputed scattering with its haze set to a visibility, giving light
 * on the preview's scale. The library's pictures are luminance over that of a sun of unit
 * radiance: times that luminance they are cd/m², and times the preview's scale its units. The
 * haze is what the air takes out per kilometre at the ground, less what its molecules already do.
 */
function airFor(visibility: Meters): AtmosphereParameters {
  const clear = AtmosphereParameters.DEFAULT;
  const scale = LUMA.dot(clear.sunRadianceToLuminance) * SCENE_PER_NIT;
  const haze = Math.max(extinctionFor(visibility) * M_PER_KM - clear.rayleighScattering.y, 0);
  const scattered = clear.mieScattering.x / clear.mieExtinction.x;
  return new AtmosphereParameters({
    solarIrradiance: clear.solarIrradiance.clone().multiplyScalar(scale),
    mieExtinction: new Vector3().setScalar(haze),
    mieScattering: new Vector3().setScalar(haze * scattered),
  });
}

interface Air {
  parameters: AtmosphereParameters;
  textures: PrecomputedTextures;
}

/** The tables of each visibility asked for, kept for as long as the renderer lives. */
const tables = new WeakMap<WebGLRenderer, Map<number, Promise<Air>>>();

function airTables(gl: WebGLRenderer, visibility: Meters): Promise<Air> {
  const kept = tables.get(gl) ?? new Map<number, Promise<Air>>();
  tables.set(gl, kept);
  const key = Math.round(visibility);
  let air = kept.get(key);
  if (!air) {
    const parameters = airFor(visibility);
    const from = performance.now();
    air = new PrecomputedTexturesGenerator(gl).update(parameters).then((textures) => {
      logger.info(`sky tables for ${key} m in ${Math.round(performance.now() - from)} ms`);
      return { parameters, textures };
    });
    kept.set(key, air);
  }
  return air;
}

function createSky() {
  // The sun's disc and the moon are drawn by the preview's own sky (see `outdoors`).
  const material = new SkyMaterial({ ground: false, sun: false, moon: false });
  // The scene's origin at 0° N 0° E: only up and the sun's place matter to the sky.
  const toECEF = new Matrix4();
  const origin = new Vector3(Ellipsoid.WGS84.radii.x, 0, 0);
  Ellipsoid.WGS84.getNorthUpEastFrame(origin, toECEF);
  material.worldToECEFMatrix.copy(toECEF);
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.visible = false;
  const probe = new SkyLightProbe();
  probe.worldToECEFMatrix.copy(toECEF);
  const alone = new Scene();
  const lens = new PerspectiveCamera(2, 1, 0.1, 10);
  const pixel = new WebGLRenderTarget(1, 1, { type: FloatType });
  const read = new Float32Array(4);
  const sunECEF = new Vector3();
  const light = new Color();
  const onGround = new Vector3();
  let air: Air | null = null;
  return {
    mesh,
    show(next: Air | null) {
      air = next;
      if (next) {
        material.uniforms.ATMOSPHERE = next.parameters.toUniform();
        Object.assign(material, next.textures);
      }
      mesh.visible = next !== null;
      skyDrawnElsewhere.value = next ? 1 : 0;
    },
    aim(sun: Direction) {
      material.sunDirection.set(...sun).transformDirection(toECEF);
    },
    /** The sun's light, the sky's light on level ground and the sky above the horizon. */
    measure(gl: WebGLRenderer, sun: Direction): ClearSky | null {
      if (!air) return null;
      sunECEF.set(...sun).transformDirection(toECEF);
      material.sunDirection.copy(sunECEF);
      getSunLightColor(
        air.textures.transmittanceTexture,
        origin,
        sunECEF,
        light,
        undefined,
        air.parameters
      );
      const beam: Rgb = sun[1] > 0 ? [light.r, light.g, light.b] : [0, 0, 0];
      probe.irradianceTexture = air.textures.irradianceTexture;
      probe.sunDirection.copy(sunECEF);
      probe.update();
      probe.sh.getIrradianceAt(UP, onGround);
      const lowSky: Rgb = [0, 0, 0];
      const drawnTo = gl.getRenderTarget();
      const parent = mesh.parent;
      alone.add(mesh);
      const tilt = (LOW_SKY.altitude * Math.PI) / 180;
      for (let i = 0; i < LOW_SKY.bearings; i++) {
        const round = (i / LOW_SKY.bearings) * 2 * Math.PI;
        lens.position.set(0, 2, 0);
        lens.lookAt(
          Math.sin(round) * Math.cos(tilt),
          2 + Math.sin(tilt),
          Math.cos(round) * Math.cos(tilt)
        );
        lens.updateMatrixWorld();
        gl.setRenderTarget(pixel);
        gl.clear();
        gl.render(alone, lens);
        gl.readRenderTargetPixels(pixel, 0, 0, 1, 1, read);
        for (let c = 0; c < 3; c++) {
          lowSky[c] = (lowSky[c] ?? 0) + Math.max(read[c] ?? 0, 0) / LOW_SKY.bearings;
        }
      }
      if (parent) parent.add(mesh);
      else alone.remove(mesh);
      gl.setRenderTarget(drawnTo);
      return {
        sun: beam,
        onGround: [Math.max(onGround.x, 0), Math.max(onGround.y, 0), Math.max(onGround.z, 0)],
        lowSky,
      };
    },
    dispose() {
      material.dispose();
      mesh.geometry.dispose();
      pixel.dispose();
    },
  };
}

interface LibrarySkyProps {
  /** Towards the sun, in the scene. */
  sun: Direction;
  visibility: Meters;
  /** Called with what the sky gives once its tables are made, and again when the sun moves. */
  onMeasured: (clear: ClearSky | null) => void;
}

/**
 * The clear sky behind everything, from precomputed atmospheric scattering (Bruneton), with what
 * it gives the ground measured from the same tables so that the two agree.
 */
export function LibrarySky({ sun, visibility, onMeasured }: LibrarySkyProps) {
  const gl = useThree((state) => state.gl);
  const built = useMemo(() => createSky(), []);
  useEffect(() => () => built.dispose(), [built]);
  const [x, y, z] = sun;

  useEffect(() => {
    let gone = false;
    airTables(gl, visibility)
      .then((air) => {
        if (gone) return;
        built.show(air);
        onMeasured(built.measure(gl, [x, y, z]));
      })
      .catch((error: unknown) => logger.warn('sky tables failed', error));
    return () => {
      gone = true;
    };
  }, [gl, visibility, built, onMeasured, x, y, z]);
  useEffect(
    () => () => {
      built.show(null);
      onMeasured(null);
    },
    [built, onMeasured]
  );

  useFrame(() => built.aim([x, y, z]));

  return <primitive object={built.mesh} />;
}
