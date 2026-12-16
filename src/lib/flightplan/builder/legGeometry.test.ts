import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { magneticToTrue, trueToMagnetic } from '@/lib/magvar';
import { parseCIFP } from '@/lib/parsers/nav/cifpParser';
import type { Degrees } from '@/lib/utils/geomath';
import { crossTrackStatus } from '@/lib/utils/geomath';
import type { ResolvedProcedureWaypoint } from '@/types/navigation';
import { bearingDeg, destinationPoint, greatCircleNm, pathDistanceNm } from './geometry';
import { builtProcedurePaths, procedureGeometry, procedurePath } from './legGeometry';

const norm180 = (deg: number): number => (((deg % 360) + 540) % 360) - 180;

const wp = (over: Partial<ResolvedProcedureWaypoint>): ResolvedProcedureWaypoint => ({
  fixId: 'FIX',
  fixRegion: 'EH',
  fixType: 'E',
  pathTerminator: 'TF',
  course: null,
  distance: null,
  altitude: null,
  speed: null,
  speedDescriptor: null,
  turnDirection: null,
  recNavaid: null,
  recNavaidRegion: null,
  theta: null,
  rho: null,
  arcRadius: null,
  centerFix: null,
  centerFixRegion: null,
  verticalAngle: null,
  rnp: null,
  holdTimeMin: null,
  isMissedApproach: false,
  latitude: 0,
  longitude: 0,
  resolved: true,
  ...over,
});

// EHEH RW21, the SID that drew a full circle: straight ahead to a fix just past
// the runway, then a published right turn onto the next.
const RW21 = {
  name: '21',
  latitude: 51.45939,
  longitude: 5.38489,
  headingDeg: 212,
  lengthNm: 1.35,
};
const wood1s = [
  wp({
    fixId: 'EH597',
    pathTerminator: 'CF',
    course: 212,
    distance: 1,
    latitude: 51.4354,
    longitude: 5.358,
  }),
  wp({
    fixId: 'EH598',
    pathTerminator: 'CF',
    course: 341,
    turnDirection: 'R',
    latitude: 51.4827,
    longitude: 5.3319,
  }),
  wp({ fixId: 'EH556', latitude: 51.53, longitude: 5.28 }),
];

