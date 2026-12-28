import { describe, expect, it } from 'vitest';
import { EARTH_RADIUS_M, toRadians } from '@/lib/utils/geomath/sphere';
import { aircraftViewPose } from './viewPose';

/** London Heathrow in the map's world: the world is one unit across, y grows southward. */
const EGLL = { x: 0.49873, y: 0.34045 };
/** One metre in world units at Heathrow's latitude, 51.4706°N. */
const METRE = 1 / (2 * Math.PI * EARTH_RADIUS_M * Math.cos(toRadians(51.4706)));
/** MapLibre's vertical field of view, and a map 900 px high. */
const FOV = 36.87;
const VIEW_PX = 900;

const pose = (heightM: number, distanceM: number, bearing: number, pitch: number) =>
  aircraftViewPose(EGLL, heightM * METRE, distanceM * METRE, bearing, pitch, VIEW_PX, FOV);

describe('aircraftViewPose', () => {
  it('looks at an aircraft on the ground itself, from 400 m at zoom 17.33', () => {
    const view = pose(0, 400, 30, 60);
    expect(view.center).toEqual(EGLL);
    expect(view.zoom).toBeCloseTo(17.33, 2);
    expect(view.bearing).toBe(30);
    expect(view.pitch).toBe(60);
  });

  it('looks at the ground 19 km beyond an aircraft at 11,000 m, along the bearing', () => {
    // Tilted 60°, the line of sight meets the ground 11,000 × tan 60° = 19,053 m on.
    const north = pose(11_000, 400, 0, 60);
    expect(north.center.x).toBeCloseTo(EGLL.x, 12);
    expect((EGLL.y - north.center.y) / METRE).toBeCloseTo(19_053, 0);
    const east = pose(11_000, 400, 90, 60);
    expect((east.center.x - EGLL.x) / METRE).toBeCloseTo(19_053, 0);
    expect(east.center.y).toBeCloseTo(EGLL.y, 12);
  });

  it('pulls back for the height: 3,000 m up the camera is 6,400 m from the ground point', () => {
    // 3,000 / cos 60° = 6,000 m down the line of sight, and 400 m short of the aircraft.
    expect(pose(3_000, 400, 0, 60).zoom).toBeCloseTo(17.33 - Math.log2(6_400 / 400), 2);
  });

  it('stays further from an aircraft at cruise, which the map would cut away at 400 m', () => {
    // 11,000 m up the line of sight is 22,000 m long and the map draws from 1.4% of it on.
    // The camera keeps 2.5% of the whole way: 564 m from the aircraft, 22,564 m in all.
    expect(pose(11_000, 400, 0, 60).zoom).toBeCloseTo(17.33 - Math.log2(22_564 / 400), 2);
  });

  it('looks straight down with no tilt', () => {
    const view = pose(3_000, 400, 45, 0);
    expect(view.center.x).toBeCloseTo(EGLL.x, 12);
    expect(view.center.y).toBeCloseTo(EGLL.y, 12);
    expect(view.zoom).toBeCloseTo(17.33 - Math.log2(3_400 / 400), 2);
  });
});
