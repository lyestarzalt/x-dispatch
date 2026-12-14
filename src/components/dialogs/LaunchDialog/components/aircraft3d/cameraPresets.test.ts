import { describe, expect, it } from 'vitest';
import { type CameraFrame, outsideRadius, poseBetween, presetPose } from './cameraPresets';

const frame: CameraFrame = {
  distance: 20,
  eyeHeight: 1.7,
  targetY: 1.7,
  steepestPhi: 0.25,
  ceiling: null,
  doorDistance: 43,
};

describe('presetPose', () => {
  it('stands at eye height for the views taken standing', () => {
    expect(presetPose('front', frame)).toEqual({ theta: Math.PI, phi: Math.PI / 2, radius: 20 });
    expect(presetPose('rear', frame).theta).toBe(0);
    expect(presetPose('side', frame).theta).toBeCloseTo(Math.PI / 2);
  });

  it('looks down from as steep as the camera may go for the top view', () => {
    expect(presetPose('top', frame).phi).toBe(0.25);
  });

  it('keeps the top view under the ceiling', () => {
    const pose = presetPose('top', { ...frame, ceiling: 11.7 });
    const height = frame.targetY + pose.radius * Math.cos(pose.phi);
    expect(height).toBeCloseTo(11.7);
    expect(presetPose('top', { ...frame, ceiling: 100 }).radius).toBe(20);
  });

  it('stands beyond the door for the outside view, head-on', () => {
    const pose = presetPose('outside', frame);
    expect(pose.theta).toBe(Math.PI);
    expect(pose.radius).toBeGreaterThan(43);
    expect(pose.radius).toBe(outsideRadius(frame));
  });

  it('falls back to head-on at the framing distance when there is no door', () => {
    expect(presetPose('outside', { ...frame, doorDistance: null })).toEqual(
      presetPose('front', frame)
    );
  });
});

describe('poseBetween', () => {
  const a = { theta: toTheta(170), phi: 1, radius: 10 };
  const b = { theta: toTheta(-170), phi: 1.5, radius: 30 };
  function toTheta(degrees: number): number {
    return (degrees * Math.PI) / 180;
  }

  it('starts and ends on the two poses', () => {
    expect(poseBetween(a, b, 0)).toEqual(a);
    expect(poseBetween(a, b, 1).radius).toBe(30);
    expect(poseBetween(a, b, 1).phi).toBe(1.5);
  });

  it('turns the shorter way round', () => {
    // 170 to -170 degrees is 20 degrees through 180, not 340 back through 0.
    expect(poseBetween(a, b, 0.5).theta).toBeCloseTo(Math.PI);
  });
});