describe('procedurePath', () => {
  it('follows a close first fix without circling back', () => {
    const path = procedurePath(wood1s, {
      start: { position: { latitude: 51.44089, longitude: 5.36416 }, trackDeg: 212 },
    });
    const last = path[path.length - 1]!;
    expect(last.latitude).toBeCloseTo(51.53, 3);
    // A wrapped turn circle would nearly double the flown distance.
    const direct =
      greatCircleNm(path[0]!, { latitude: 51.4354, longitude: 5.358 }) +
      greatCircleNm(
        { latitude: 51.4354, longitude: 5.358 },
        { latitude: 51.4827, longitude: 5.3319 }
      ) +
      greatCircleNm({ latitude: 51.4827, longitude: 5.3319 }, last);
    expect(pathDistanceNm(path)).toBeLessThan(direct + 3);
    // The track never jumps: every turn is drawn as an arc.
    for (let i = 2; i < path.length; i++) {
      const a = bearingDeg(path[i - 2]!, path[i - 1]!);
      const b = bearingDeg(path[i - 1]!, path[i]!);
      const diff = Math.abs(a - b);
      expect(Math.min(diff, 360 - diff)).toBeLessThan(35);
    }
  });

  it('draws altitude legs to length on the published course and honours the turn after', () => {
    // Climb runway heading to 3000, then a published left turn direct to a fix behind-right,
    // the long way round.
    const legs = [
      wp({
        fixId: '',
        pathTerminator: 'VA',
        course: 210,
        resolved: false,
        altitude: { descriptor: '+', altitude1: 3000, altitude2: null },
      }),
      wp({
        fixId: 'BACK',
        pathTerminator: 'DF',
        turnDirection: 'L',
        latitude: 51.52,
        longitude: 5.45,
      }),
    ];
    const start = { position: { latitude: 51.44, longitude: 5.36 }, trackDeg: 212 };
    const path = procedurePath(legs, { start });
    // 3000 ft at 600 ft/nm (LNM's gradient, ours was 300 - half real): five miles straight,
    // on the published course exactly (LNM flies legTrueCourse(), never the previous track).
    expect(greatCircleNm(start.position, path[0]!)).toBeCloseTo(5, 0);
    expect(bearingDeg(start.position, path[0]!)).toBeCloseTo(
      magneticToTrue(210 as Degrees, start.position.latitude, start.position.longitude),
      0
    );
    // The published left turn is kept even though the fix lies to the right.
    const exitTrack = bearingDeg(path[1]!, path[2]!);
    const turned = ((exitTrack - 212 + 540) % 360) - 180;
    expect(turned).toBeLessThan(0);
    expect(path[path.length - 1]!.longitude).toBeCloseTo(5.45, 3);
  });

  it('draws fix-to-fix legs as straight lines with no synthetic fly-by arc (LNM paints leg.line as is)', () => {
    // LNM's paintProcedureSegment: a TF/CF/DF leg without a published turn direction is one
    // straight line from the previous leg's end to the fix. No turn radius is ever invented.
    const path = procedurePath([
      wp({ fixId: 'A', latitude: 52, longitude: 5 }),
      wp({ fixId: 'B', latitude: 52, longitude: 5.3 }),
      wp({ fixId: 'C', latitude: 51.8, longitude: 5.3 }),
    ]);
    expect(path).toEqual([
      { latitude: 52, longitude: 5 },
      { latitude: 52, longitude: 5.3 },
      { latitude: 51.8, longitude: 5.3 },
    ]);
  });

  it('marks a published turn with a small sub-NM hint, not a wide arc swinging past the fix', () => {
    // EHAM I36C SUGOL transition, real coordinates: SUGOL -> SPL (the VOR on the field) -> AM280
    // with a published right turn at SPL. LNM's paintProcedureTurn leaves 0.5 NM for a small
    // bezier at the fix and then runs straight; a 2 NM-radius tangent arc swung 2 NM east over
    // the airport before heading south-west, which is the loop that showed on the map.
    const SUGOL = { latitude: 52.525511111, longitude: 3.96735 };
    const SPL = { latitude: 52.332138889, longitude: 4.749888889 };
    const AM280 = { latitude: 52.24775, longitude: 4.59625 };
    const path = procedurePath([
      wp({ fixId: 'SUGOL', pathTerminator: 'IF', ...SUGOL }),
      wp({ fixId: 'SPL', ...SPL }),
      wp({ fixId: 'AM280', turnDirection: 'R', ...AM280 }),
    ]);
    const splIndex = path.findIndex(
      (p) =>
        Math.abs(p.latitude - SPL.latitude) < 1e-6 && Math.abs(p.longitude - SPL.longitude) < 1e-6
    );
    expect(splIndex).toBeGreaterThan(0);
    const after = path.slice(splIndex);
    // The hint stays within a mile of the fix, and the whole leg is barely longer than direct.
    for (const p of after)
      expect(greatCircleNm(SPL, p)).toBeLessThan(greatCircleNm(SPL, AM280) + 0.01);
    expect(Math.max(...after.slice(1, -1).map((p) => greatCircleNm(SPL, p)))).toBeLessThan(1);
    expect(pathDistanceNm(after)).toBeLessThan(greatCircleNm(SPL, AM280) + 0.6);
    // It still bends to the right of the inbound track, as published.
    const inbound = bearingDeg(SUGOL, SPL);
    const first = bearingDeg(SPL, after[1]!);
    expect(((first - inbound + 540) % 360) - 180).toBeGreaterThan(0);
  });

  it('measures the first SID climb from the runway elevation, unclamped (LNM: altDiff / 600)', () => {
    const legs = [
      wp({
        fixId: '',
        pathTerminator: 'CA',
        course: 212,
        resolved: false,
        altitude: { descriptor: '+', altitude1: 9000, altitude2: null },
      }),
    ];
    const start = { position: { latitude: 51.44, longitude: 5.36 }, trackDeg: 212 };
    // 9000 ft from a 1200 ft runway is 7800 ft, 13 NM at 600 ft/NM.
    const path = procedurePath(legs, { start, runwayElevationFt: 1200 });
    expect(greatCircleNm(start.position, path[0]!)).toBeCloseTo(13, 1);
    // Without the elevation the full altitude counts, and nothing caps it at 20 NM.
    const legsHigh = [
      wp({
        fixId: '',
        pathTerminator: 'CA',
        course: 212,
        resolved: false,
        altitude: { descriptor: '+', altitude1: 15000, altitude2: null },
      }),
    ];
    expect(greatCircleNm(start.position, procedurePath(legsHigh, { start })[0]!)).toBeCloseTo(
      25,
      1
    );
  });

  it('starts a STAR at its first fix with no synthetic entry', () => {
    const path = procedurePath([
      wp({ fixId: 'A', latitude: 52, longitude: 5 }),
      wp({ fixId: 'B', latitude: 51.8, longitude: 5.2 }),
    ]);
    expect(path[0]).toEqual({ latitude: 52, longitude: 5 });
    expect(path[path.length - 1]).toEqual({ latitude: 51.8, longitude: 5.2 });
  });

  it('draws a real constant-radius arc for an RF leg, not a straight turn', () => {
    const center = { latitude: 40, longitude: -80 };
    const radiusNm = 10;
    const start = destinationPoint(center, 0, radiusNm); // due north of center
    const fix = destinationPoint(center, 90, radiusNm); // due east of center
    const legs = [
      wp({
        fixId: 'ARC1',
        pathTerminator: 'RF',
        turnDirection: 'R',
        centerFix: 'CTR',
        centerFixRegion: 'ZZ',
        centerFixLatitude: center.latitude,
        centerFixLongitude: center.longitude,
        latitude: fix.latitude,
        longitude: fix.longitude,
      }),
    ];
    const path = procedurePath(legs, { start: { position: start, trackDeg: 90 } });
    // A real arc stays on the circle; a straight chord would cut inside it.
    for (const p of path) {
      expect(greatCircleNm(center, p)).toBeCloseTo(radiusNm, 1);
    }
    expect(path.length).toBeGreaterThan(2);
  });

  it('draws a real DME arc for an AF leg, anchored on the recommended navaid', () => {
    const navaid = { latitude: 40, longitude: -80 };
    const radiusNm = 15;
    const start = destinationPoint(navaid, 0, radiusNm);
    const fix = destinationPoint(navaid, 90, radiusNm);
    const legs = [
      wp({
        fixId: 'ARC2',
        pathTerminator: 'AF',
        turnDirection: 'R',
        recNavaid: 'NAV',
        recNavaidRegion: 'ZZ',
        recNavaidLatitude: navaid.latitude,
        recNavaidLongitude: navaid.longitude,
        rho: radiusNm,
        latitude: fix.latitude,
        longitude: fix.longitude,
      }),
    ];
    const path = procedurePath(legs, { start: { position: start, trackDeg: 90 } });
    for (const p of path) {
      expect(greatCircleNm(navaid, p)).toBeCloseTo(radiusNm, 1);
    }
  });

  it('crosses the real DME ring around the recommended navaid for a distance leg, not a flat guess from the start', () => {
    const navaid = { latitude: 40, longitude: -80 };
    const start = { latitude: 40 - 20 / 60, longitude: -80 }; // 20 NM south of the navaid
    const legs = [
      wp({
        fixId: '',
        pathTerminator: 'CD',
        course: null,
        distance: 25,
        recNavaid: 'NAV',
        recNavaidRegion: 'ZZ',
        recNavaidLatitude: navaid.latitude,
        recNavaidLongitude: navaid.longitude,
      }),
    ];
    const path = procedurePath(legs, { start: { position: start, trackDeg: 0 } });
    const target = path[path.length - 1]!;
    expect(greatCircleNm(navaid, target)).toBeCloseTo(25, 1);
  });

  it('runs an FD leg from its own fix along its course to the DME ring (LNM: start = fixPos)', () => {
    // The previous leg ended 20 NM south of the navaid, but the FD leg is anchored on its own
    // fix 10 NM south of it; the ring crossing is computed along the course from that fix.
    const navaid = { latitude: 40, longitude: -80 };
    const prevEnd = destinationPoint(navaid, 180, 20);
    const fix = destinationPoint(navaid, 180, 10);
    const legs = [
      wp({
        fixId: 'FIXA',
        pathTerminator: 'FD',
        course: trueToMagnetic(0 as Degrees, fix.latitude, fix.longitude),
        distance: 25,
        recNavaid: 'NAV',
        recNavaidRegion: 'ZZ',
        recNavaidLatitude: navaid.latitude,
        recNavaidLongitude: navaid.longitude,
        ...fix,
      }),
    ];
    const path = procedurePath(legs, { start: { position: prevEnd, trackDeg: 0 } });
    const target = path[path.length - 1]!;
    expect(greatCircleNm(navaid, target)).toBeCloseTo(25, 1);
    expect(target.latitude).toBeGreaterThan(navaid.latitude); // crossed north of the station
  });

  it('draws nothing for a CD leg whose DME ring cannot be located (LNM leaves the leg line invalid)', () => {
    const legs = [
      wp({ fixId: '', pathTerminator: 'CD', course: null, distance: 5, resolved: false }),
    ];
    const path = procedurePath(legs, {
      start: { position: { latitude: 40, longitude: -80 }, trackDeg: 0 },
    });
    expect(path).toEqual([]);
  });

  it('runs an FC leg from its fix for the published distance along the published course', () => {
    const fix = { latitude: 40, longitude: -80 };
    const legs = [
      wp({
        fixId: 'FIXA',
        pathTerminator: 'FC',
        course: trueToMagnetic(90 as Degrees, fix.latitude, fix.longitude),
        distance: 5,
        ...fix,
      }),
    ];
    const path = procedurePath(legs);
    expect(path).toHaveLength(2);
    expect(path[0]).toEqual(fix);
    expect(greatCircleNm(fix, path[1]!)).toBeCloseTo(5, 1);
    expect(bearingDeg(fix, path[1]!)).toBeCloseTo(90, 0);
  });

  it('joins a CF leg from far off its course by a 45-degree intercept onto the course, not a direct line to the fix', () => {
    // LNM's COURSE_TO_FIX block: when the previous position is more than 1 NM off the leg's
    // inbound course line, it intersects a 45-degree radial from there with the course and
    // draws previous -> intercept -> fix.
    const prevStart = { latitude: 40, longitude: -80.5 };
    const prevEnd = { latitude: 40, longitude: -80 };
    const fix = { latitude: 41, longitude: -79 };
    const legs = [
      wp({ fixId: 'P', pathTerminator: 'IF', ...prevStart }),
      wp({ fixId: 'Q', ...prevEnd }),
      wp({
        fixId: 'F',
        pathTerminator: 'CF',
        course: trueToMagnetic(360 as Degrees, fix.latitude, fix.longitude),
        distance: 20,
        ...fix,
      }),
    ];
    const path = procedurePath(legs);
    expect(path).toHaveLength(4);
    const intercept = path[2]!;
    // On the course line through the fix, short of it, reached on a 45-degree cut.
    expect(Math.abs(crossTrackStatus(intercept, fix, 180 as Degrees).crossTrackNm)).toBeLessThan(
      0.1
    );
    expect(intercept.latitude).toBeLessThan(fix.latitude);
    expect(intercept.latitude).toBeGreaterThan(fix.latitude - 20 / 60);
    expect(bearingDeg(prevEnd, intercept)).toBeCloseTo(45, 0);
  });

  it('draws a course reversal onto a CF leg as a bow to the start of its course, not an intercept', () => {
    // Heading east, then a CF leg with a westbound course to a fix behind: LNM treats anything
    // over 150 degrees as a reversal, flies to the start of the course (fix + distance back)
    // and the painter connects the gap with a smooth bezier bow when a turn is published.
    const prevStart = { latitude: 40, longitude: -80.5 };
    const prevEnd = { latitude: 40, longitude: -80 };
    const fix = { latitude: 40.1, longitude: -80.5 };
    const legs = [
      wp({ fixId: 'P', pathTerminator: 'IF', ...prevStart }),
      wp({ fixId: 'Q', ...prevEnd }),
      wp({
        fixId: 'F',
        pathTerminator: 'CF',
        turnDirection: 'L',
        course: trueToMagnetic(270 as Degrees, fix.latitude, fix.longitude),
        distance: 10,
        ...fix,
      }),
    ];
    const path = procedurePath(legs);
    expect(path[path.length - 1]).toEqual(fix);
    const afterQ = path.slice(1);
    expect(afterQ.length).toBeGreaterThan(5); // the bow is sampled, not a single corner
    for (let i = 1; i < afterQ.length - 1; i++) {
      const a = bearingDeg(afterQ[i - 1]!, afterQ[i]!);
      const b = bearingDeg(afterQ[i]!, afterQ[i + 1]!);
      expect(Math.abs(((b - a + 540) % 360) - 180)).toBeLessThan(70);
    }
    // Reaches the start of the course line (10 NM east of the fix) before running in to the fix.
    const courseStart = destinationPoint(fix, 90, 10);
    expect(Math.min(...afterQ.map((p) => greatCircleNm(courseStart, p)))).toBeLessThan(1.2);
  });

  it('offsets a CR leg with a published turn 2 NM to the side before intercepting (LNM parallel line)', () => {
    // Like the plain CR case (station 6 NM to the right of the track this time, so the shifted
    // crossing still clears LNM's 1.5 NM minimum), but with a left turn published: LNM intersects
    // from a course line shifted 2 NM to the right (where a left turn onto course would leave the
    // aircraft) and starts the leg there.
    const start = { latitude: 40, longitude: -80 };
    const onTrack = destinationPoint(start, 100, 15);
    const navaid = destinationPoint(onTrack, 190, 6);
    const theta = trueToMagnetic(
      bearingDeg(navaid, onTrack) as Degrees,
      navaid.latitude,
      navaid.longitude
    );
    const legs = [
      wp({
        fixId: '',
        pathTerminator: 'CR',
        turnDirection: 'L',
        course: null,
        theta,
        recNavaid: 'NAV',
        recNavaidRegion: 'ZZ',
        recNavaidLatitude: navaid.latitude,
        recNavaidLongitude: navaid.longitude,
      }),
    ];
    const path = procedurePath(legs, { start: { position: start, trackDeg: 100 } });
    const target = path[path.length - 1]!;
    // Still on the radial, but 2 NM right of the original track line.
    expect(
      Math.abs(norm180(bearingDeg(navaid, target) - bearingDeg(navaid, onTrack)))
    ).toBeLessThan(1.5);
    expect(crossTrackStatus(target, start, 100 as Degrees).crossTrackNm).toBeCloseTo(2, 0);
  });

  it('enters an AF arc by a straight stub out to the DME ring when the previous leg ended off it', () => {
    // LNM: if the entry position is more than 0.5 NM off the published rho, the arc starts at
    // the point on the ring in the direction of that position (correctedArc) and a straight
    // line leads there.
    const navaid = { latitude: 40, longitude: -80 };
    const radiusNm = 15;
    const start = destinationPoint(navaid, 0, 12); // 3 NM inside the ring, due north
    const fix = destinationPoint(navaid, 90, radiusNm);
    const legs = [
      wp({
        fixId: 'ARC2',
        pathTerminator: 'AF',
        turnDirection: 'R',
        recNavaid: 'NAV',
        recNavaidRegion: 'ZZ',
        recNavaidLatitude: navaid.latitude,
        recNavaidLongitude: navaid.longitude,
        rho: radiusNm,
        ...fix,
      }),
    ];
    const path = procedurePath(legs, { start: { position: start, trackDeg: 90 } });
    const entry = path[0]!;
    expect(greatCircleNm(navaid, entry)).toBeCloseTo(radiusNm, 1);
    expect(bearingDeg(navaid, entry)).toBeCloseTo(0, 0);
    for (const p of path) expect(greatCircleNm(navaid, p)).toBeCloseTo(radiusNm, 1);
  });

  it("intercepts the next leg's real published course for a CI leg, not a fixed-length guess", () => {
    // The fix sits south of the eastbound track, so its 200-degree inbound course (approached
    // from the north-north-east) crosses the track *short* of the fix - a genuine intercept,
    // not an overshoot that would rightly be clipped to the fix itself.
    const start = { latitude: 40, longitude: -80 };
    const nextFix = { latitude: 39.8, longitude: -79.5 };
    const legs = [
      wp({ fixId: '', pathTerminator: 'CI', course: null }),
      wp({
        fixId: 'NEXT',
        pathTerminator: 'TF',
        course: 200,
        latitude: nextFix.latitude,
        longitude: nextFix.longitude,
      }),
    ];
    const path = procedurePath(legs, { start: { position: start, trackDeg: 90 } });
    const nextCourseTrue = magneticToTrue(200 as Degrees, nextFix.latitude, nextFix.longitude);
    // The intercept point sits on the next leg's course line (and isn't the fix itself). It's
    // preceded by the turn arc onto it, so locate it by that property rather than by index.
    const onNextCourse = path.filter(
      (p) =>
        greatCircleNm(p, nextFix) > 0.01 &&
        Math.abs(crossTrackStatus(p, nextFix, nextCourseTrue).crossTrackNm) < 0.1
    );
    expect(onNextCourse.length).toBeGreaterThan(0);
  });

  it('intercepts the real published radial from the recommended navaid for a CR leg', () => {
    // A point 15 NM ahead on the flown track (heading 100 - 090/270 is the great-circle's own
    // latitude apex and must be avoided), with the navaid offset 3 NM to the side of it. The
    // navaid's own radial aimed back at that point crosses the track there, 3 NM from the
    // navaid - comfortably inside atools' accepted 1.5-200 NM intercept-distance window.
    const start = { latitude: 40, longitude: -80 };
    const onTrack = destinationPoint(start, 100, 15);
    const navaid = destinationPoint(onTrack, 190, 3);
    const radialTrueToOnTrack = bearingDeg(navaid, onTrack);
    const thetaMagnetic = trueToMagnetic(
      radialTrueToOnTrack as Degrees,
      navaid.latitude,
      navaid.longitude
    );
    const legs = [
      wp({
        fixId: '',
        pathTerminator: 'CR',
        course: null,
        theta: thetaMagnetic,
        recNavaid: 'NAV',
        recNavaidRegion: 'ZZ',
        recNavaidLatitude: navaid.latitude,
        recNavaidLongitude: navaid.longitude,
      }),
    ];
    const path = procedurePath(legs, { start: { position: start, trackDeg: 100 } });
    const target = path[path.length - 1]!;
    expect(target.latitude).toBeCloseTo(onTrack.latitude, 2);
    expect(target.longitude).toBeCloseTo(onTrack.longitude, 2);
  });

  it('draws a course line for FM/VM instead of dropping the leg entirely', () => {
    const start = { latitude: 40, longitude: -80 };
    const legs = [wp({ fixId: '', pathTerminator: 'FM', course: null })];
    const path = procedurePath(legs, { start: { position: start, trackDeg: 90 } });
    expect(path.length).toBeGreaterThan(0);
  });

  it("clips a CI intercept to the next (FM) leg's own endpoint instead of overshooting to the raw course crossing", () => {
    // DAAG's ILS Z 23 missed approach, real coordinates: the CI leg's course crosses the FM
    // leg's published radial from ALR about 10 NM past ALR, but the FM leg itself only runs 3 NM
    // (no published distance -> atools' hardcoded fallback) from ALR along that radial. atools
    // clips the CI leg to the FM leg's own far end instead of drawing the full ~8 NM overshoot
    // to the raw crossing point - and the FM leg itself then contributes nothing further (it's
    // already been reached).
    const ALR = { latitude: 36.690997222, longitude: 3.215480556 };
    const legs = [
      wp({ fixId: '', pathTerminator: 'CI', course: 313.0, speedDescriptor: '-', speed: 190 }),
      wp({
        fixId: 'ALR',
        fixType: 'D',
        pathTerminator: 'FM',
        recNavaid: 'ALR',
        recNavaidRegion: 'DA',
        course: 343.0,
        altitude: { descriptor: '+', altitude1: 2470, altitude2: null },
        latitude: ALR.latitude,
        longitude: ALR.longitude,
      }),
    ];
    const start = { position: { latitude: 36.76301, longitude: 3.27615 }, trackDeg: 231 };
    const path = procedurePath(legs, { start });

    const fmCourseTrue = magneticToTrue(343 as Degrees, ALR.latitude, ALR.longitude);
    const fmEnd = destinationPoint(ALR, fmCourseTrue, 3);
    const last = path[path.length - 1]!;
    expect(last.latitude).toBeCloseTo(fmEnd.latitude, 2);
    expect(last.longitude).toBeCloseTo(fmEnd.longitude, 2);

    // The flown distance should be in the ballpark of start -> FM's own end (~8 NM), nowhere
    // near the ~10+ NM raw intersection the unclipped math would have overshot to.
    const flown = pathDistanceNm([start.position, ...path]);
    const direct = greatCircleNm(start.position, fmEnd);
    expect(flown).toBeLessThan(direct * 1.5);
  });
});

