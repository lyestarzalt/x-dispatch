import { describe, expect, it } from 'vitest';
import { distanceNm } from '@/lib/utils/geomath';
import { aircraftViewPose } from './viewPose';

const egll = { latitude: 51.4706, longitude: -0.4619 };

describe('aircraftViewPose', () => {
  it('looks straight at an aircraft on the ground', () => {
    const pose = aircraftViewPose(egll, 0, 400, 90, 60, 900, 36.87);
    expect(pose.center).toEqual([egll.longitude, egll.latitude]);
    expect(pose.bearing).toBe(90);
    // 400 m from the camera, which on a 900 px view is 1,350 px: 0.3 m a pixel, zoom 17.3
    // at Heathrow's latitude.
    expect(pose.zoom).toBeCloseTo(17.33, 1);
  });

  it('aims beyond an aircraft in the air and pulls back by its height', () => {
    // 10 km up, seen at 60 degrees: the ground point is 17.3 km on, to the north.
    const pose = aircraftViewPose(egll, 10_000, 400, 0, 60, 900, 36.87);
    expect(pose.center[1]).toBeGreaterThan(egll.latitude);
    expect(pose.center[0]).toBeCloseTo(egll.longitude, 6);
    expect(distanceNm(egll.latitude, egll.longitude, pose.center[1], pose.center[0])).toBeCloseTo(
      17_320 / 1852,
      1
    );
    // The camera is 20.4 km from that point: a zoom the ground has imagery for.
    expect(pose.zoom).toBeCloseTo(11.65, 1);
  });
});
