import { SpotLight, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { luxInScene } from './photometry';
import { RIM_OVER_KEY, createStudioRig } from './studioRig';

const KEY_LUX = 300;

function rigged(eye: Vector3, subject: Vector3, size: number, lux = KEY_LUX) {
  const rig = createStudioRig();
  rig.aim(eye, subject, size, lux);
  const [key, , rim] = rig.objects as [SpotLight, unknown, SpotLight];
  return { key, rim, objects: rig.objects };
}

/** The light a spot gives a point on its axis: E = I / d². */
const onAxis = (spot: SpotLight, at: Vector3) =>
  spot.intensity / spot.position.distanceToSquared(at);

describe('createStudioRig', () => {
  // Camera ahead of the nose, looking back along the aircraft.
  const eye = new Vector3(0, 2, -20);
  const subject = new Vector3(0, 2, -5);

  it('keys the subject at the key asked for however far back the camera stands', () => {
    for (const back of [10, 40]) {
      const { key } = rigged(new Vector3(0, 2, -5 - back), subject, 4);
      expect(onAxis(key, subject)).toBeCloseTo(luxInScene(KEY_LUX), 6);
    }
  });

  it('puts the key on the camera left and above, the rim behind and a stop over', () => {
    const { key, rim } = rigged(eye, subject, 4);
    // Looking towards +z, the camera's left is +x.
    expect(key.position.x).toBeGreaterThan(0);
    expect(key.position.y).toBeGreaterThan(subject.y);
    expect(key.position.z).toBeLessThan(subject.z);
    expect(rim.position.z).toBeGreaterThan(subject.z);
    expect(rim.position.x).toBeLessThan(0);
    expect(onAxis(rim, subject)).toBeCloseTo(luxInScene(RIM_OVER_KEY * KEY_LUX), 6);
  });

  it('throws no shadow, which would take a texture unit from every surface', () => {
    const { objects } = rigged(eye, subject, 4);
    for (const lamp of objects) expect(lamp.castShadow).toBe(false);
  });

  it('goes dark when out', () => {
    const { key, rim } = rigged(eye, subject, 4, 0);
    expect(key.intensity).toBe(0);
    expect(rim.intensity).toBe(0);
  });
});