describe('procedureGeometry missed approach split', () => {
  it('keeps missed-approach legs out of the main path, in a separate missedPath that bridges from where it left off', () => {
    const fix = { latitude: 36.78157, longitude: 3.36414 };
    const legs = [
      wp({ fixId: 'FI23', pathTerminator: 'TF', latitude: fix.latitude, longitude: fix.longitude }),
      wp({ fixId: '', pathTerminator: 'CA', course: 231.0, isMissedApproach: true }),
      wp({ fixId: '', pathTerminator: 'CI', course: 313.0, isMissedApproach: true }),
    ];
    const { path, missedPath } = procedureGeometry(legs, {
      start: { position: fix, trackDeg: 231 },
    });

    // The main path has exactly the non-missed leg's fix - nothing from the missed legs leaked in.
    expect(path).toEqual([fix]);
    // The missed path bridges from that same point, then continues.
    expect(missedPath[0]).toEqual(fix);
    expect(missedPath.length).toBeGreaterThan(1);
  });
});

describe('procedureGeometry course-leg intercepts', () => {
  it('never doubles back on itself: the intercept is computed from the leg start, not from the end of a turn arc', () => {
    // DAAG I23 ZEM missed approach, real coordinates, with RW23 resolved to its real threshold.
    // The CA climb ends ~0.15 NM from ALR; the CI course (313) crosses ALR's 343 radial just
    // ahead of ALR. Computing that crossing from the end of a 2 NM-radius turn arc instead (which
    // has already swung 2.5 NM west, past the radial) put the crossing *behind* ALR, clipped it
    // back to ALR, and drew a ~150 degree reversal - the "bow" on the map. LNM intersects from
    // the previous leg's end point; so do we now.
    // The full published chain (ZEM transition through the missed approach), not just the tail:
    // the exact inbound track into RW23 decides whether the CI crossing lands on ALR's radial
    // ahead of ALR (a genuine intercept the following FM leg must *continue from*) or gets
    // clipped to ALR itself - both have to come out without a reversal.
    const ZEM = { latitude: 36.795, longitude: 3.570833333 };
    const CI23 = { latitude: 36.8017, longitude: 3.39725 };
    const FI23 = { latitude: 36.781575, longitude: 3.364141667 };
    const RW23 = { latitude: 36.7129725, longitude: 3.2515459 };
    const ALR = { latitude: 36.690997222, longitude: 3.215480556 };
    const legs = [
      wp({ fixId: 'ZEM', pathTerminator: 'IF', latitude: ZEM.latitude, longitude: ZEM.longitude }),
      wp({
        fixId: 'CI23',
        pathTerminator: 'CF',
        course: 271,
        latitude: CI23.latitude,
        longitude: CI23.longitude,
      }),
      wp({
        fixId: 'FI23',
        pathTerminator: 'CF',
        course: 231,
        latitude: FI23.latitude,
        longitude: FI23.longitude,
      }),
      wp({
        fixId: 'RW23',
        pathTerminator: 'CF',
        course: 231,
        latitude: RW23.latitude,
        longitude: RW23.longitude,
      }),
      wp({
        fixId: '',
        pathTerminator: 'CA',
        course: 231.0,
        altitude: { descriptor: '+', altitude1: 660, altitude2: null },
        isMissedApproach: true,
      }),
      wp({ fixId: '', pathTerminator: 'CI', course: 313.0, isMissedApproach: true }),
      wp({
        fixId: 'ALR',
        pathTerminator: 'FM',
        course: 343.0,
        latitude: ALR.latitude,
        longitude: ALR.longitude,
        isMissedApproach: true,
      }),
    ];
    const { missedPath } = procedureGeometry(legs);
    expect(missedPath.length).toBeGreaterThan(2);
    for (let i = 2; i < missedPath.length; i++) {
      const a = bearingDeg(missedPath[i - 2]!, missedPath[i - 1]!);
      const b = bearingDeg(missedPath[i - 1]!, missedPath[i]!);
      const turn = Math.abs(((((b - a) % 360) + 540) % 360) - 180);
      expect(turn).toBeLessThan(120);
    }
  });
});

