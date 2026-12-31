import { parseMetar } from 'metar-taf-parser';
import { describe, expect, it } from 'vitest';
import { cameraDistancePx, cameraInScene } from '@/lib/airportBuildings/detailReach';
import {
  CLEAR_AIR_VISIBILITY_M,
  TOWER_LOWEST_EYE_M,
  airColour,
  reportedVisibilityM,
  seenThroughAir,
  towerEyeHeightM,
  towerViewPose,
} from './towerView';

describe('towerEyeHeightM', () => {
  it('reads the viewpoint height as feet', () => {
    expect(towerEyeHeightM(200)).toBeCloseTo(60.96, 2);
  });

  it('never stands the camera on the apron', () => {
    expect(towerEyeHeightM(0)).toBe(TOWER_LOWEST_EYE_M);
    expect(towerEyeHeightM(Number.NaN)).toBe(TOWER_LOWEST_EYE_M);
  });
});

describe('towerViewPose', () => {
  it('leaves the camera standing at the tower, at eye height', () => {
    const viewHeightPx = 900;
    const fov = 36.87;
    const eyeM = 60;
    for (const [bearing, pitch] of [
      [0, 82],
      [135, 60],
      [270, 87],
    ] as const) {
      // One world unit is taken as one metre, with the tower at the origin.
      const pose = towerViewPose({ x: 0, y: 0 }, eyeM, bearing, pitch, viewHeightPx, fov);
      const distanceM = cameraDistancePx(viewHeightPx, fov) / (2 ** pose.zoom * 512);
      const eye = cameraInScene(
        { x: pose.center.x, z: pose.center.y },
        distanceM,
        pose.bearing,
        pose.pitch
      );
      expect(eye.x).toBeCloseTo(0, 6);
      expect(eye.z).toBeCloseTo(0, 6);
      expect(eye.y).toBeCloseTo(eyeM, 6);
    }
  });

  it('looks further out as the view levels', () => {
    const near = towerViewPose({ x: 0, y: 0 }, 60, 0, 60, 900, 36.87);
    const far = towerViewPose({ x: 0, y: 0 }, 60, 0, 85, 900, 36.87);
    // North is up the map: y falls.
    expect(far.center.y).toBeLessThan(near.center.y);
    expect(far.zoom).toBeLessThan(near.zoom);
  });
});

describe('reportedVisibilityM', () => {
  it('reads metres and statute miles', () => {
    expect(reportedVisibilityM(parseMetar('EGLL 301220Z 24008KT 0800 FG OVC002 06/06 Q1021'))).toBe(
      800
    );
    expect(
      reportedVisibilityM(parseMetar('KJFK 301251Z 04010KT 1/2SM FG OVC002 06/06 A3012'))
    ).toBeCloseTo(804.67, 1);
  });

  it('takes the end of the scale as clear air', () => {
    for (const raw of [
      'EGLL 301220Z 24008KT 9999 FEW040 12/06 Q1021',
      'EGLL 301220Z 24008KT CAVOK 12/06 Q1021',
      'KJFK 301251Z 04010KT 10SM FEW250 12/06 A3012',
    ]) {
      expect(reportedVisibilityM(parseMetar(raw))).toBe(CLEAR_AIR_VISIBILITY_M);
    }
    expect(reportedVisibilityM(null)).toBe(CLEAR_AIR_VISIBILITY_M);
  });
});

describe('seenThroughAir', () => {
  it('leaves 2% of a thing at the reported visibility', () => {
    expect(seenThroughAir(800, 800)).toBeCloseTo(0.02, 3);
    expect(seenThroughAir(0, 800)).toBe(1);
  });
});

describe('airColour', () => {
  it('is pale by day and dark at night', () => {
    expect(airColour(0)[0]).toBeGreaterThan(0.7);
    expect(airColour(1)[0]).toBeLessThan(0.1);
  });
});
