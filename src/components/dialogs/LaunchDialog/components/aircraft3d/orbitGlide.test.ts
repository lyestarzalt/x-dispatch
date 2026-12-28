import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GLIDE_SEEN_PX, orbitStepPx, stepIsSeen } from './orbitGlide';

// The A330 preview as measured: the camera 40 m from the point it turns round, a 30° lens,
// a canvas 1582 pixels high at rest.
const TARGET = new Vector3(0, 9.5, 0);
const FROM = new Vector3(33.0087, 9.493, -22.6);
const LENS = 30;
const HEIGHT_PX = 1582;

const stepTo = (dx: number) => FROM.clone().add(new Vector3(dx, 0, 0));

describe('orbitStepPx', () => {
  it('measures the tail of a glide as too small to see', () => {
    // Three seconds after letting go, the camera moved a third of a millimetre a frame.
    const px = orbitStepPx(FROM, stepTo(0.0003), TARGET, LENS, HEIGHT_PX);
    expect(px).toBeGreaterThan(0);
    expect(stepIsSeen(px)).toBe(false);
  });

  it('measures the controls’ smallest report, one millimetre, as seen up close', () => {
    // Ten metres from the point it turns round, the controls' threshold slides the picture
    // by a fifth of a pixel: the glide must still be drawn there, or it stalls.
    const near = new Vector3(0, 9.5, 10);
    const px = orbitStepPx(
      near,
      near.clone().add(new Vector3(0.001, 0, 0)),
      TARGET,
      LENS,
      HEIGHT_PX
    );
    expect(stepIsSeen(px)).toBe(true);
  });

  it('measures a turn by hand as many pixels', () => {
    // A drag of one screen point turns the camera by 2π / 1130 of a turn.
    const radius = FROM.distanceTo(TARGET);
    const px = orbitStepPx(FROM, stepTo(radius * ((2 * Math.PI) / 1130)), TARGET, LENS, HEIGHT_PX);
    expect(px).toBeGreaterThan(5);
  });

  it('is zero when the camera did not move', () => {
    expect(orbitStepPx(FROM, FROM.clone(), TARGET, LENS, HEIGHT_PX)).toBe(0);
    expect(stepIsSeen(0)).toBe(false);
  });

  it('leaves less than a pixel of glide once its steps are no longer seen', () => {
    // The glide keeps nineteen twentieths of its step each frame.
    let step = GLIDE_SEEN_PX * 0.99;
    let left = 0;
    for (let i = 0; i < 1000; i++) left += step *= 0.95;
    expect(left).toBeLessThan(1);
  });
});