describe('procedureGeometry overlays', () => {
  it('produces a holding-pattern overlay anchored at the real fix for an HM leg', () => {
    const fix = { latitude: 40, longitude: -80 };
    const legs = [
      wp({
        fixId: 'HOLD',
        pathTerminator: 'HM',
        course: 90,
        turnDirection: 'R',
        distance: 5,
        latitude: fix.latitude,
        longitude: fix.longitude,
      }),
    ];
    const { overlays } = procedureGeometry(legs, {
      start: { position: { latitude: 39.8, longitude: -80 }, trackDeg: 0 },
    });
    expect(overlays).toHaveLength(1);
    expect(overlays[0]).toMatchObject({ fixId: 'HOLD', kind: 'holding' });
    for (const p of overlays[0]!.points) {
      expect(greatCircleNm(fix, p)).toBeLessThan(10);
    }
  });

  // KMVY VOR RWY 06: the missed approach ends in a hold at CLAMY (GitHub #394).
  it('marks a hold in the missed approach as missed, and one before it as not', () => {
    const at = (latitude: number) => ({ latitude, longitude: -70.6 });
    const legs = [
      wp({ fixId: 'IAF', pathTerminator: 'IF', ...at(41.0) }),
      wp({
        fixId: 'IAF',
        pathTerminator: 'HF',
        course: 360,
        turnDirection: 'R',
        distance: 4,
        ...at(41.0),
      }),
      wp({ fixId: 'MAP', pathTerminator: 'TF', ...at(41.2) }),
      wp({ fixId: 'CLAMY', pathTerminator: 'TF', isMissedApproach: true, ...at(41.4) }),
      wp({
        fixId: 'CLAMY',
        pathTerminator: 'HM',
        course: 180,
        turnDirection: 'R',
        distance: 4,
        isMissedApproach: true,
        ...at(41.4),
      }),
    ];
    const { overlays } = procedureGeometry(legs);
    expect(overlays.map((o) => [o.fixId, o.missed ?? false])).toEqual([
      ['IAF', false],
      ['CLAMY', true],
    ]);
  });

  it('turns the short way between two close fixes instead of looping almost a full circle', () => {
    // DAAG I23 ZEM approach, real coordinates: CI23 -> FI23 is only ~2 NM, needing a ~40 degree
    // left turn. The left-turn circle at the default 2 NM radius has FI23 inside it (no tangent
    // solution), so only the wrong-direction right turn produces a result there - a valid but
    // ~330 degree sweep. A 1 NM radius fits the correct left turn in a clean ~60 degree sweep;
    // the fallback must prefer that, not stop at the first (looping) non-empty result.
    const ZEM = { latitude: 36.795, longitude: 3.570833333 };
    const CI23 = { latitude: 36.8017, longitude: 3.39725 };
    const FI23 = { latitude: 36.781575, longitude: 3.364141667 };
    const legs = [
      wp({ fixId: 'ZEM', pathTerminator: 'IF', latitude: ZEM.latitude, longitude: ZEM.longitude }),
      wp({
        fixId: 'CI23',
        pathTerminator: 'CF',
        course: 271.0,
        latitude: CI23.latitude,
        longitude: CI23.longitude,
      }),
      wp({
        fixId: 'FI23',
        pathTerminator: 'CF',
        course: 231.0,
        latitude: FI23.latitude,
        longitude: FI23.longitude,
      }),
    ];
    const path = procedurePath(legs);
    const direct = greatCircleNm(CI23, FI23);
    // A real turn adds a little distance over direct; a near-full-circle loop would add many
    // times the direct distance.
    const ci23Index = path.findIndex(
      (p) =>
        Math.abs(p.latitude - CI23.latitude) < 1e-6 && Math.abs(p.longitude - CI23.longitude) < 1e-6
    );
    const flown = pathDistanceNm(path.slice(ci23Index));
    expect(flown).toBeLessThan(direct * 2);
  });

  it('turns the short way on a sub-1-NM leg, where even a 0.5 NM radius is still too big', () => {
    // DAAG I27 ZEM approach, real coordinates: D090J -> CF27 is only 0.63 NM, needing a turn
    // onto a course nearly 45 degrees off the inbound track. Even the smallest of the old fixed
    // radii (2, 1, 0.5 NM) has the fix sitting inside the correct-direction circle; only a
    // sub-0.3 NM radius finds a clean short turn instead of the wrong-direction ~330 degree one.
    const ZEM = { latitude: 36.795, longitude: 3.570833333 };
    const D090J = { latitude: 36.686027778, longitude: 3.41635 };
    const CF27 = { latitude: 36.686361111, longitude: 3.403302778 };
    const legs = [
      wp({ fixId: 'ZEM', pathTerminator: 'IF', latitude: ZEM.latitude, longitude: ZEM.longitude }),
      wp({
        fixId: 'D090J',
        pathTerminator: 'CF',
        course: 227.0,
        latitude: D090J.latitude,
        longitude: D090J.longitude,
      }),
      wp({
        fixId: 'CF27',
        pathTerminator: 'CF',
        course: 270.0,
        latitude: CF27.latitude,
        longitude: CF27.longitude,
      }),
    ];
    const path = procedurePath(legs);
    const direct = greatCircleNm(D090J, CF27);
    const d090jIndex = path.findIndex(
      (p) =>
        Math.abs(p.latitude - D090J.latitude) < 1e-6 &&
        Math.abs(p.longitude - D090J.longitude) < 1e-6
    );
    const flown = pathDistanceNm(path.slice(d090jIndex));
    expect(flown).toBeLessThan(direct * 3);
  });

  it('sizes a hold like LNM: 3.5 NM of leg per minute, turn radius a quarter of the leg', () => {
    const fix = { latitude: 40, longitude: -80 };
    const legs = [
      wp({
        fixId: 'HOLD',
        pathTerminator: 'HM',
        course: trueToMagnetic(360 as Degrees, fix.latitude, fix.longitude),
        turnDirection: 'R',
        holdTimeMin: 1,
        ...fix,
      }),
    ];
    const { overlays } = procedureGeometry(legs);
    const points = overlays[0]!.points;
    // Straight legs 3.5 NM, turn radius 0.875 NM: the apex of the far turn sits a radius past
    // the leg end and a radius to the side, about 4.5 NM from the fix.
    const apex = (legNm: number) => Math.hypot(legNm * 1.25, legNm / 4);
    expect(Math.max(...points.map((p) => greatCircleNm(fix, p)))).toBeCloseTo(apex(3.5), 1);
    // Published distance is used when there is no time.
    const byDistance = procedureGeometry([wp({ ...legs[0]!, holdTimeMin: null, distance: 6 })]);
    expect(
      Math.max(...byDistance.overlays[0]!.points.map((p) => greatCircleNm(fix, p)))
    ).toBeCloseTo(apex(6), 1);
  });

  it('shapes a procedure turn like LNM: 45-degree outbound, 3 NM straight, 180-degree turn, return', () => {
    // LNM processLegs + paintProcedureTurnWithText: from the fix along course-45 (left turn)
    // for max(distance - 3.5, 1) NM, then 3 NM parallel to the published course, a 180-degree
    // turn of 1.5 NM diameter towards the turn side, and a return leg that stops 0.8 of the way
    // back to the outbound course (1.2 NM).
    const fix = { latitude: 40, longitude: -80 };
    const outboundTrue = 180;
    const legs = [
      wp({
        fixId: 'PT',
        pathTerminator: 'PI',
        course: trueToMagnetic(outboundTrue as Degrees, fix.latitude, fix.longitude),
        turnDirection: 'L',
        distance: 10,
        ...fix,
      }),
    ];
    const { path, overlays } = procedureGeometry(legs);
    const pts = overlays[0]!.points;
    expect(pts[0]).toEqual(fix);
    const p1 = pts[1]!;
    expect(greatCircleNm(fix, p1)).toBeCloseTo(6.5, 1);
    expect(bearingDeg(fix, p1)).toBeCloseTo(outboundTrue - 45, 0);
    const p2 = pts[2]!;
    expect(greatCircleNm(p1, p2)).toBeCloseTo(3, 1);
    expect(bearingDeg(p1, p2)).toBeCloseTo(outboundTrue, 0);
    // The arc ends 1.5 NM to the left of p2, every sample 0.75 NM from the arc centre.
    const arcEnd = destinationPoint(p2, outboundTrue - 90, 1.5);
    const centre = destinationPoint(p2, outboundTrue - 90, 0.75);
    const arcEndIndex = pts.findIndex((p) => greatCircleNm(p, arcEnd) < 0.05);
    expect(arcEndIndex).toBeGreaterThan(3);
    for (const p of pts.slice(3, arcEndIndex + 1)) {
      expect(greatCircleNm(centre, p)).toBeCloseTo(0.75, 1);
    }
    const ret = pts[pts.length - 1]!;
    expect(bearingDeg(arcEnd, ret)).toBeCloseTo(outboundTrue - 180, 0);
    expect(greatCircleNm(arcEnd, ret)).toBeCloseTo(1.2, 1);
    // The drawn leg itself runs fix -> turn point, and the next leg picks up 1.5 NM past it.
    expect(path).toEqual([fix, p1]);
  });

  // GitHub #431, PADU (Unalaska) NDB-A, transition DUT. Coded legs:
  //   IF DUT (NDB, 53.905147 -166.547867)
  //   PI DUT, course 306 magnetic, turn R, 10 NM
  //   CF FN171 (54.021619 -166.547867, DUT 351/7.0), course 171 magnetic
  // The aircraft flies out on 351, turns to 306, reverses to the right and comes back on 126 to
  // meet the 171 inbound course. The return leg was drawn 2.4 NM long: it ran across the inbound
  // course and stopped 0.9 NM on the far side of it, a line to nowhere.
  it('PADU NDB-A: the return leg of the procedure turn stops short of the inbound course', () => {
    const dut = { latitude: 53.905147222, longitude: -166.547866667 };
    const fn171 = { latitude: 54.021619444, longitude: -166.547866667 };
    const legs = [
      wp({ fixId: 'DUT', fixRegion: 'PA', fixType: 'D', pathTerminator: 'IF', ...dut }),
      wp({
        fixId: 'DUT',
        fixRegion: 'PA',
        fixType: 'D',
        pathTerminator: 'PI',
        course: 306,
        turnDirection: 'R',
        distance: 10,
        ...dut,
      }),
      wp({
        fixId: 'FN171',
        fixRegion: 'PA',
        pathTerminator: 'CF',
        course: 171,
        distance: 3,
        theta: 351,
        rho: 7,
        ...fn171,
      }),
    ];
    const { overlays } = procedureGeometry(legs);
    const pts = overlays[0]!.points;
    // The outbound course is the line from the beacon through the turn point (351 magnetic).
    const outboundTrue = bearingDeg(dut, pts[1]!) as Degrees;
    const side = (p: { latitude: number; longitude: number }) =>
      crossTrackStatus(p, dut, outboundTrue).crossTrackNm;
    const turnSide = Math.sign(side(pts[2]!));
    expect(turnSide).not.toBe(0);
    // Every point of the turn, the return leg's end included, stays on the side it was flown on.
    for (const p of pts.slice(2)) {
      expect(Math.sign(side(p))).toBe(turnSide);
    }
    // And the end is close to the course it is about to join, not left hanging far from it.
    expect(Math.abs(side(pts[pts.length - 1]!))).toBeLessThan(0.5);
  });

  it('produces a procedure-turn overlay anchored at the real fix for a PI leg', () => {
    const fix = { latitude: 40, longitude: -80 };
    const legs = [
      wp({
        fixId: 'PT',
        pathTerminator: 'PI',
        course: 90,
        turnDirection: 'L',
        latitude: fix.latitude,
        longitude: fix.longitude,
      }),
    ];
    const { overlays } = procedureGeometry(legs, {
      start: { position: { latitude: 39.8, longitude: -80 }, trackDeg: 0 },
    });
    expect(overlays).toHaveLength(1);
    expect(overlays[0]).toMatchObject({ fixId: 'PT', kind: 'procedureTurn' });
  });
});

