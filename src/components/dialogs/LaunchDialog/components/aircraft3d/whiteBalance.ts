import { Effect } from 'postprocessing';
import { Uniform, Vector3 } from 'three';
import type { Nits } from '@/types/units';
import { type Radiance, luminance } from './metering';
import { SCENE_PER_NIT } from './photometry';

/**
 * How far the eye takes a light's colour for white, from 0 (not at all) to 1 (fully): the degree
 * of adaptation of the CIECAM02 colour appearance model for an average surround, by the
 * brightness the eye is adapted to. In daylight a white sheet looks white under a blue sky; by
 * lamplight at night it keeps some of the lamp's colour.
 */
export function adaptation(adapting: Nits): number {
  return 1 - Math.exp(-(Math.max(0, adapting) + 42) / 92) / 3.6;
}

/**
 * A camera balances no light further than this: each colour's gain stays within this factor,
 * which covers candle light to deep shade (about 2000 K to 20 000 K).
 */
const MOST_GAIN = 4;

/**
 * The gain on each of the camera's three colours that takes this light for white, as far as
 * the eye would (see `adaptation`): von Kries scaling, the white balance of a camera. Light of
 * the illuminant's own colour comes out grey of the same brightness, so the exposure stands.
 *
 * @param illuminant the light on the subject, in scene units
 */
export function whiteBalanceGains(illuminant: Radiance): [number, number, number] {
  const brightness = luminance(illuminant);
  if (!(brightness > 0)) return [1, 1, 1];
  const degree = adaptation(brightness / SCENE_PER_NIT);
  const gain = (channel: number) =>
    Math.min(
      MOST_GAIN,
      Math.max(1 / MOST_GAIN, (degree * brightness) / Math.max(channel, 1e-12) + 1 - degree)
    );
  return [gain(illuminant[0]), gain(illuminant[1]), gain(illuminant[2])];
}

/** The camera's white balance, shared by everything that makes a picture of the scene. */
const balance = new Vector3(1, 1, 1);

/** Sets the camera's white balance for the light on the subject; none (null) leaves colours as they are. */
export function setWhiteBalance(illuminant: Radiance | null): void {
  const [red, green, blue] = illuminant ? whiteBalanceGains(illuminant) : [1, 1, 1];
  balance.set(red, green, blue);
}

/** The gains now set (see `setWhiteBalance`). */
export function whiteBalance(): [number, number, number] {
  return [balance.x, balance.y, balance.z];
}

const BALANCE = /* glsl */ `
uniform vec3 gains;
void mainImage( const in vec4 inputColor, const in vec2 uv, out vec4 outputColor ) {
	outputColor = vec4( inputColor.rgb * gains, inputColor.a );
}
`;

/**
 * The camera's white balance as a step of the picture's effects, before its tone curve: every
 * light in the scene keeps its real colour (a clear sky is blue, a sodium lamp orange), and
 * this is the one place the picture's colour cast is set, as `AutoExposure` is for its
 * brightness.
 */
export class WhiteBalanceEffect extends Effect {
  constructor() {
    super('WhiteBalanceEffect', BALANCE, { uniforms: new Map([['gains', new Uniform(balance)]]) });
  }
}
