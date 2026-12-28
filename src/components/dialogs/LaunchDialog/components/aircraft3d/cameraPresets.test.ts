import { describe, expect, it } from 'vitest';
import {
  type CameraFrame,
  HANGAR_SCALES,
  NATURAL_LENS,
  WIDEST_LENS,
  framingDistance,
  hangarScaleFor,
  lensToFrame,
  openingView,
  outsideRadius,
  poseBetween,
  presetPose,
  roomInHall,
  steepestUnder,
} from './cameraPresets';

const frame: CameraFrame = {
  distance: 20,
  framing: 20,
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

describe('the lens and the room to step back', () => {
  // X-Plane's maintenance hangar is 88 m by 86 m inside.
  const room = roomInHall(88, 86);

  it('keeps the natural lens when the camera can step back to the framing distance', () => {
    expect(lensToFrame(40, 40)).toBeCloseTo(NATURAL_LENS);
    expect(lensToFrame(40, 80)).toBeLessThan(NATURAL_LENS);
  });

  it('widens the lens when a wall keeps the camera close, and no further than the widest', () => {
    expect(lensToFrame(76, 34)).toBeGreaterThan(55);
    expect(lensToFrame(200, 10)).toBe(WIDEST_LENS);
  });

  it('opens a light aircraft inside the hall and an airliner out on the apron', () => {
    // Cessna 172: 11 m span. Airbus A320: 37.6 m long. Boeing 777-200ER: 63.7 m long.
    expect(openingView(11, room)).toBe('quarter');
    expect(openingView(37.6, room)).toBe('quarter');
    expect(openingView(63.7, room)).toBe('outside');
    // Without X-Plane's hangar the stand-in hall is built to the aircraft's size.
    expect(openingView(63.7, null)).toBe('quarter');
  });

  it('stands the outside view far enough back to see an airliner whole', () => {
    const framing = framingDistance(63.7);
    const outside = outsideRadius({ ...frame, framing });
    expect(outside).toBeCloseTo(framing);
    expect(lensToFrame(framing, outside ?? 0)).toBeCloseTo(NATURAL_LENS);
    // A light aircraft is seen from just beyond the door, as before.
    expect(outsideRadius(frame)).toBe(57);
  });
});

describe('steepestUnder', () => {
  it('keeps the camera under a ceiling however far back it stands', () => {
    for (const radius of [20, 57, 99]) {
      const phi = steepestUnder(12, 5, radius);
      expect(5 + radius * Math.cos(phi)).toBeCloseTo(12);
    }
  });

  it('lets a camera that cannot reach the ceiling look from straight above', () => {
    expect(steepestUnder(12, 5, 4)).toBe(0);
  });
});

describe('hangarScaleFor', () => {
  // X-Plane's hall: 88.8 m across, 86.9 m deep, 24.2 m to the ridge.
  const hall = { width: 88.8, depth: 86.9, height: 24.2 };

  it('keeps X-Plane hangar as it is for a light aircraft', () => {
    // A Cessna 172: 11 m span, 2.7 m high.
    expect(hangarScaleFor(11, 2.7, hall)).toBe(1);
  });

  it('enlarges it for a narrow-body, so the camera can step back far enough', () => {
    // A 737-800 is 39.5 m long, an A321 44.5 m.
    expect(hangarScaleFor(39.5, 12.5, hall)).toBe(1.5);
    expect(hangarScaleFor(44.5, 11.8, hall)).toBe(1.5);
  });

  it('enlarges it most for a wide-body', () => {
    // A 777-300ER is 73.9 m long, an A380 spans 79.8 m.
    expect(hangarScaleFor(73.9, 18.5, hall)).toBe(2.5);
    expect(hangarScaleFor(79.8, 24.1, hall)).toBe(2.5);
  });

  it('gives the camera its whole framing distance in the hall it picks', () => {
    for (const reach of [20, 30, 39.5, 44.5, 60, 79.8]) {
      const scale = hangarScaleFor(reach, 10, hall);
      expect(roomInHall(hall.width * scale, hall.depth * scale)).toBeGreaterThanOrEqual(
        framingDistance(reach)
      );
    }
  });

  it('enlarges it for a tail the trusses would cut, whatever the length', () => {
    // A short aircraft with a tall fin: under the trusses at 13.3 m only in a larger hall.
    expect(hangarScaleFor(20, 15, hall)).toBeGreaterThan(1);
  });

  it('stops at the largest hall', () => {
    expect(hangarScaleFor(120, 30, hall)).toBe(HANGAR_SCALES.at(-1));
  });
});