describe('builtProcedurePaths', () => {
  it('builds the SID from the runway far end and names it by its via', () => {
    const hints = builtProcedurePaths(
      { sid: { type: 'SID', name: 'WOOD1S', runway: 'RW21', transition: null, waypoints: wood1s } },
      RW21
    );
    expect(hints).toHaveLength(1);
    // The runway elevation reaches the climb math.
    const climb = [
      wp({
        fixId: '',
        pathTerminator: 'CA',
        course: 212,
        resolved: false,
        altitude: { descriptor: '+', altitude1: 3000, altitude2: null },
      }),
    ];
    const low = builtProcedurePaths(
      { sid: { type: 'SID', name: 'X', runway: 'RW21', transition: null, waypoints: climb } },
      { ...RW21, elevationFt: 0 }
    )[0]!.path;
    const high = builtProcedurePaths(
      { sid: { type: 'SID', name: 'X', runway: 'RW21', transition: null, waypoints: climb } },
      { ...RW21, elevationFt: 1800 }
    )[0]!.path;
    expect(greatCircleNm(low[0]!, low[1]!)).toBeCloseTo(5, 1);
    expect(greatCircleNm(high[0]!, high[1]!)).toBeCloseTo(2, 1);
    expect(hints[0]!.via).toBe('WOOD1S');
    expect(hints[0]!.kind).toBe('sid');
    // Starts at the far end of the runway, about its length from the threshold.
    expect(greatCircleNm(RW21, hints[0]!.path[0]!)).toBeCloseTo(1.35, 1);
  });
});

// KDVT DVT3 (GitHub #406): climb on 074, turn to 006 to intercept the PXR 336 radial, follow it
// to 4000 ft, then left turn direct PXR. Off 07R the climb ends a few hundred metres past the
// radial, so no crossing lies ahead; the line jumped 15 NM south to PXR instead of going north.
describe('an intercept leg that starts just past the course it is to intercept', () => {
  const pxr = { latitude: 33.433, longitude: -111.97 };
  const at = (altitude1: number) => ({
    descriptor: '+' as const,
    altitude1,
    altitude2: null,
    isFlightLevel: false,
  });
  const dvt3 = [
    wp({ fixId: '', pathTerminator: 'VA', course: 74, altitude: at(2200), resolved: false }),
    wp({ fixId: '', pathTerminator: 'VI', course: 6, resolved: false }),
    wp({ fixId: 'PXR', pathTerminator: 'FA', course: 336, altitude: at(4000), ...pxr }),
    wp({ fixId: 'PXR', pathTerminator: 'DF', turnDirection: 'L', ...pxr }),
  ];
  const farEnd = (latitude: number, longitude: number) => ({
    start: { position: { latitude, longitude }, trackDeg: 86 },
    runwayElevationFt: 1478,
  });

  it.each([
    ['07R', farEnd(33.6883977, -112.0693853)],
    ['07L', farEnd(33.6900163, -112.0746962)],
  ])(
    'off runway %s, goes north along the radial before turning back to the station',
    (_, options) => {
      const { path } = procedureGeometry(dvt3, options);
      const firstSouth = path.findIndex((p) => p.latitude < 33.6);
      const northmost = path.reduce(
        (best, p, i) => (p.latitude > path[best]!.latitude ? i : best),
        0
      );
      expect(path[northmost]!.latitude).toBeGreaterThan(33.71);
      expect(firstSouth).toBeGreaterThan(northmost);
      // One left turn onto the radial, as a pilot flies it: no hairpin, and no cut to the right
      // on the way north.
      for (let i = 2; i <= northmost; i++) {
        if (greatCircleNm(path[i - 2]!, path[i - 1]!) < 0.01) continue;
        if (greatCircleNm(path[i - 1]!, path[i]!) < 0.01) continue;
        const turn = norm180(
          bearingDeg(path[i - 1]!, path[i]!) - bearingDeg(path[i - 2]!, path[i - 1]!)
        );
        expect(turn).toBeLessThan(5);
        expect(turn).toBeGreaterThan(-120);
      }
      // The northbound leg lies on the PXR 336 radial itself, not beside it: a straight stretch
      // of more than a mile with both ends on the radial.
      const radialTrue = magneticToTrue(336 as Degrees, pxr.latitude, pxr.longitude);
      const onRadial = (p: { latitude: number; longitude: number }) =>
        Math.abs(crossTrackStatus(p, pxr, radialTrue as Degrees).crossTrackNm) < 0.02;
      const alongRadial = path.some(
        (p, i) =>
          i > 0 && onRadial(p) && onRadial(path[i - 1]!) && greatCircleNm(path[i - 1]!, p) > 1
      );
      expect(alongRadial).toBe(true);
    }
  );

  // The same miss onto a course flown into its fix keeps the reference behaviour: straight to
  // the fix, which is ahead of the aircraft.
  it('still goes straight to the fix when the course to intercept is flown into it', () => {
    const fix = { latitude: 33.9, longitude: -112.0 };
    const legs = [
      wp({ fixId: 'START', pathTerminator: 'IF', latitude: 33.5, longitude: -112.2 }),
      // Heading away from the inbound course, so the two never cross ahead.
      wp({ fixId: '', pathTerminator: 'VI', course: 250, resolved: false }),
      wp({ fixId: 'FIX', pathTerminator: 'CF', course: 360, ...fix }),
    ];
    const { path } = procedureGeometry(legs);
    const last = path[path.length - 1]!;
    expect(greatCircleNm(last, fix)).toBeLessThan(0.05);
    // Nothing is drawn on the far side of the fix or back along its inbound course.
    expect(Math.max(...path.map((p) => p.latitude))).toBeLessThan(fix.latitude + 0.01);
  });
});

// KMIA LOC RWY 8L (GitHub #418), as coded in the CIFP: climb on 092 to 800, then a climbing
// LEFT turn to heading 270 to intercept the DHP R-335 to BRBRA and hold. A left turn from 092
// to 270 leaves the aircraft north of the runway; the heading line drawn straight back from the
// end of the climb ran over the runway and across the final approach course instead.
describe('a heading-to-intercept leg after a published course reversal', () => {
  const KMIA_L08L = [
    'APPCH:010,L,L08L, ,PABOY,K7,P,C,E  I, ,   ,IF, ,IROY,K7,P,I,      ,2724,0111,    ,    ,+,03000,     ,18000, ,   ,    ,   , , , , , ,0,D,S;',
    'APPCH:020,L,L08L, ,LICEY,K7,P,C,E  F, ,   ,CF, ,IROY,K7,P,I,      ,2724,0061,0920,0050,+,01500,     ,     , ,   ,    ,   ,DHP,K7,D, , ,0,D,S;',
    'APPCH:030,L,L08L, ,FEMSO,K7,P,C,E  M, ,   ,CF, ,IROY,K7,P,I,      ,2724,0016,0920,0044, ,00071,     ,     , ,   ,-304,   , , , , , ,0,D,S;',
    'APPCH:040,L,L08L, , , , , ,  M , ,   ,CA, , , , , ,      ,    ,    ,0920,    ,+,00800,     ,     , ,   ,    ,   , , , , , ,0,D,S;',
    'APPCH:050,L,L08L, , , , , ,    ,L,   ,VI,Y, , , , ,      ,    ,    ,2700,    , ,     ,     ,     , ,   ,    ,   , , , , , ,0,D,S;',
    'APPCH:060,L,L08L, ,BRBRA,K7,E,A,E   , ,   ,CF, ,DHP,K7,D, ,      ,3347,0115,3350,0080,+,03000,     ,     , ,   ,    ,   , , , , , ,0,D,S;',
    'APPCH:070,L,L08L, ,BRBRA,K7,E,A,EE H,R,   ,HM, , , , , ,      ,    ,    ,1550,T010, ,     ,     ,     , ,   ,    ,   , , , , , ,0,D,S;',
  ].join('\n');
  // Fix and navaid positions from the X-Plane 12 nav data (AIRAC 2610).
  const fixes: Record<string, { latitude: number; longitude: number }> = {
    PABOY: { latitude: 25.795572222, longitude: -80.475866667 },
    LICEY: { latitude: 25.799486111, longitude: -80.383297222 },
    FEMSO: { latitude: 25.802897222, longitude: -80.301541667 },
    BRBRA: { latitude: 25.967286111, longitude: -80.453019444 },
  };
  const dhp = { latitude: 25.799963889, longitude: -80.349036111 };
  const legs = (): ResolvedProcedureWaypoint[] => {
    const approach = parseCIFP(KMIA_L08L, 'KMIA').approaches.find((p) => p.name === 'L08L');
    return approach!.waypoints.map((w) => {
      const at = fixes[w.fixId];
      return {
        ...w,
        ...(at ?? {}),
        ...(w.recNavaid === 'DHP' && {
          recNavaidLatitude: dhp.latitude,
          recNavaidLongitude: dhp.longitude,
        }),
        resolved: !!at,
      };
    });
  };
  const finalCourseTrue = magneticToTrue(
    92 as Degrees,
    fixes.FEMSO!.latitude,
    fixes.FEMSO!.longitude
  );

  it('turns left and flies 270 north of the final approach course', () => {
    const { missedPath } = procedureGeometry(legs());
    // West of the missed approach point, the missed approach stays well north of the inbound
    // course line through FEMSO; it never crosses it.
    const west = missedPath.filter((p) => p.longitude < fixes.FEMSO!.longitude - 0.005);
    expect(west.length).toBeGreaterThan(0);
    for (const p of west) {
      const side = crossTrackStatus(p, fixes.FEMSO!, finalCourseTrue as Degrees).crossTrackNm;
      expect(side).toBeLessThan(-0.5);
    }
  });

  it('follows the DHP R-335 to BRBRA', () => {
    const { missedPath } = procedureGeometry(legs());
    // The leg as coded: course 335 into BRBRA, which sits on the R-335 at 11.5 DME.
    const inbound = magneticToTrue(335 as Degrees, fixes.BRBRA!.latitude, fixes.BRBRA!.longitude);
    const last = missedPath[missedPath.length - 1]!;
    const intercept = missedPath[missedPath.length - 2]!;
    expect(greatCircleNm(last, fixes.BRBRA!)).toBeLessThan(0.05);
    // A long final stretch on the radial, joined north of DHP rather than over the runway.
    expect(greatCircleNm(intercept, fixes.BRBRA!)).toBeGreaterThan(5);
    const side = crossTrackStatus(intercept, fixes.BRBRA!, (inbound + 180) as Degrees);
    expect(Math.abs(side.crossTrackNm)).toBeLessThan(0.05);
    expect(intercept.latitude).toBeGreaterThan(dhp.latitude + 0.02);
  });
});

// KCQX NDB-A (GitHub #474), as coded in the CIFP: final on 114 from WHIPS, climb on 114 to 800,
// then a climbing LEFT turn to heading 220 to intercept the 294 course back to WHIPS and hold.
// Left from 114 to 220 is the long way round, 254 degrees through north; the data marks the
// direction as one that must be flown (the Y after VI). Drawn the short way it read as a right
// turn, and the heading line ran away from the course it was to intercept.
describe('a heading-to-intercept leg whose published turn is the long way round', () => {
  const KCQX_NDBA = [
    'APPCH:020,N,NDBA, ,WHIPS,K6,P,C,E  F, ,   ,IF, ,CQX,K6,D,B,      ,    ,    ,    ,    ,+,02000,     ,18000, ,   ,    ,   ,CQX,K6,D,B, ,0, ,C;',
    'APPCH:030,N,NDBA, ,MA114,K6,P,C,E  M, ,   ,CF, ,CQX,K6,D,B,      ,    ,    ,1140,0041, ,00780,     ,     , ,   , 000,   , , , , , ,0, ,C;',
    'APPCH:040,N,NDBA, , , , , ,  M , ,   ,CA, , , , , ,      ,    ,    ,1140,    ,+,00800,     ,     , ,   ,    ,   , , , , , ,0, ,C;',
    'APPCH:050,N,NDBA, , , , , ,    ,L,   ,VI,Y, , , , ,      ,    ,    ,2200,    , ,     ,     ,     , ,   ,    ,   , , , , , ,0, ,C;',
    'APPCH:060,N,NDBA, ,WHIPS,K6,P,C,E   , ,   ,CF, ,LFV,K6,D, ,      ,2053,0190,2940,0040,+,02000,     ,     , ,   ,    ,   , , , , , ,0, ,C;',
    'APPCH:070,N,NDBA, ,WHIPS,K6,P,C,EE H,L,   ,HM, , , , , ,      ,    ,    ,1140,T010, ,     ,     ,     , ,   ,    ,   , , , , , ,0, ,C;',
  ].join('\n');
  // Fix and navaid positions from the X-Plane 12 nav data (AIRAC 2610).
  const fixes: Record<string, { latitude: number; longitude: number }> = {
    WHIPS: { latitude: 41.704330556, longitude: -70.105916667 },
    MA114: { latitude: 41.694872222, longitude: -70.015569444 },
  };
  const navaids: Record<string, { latitude: number; longitude: number }> = {
    CQX: { latitude: 41.691933333, longitude: -69.987747222 },
    LFV: { latitude: 42.017188889, longitude: -70.037233333 },
  };
  const legs = (): ResolvedProcedureWaypoint[] => {
    const approach = parseCIFP(KCQX_NDBA, 'KCQX').approaches.find((p) => p.name === 'NDBA');
    return approach!.waypoints.map((w) => {
      const at = fixes[w.fixId];
      const navaid = w.recNavaid ? navaids[w.recNavaid] : undefined;
      return {
        ...w,
        ...(at ?? {}),
        ...(navaid && { recNavaidLatitude: navaid.latitude, recNavaidLongitude: navaid.longitude }),
        resolved: !!at,
      };
    });
  };
  const climbTrue = magneticToTrue(114 as Degrees, fixes.MA114!.latitude, fixes.MA114!.longitude);
  const headingTrue = magneticToTrue(220 as Degrees, fixes.MA114!.latitude, fixes.MA114!.longitude);
  /** Nautical miles left (negative) or right of the climb's track, and along it from MA114. */
  const fromClimb = (p: { latitude: number; longitude: number }) =>
    crossTrackStatus(p, fixes.MA114!, climbTrue as Degrees);

  it('reads the flag that makes the published turn direction mandatory', () => {
    const turn = legs().find((w) => w.pathTerminator === 'VI')!;
    expect(turn.turnDirection).toBe('L');
    expect(turn.turnDirectionValid).toBe(true);
    expect(legs().find((w) => w.pathTerminator === 'CA')!.turnDirectionValid).toBeFalsy();
  });

  it('turns left of the climb, never right of it', () => {
    const { missedPath } = procedureGeometry(legs());
    // The climb is the second point: 2 NM along its course from the missed approach point.
    const climbEndNm = fromClimb(missedPath[1]!).alongTrackNm;
    expect(climbEndNm).toBeGreaterThan(1.9);
    expect(Math.abs(fromClimb(missedPath[1]!).crossTrackNm)).toBeLessThan(0.01);
    // From there the turn goes round through north: well left of the climb's track.
    expect(Math.min(...missedPath.map((p) => fromClimb(p).crossTrackNm))).toBeLessThan(-1);
    // Nothing is drawn right of the track past the end of the climb, where a right turn goes.
    const beyond = missedPath.filter((p) => fromClimb(p).alongTrackNm > climbEndNm - 0.05);
    expect(beyond.length).toBeGreaterThan(3);
    for (const p of beyond) expect(fromClimb(p).crossTrackNm).toBeLessThan(0.01);
  });

  it('flies heading 220 onto the 294 course and follows it to WHIPS', () => {
    const { missedPath } = procedureGeometry(legs());
    const last = missedPath[missedPath.length - 1]!;
    const intercept = missedPath[missedPath.length - 2]!;
    const turnEnd = missedPath[missedPath.length - 3]!;
    expect(greatCircleNm(last, fixes.WHIPS!)).toBeLessThan(0.05);
    // The stretch into the intercept is the published heading, flown from north of the course.
    expect(Math.abs(norm180(bearingDeg(turnEnd, intercept) - headingTrue))).toBeLessThan(1);
    // The intercept lies on the course into WHIPS, short of the fix: no line straight back to it.
    const inbound = magneticToTrue(294 as Degrees, fixes.WHIPS!.latitude, fixes.WHIPS!.longitude);
    const onCourse = crossTrackStatus(intercept, fixes.WHIPS!, (inbound + 180) as Degrees);
    expect(Math.abs(onCourse.crossTrackNm)).toBeLessThan(0.05);
    expect(onCourse.alongTrackNm).toBeGreaterThan(1);
  });

  it('never doubles back on itself', () => {
    const { missedPath } = procedureGeometry(legs());
    for (let i = 2; i < missedPath.length; i++) {
      const a = bearingDeg(missedPath[i - 2]!, missedPath[i - 1]!);
      const b = bearingDeg(missedPath[i - 1]!, missedPath[i]!);
      if (greatCircleNm(missedPath[i - 2]!, missedPath[i - 1]!) < 0.01) continue;
      if (greatCircleNm(missedPath[i - 1]!, missedPath[i]!) < 0.01) continue;
      expect(Math.abs(norm180(b - a))).toBeLessThan(150);
    }
  });
});

// DAAG BJA1A off runway 23, as coded in the CIFP: direct ALR, track 231 from ALR to 4 DME, right
// turn to heading 115 to intercept the 085 course to BNA, then BJA. Each drawn leg carries the
// distance and course a chart writes on it, also the legs that have no fix of their own.
describe('the distance and course written on each drawn procedure leg', () => {
  // A magnetic course is turned to true with the variation of the day, which creeps (2.18° here
  // until mid-December 2026, 2.19° after). The figures below are those of this date.
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-23T12:00:00Z'));
  });
  afterAll(() => {
    vi.useRealTimers();
  });
  const ALR = { latitude: 36.690997222, longitude: 3.215480556 };
  const BNA = { latitude: 36.651297222, longitude: 3.591522222 };
  const BJA = { latitude: 36.714569444, longitude: 5.080397222 };
  const rec = {
    recNavaid: 'ALR',
    recNavaidLatitude: ALR.latitude,
    recNavaidLongitude: ALR.longitude,
  };
  const BJA1A = [
    wp({ fixId: 'ALR', fixType: 'D', pathTerminator: 'DF', ...ALR }),
    wp({
      fixId: 'ALR',
      fixType: 'D',
      pathTerminator: 'FD',
      course: 231,
      distance: 4,
      ...rec,
      ...ALR,
    }),
    wp({ fixId: '', pathTerminator: 'VI', course: 115, turnDirection: 'R', resolved: false }),
    wp({
      fixId: 'BNA',
      fixType: 'D',
      pathTerminator: 'CF',
      course: 85,
      distance: 16,
      ...rec,
      ...BNA,
    }),
    wp({ fixId: 'BJA', fixType: 'D', pathTerminator: 'TF', ...BJA }),
  ];
  // The far end of runway 23 (the 05 threshold), where the departure line starts.
  const start = { position: { latitude: 36.693875, longitude: 3.220206 }, trackDeg: 233 };

  it('labels every straight leg of DAAG BJA1A with its drawn length', () => {
    const { legLabels, path } = procedureGeometry(BJA1A, { start, runwayElevationFt: 81 });
    expect(legLabels).toHaveLength(5);
    const [toAlr, toDme, heading, toBna, toBja] = legLabels;
    // Direct to a fix: a distance, no course of its own.
    expect(toAlr!.courseTrue).toBeNull();
    expect(toAlr!.distanceNm).toBeCloseTo(greatCircleNm(start.position, ALR), 2);
    // Track 231 from ALR to 4 DME.
    expect(toDme!.distanceNm).toBeCloseTo(4, 1);
    expect(trueToMagnetic(toDme!.courseTrue as Degrees, ALR.latitude, ALR.longitude)).toBeCloseTo(
      231,
      0
    );
    // The heading leg has no fix; its label is measured from the line as drawn.
    // Its course is the published heading, not the bearing from the end of the turn marker.
    expect(heading!.distanceNm).toBeGreaterThan(2);
    expect(heading!.distanceNm).toBeLessThan(3);
    expect(
      trueToMagnetic(heading!.courseTrue as Degrees, toDme!.to.latitude, toDme!.to.longitude)
    ).toBeCloseTo(115, 0);
    expect(greatCircleNm(heading!.to, path[path.length - 3]!)).toBeLessThan(0.001);
    // Then onto the 085 course to BNA, and on to BJA.
    expect(greatCircleNm(toBna!.to, BNA)).toBeLessThan(0.001);
    expect(trueToMagnetic(toBna!.courseTrue as Degrees, BNA.latitude, BNA.longitude)).toBeCloseTo(
      85,
      0
    );
    expect(toBja!.distanceNm).toBeCloseTo(greatCircleNm(BNA, BJA), 1);
  });

  it('labels start where the small turn marker ends, never across it', () => {
    const { legLabels } = procedureGeometry(BJA1A, { start, runwayElevationFt: 81 });
    const heading = legLabels[2]!;
    // The marker curls 0.5 NM off the end of the 4 DME leg before the heading line begins.
    const dme = legLabels[1]!.to;
    expect(greatCircleNm(dme, heading.from)).toBeCloseTo(0.5, 1);
  });

  it('writes no distance on a climb to an altitude, whose length is not published', () => {
    const climb = [
      wp({
        fixId: '',
        pathTerminator: 'VA',
        course: 231,
        resolved: false,
        altitude: { descriptor: '+', altitude1: 1500, altitude2: null, isFlightLevel: false },
      }),
      wp({ fixId: 'BNA', pathTerminator: 'DF', ...BNA }),
    ];
    const { legLabels } = procedureGeometry(climb, { start, runwayElevationFt: 81 });
    expect(legLabels[0]!.distanceNm).toBeNull();
    expect(legLabels[0]!.courseTrue).not.toBeNull();
    expect(legLabels[1]!.distanceNm).not.toBeNull();
  });

  it('changes nothing about the drawn line', () => {
    const { path } = procedureGeometry(BJA1A, { start, runwayElevationFt: 81 });
    expect(path).toHaveLength(13);
    expect(path[10]!.latitude).toBeCloseTo(36.63505, 4);
    expect(path[10]!.longitude).toBeCloseTo(3.18774, 4);
  });
});
