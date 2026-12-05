import { describe, expect, it } from 'vitest';
import { parseFMSFile } from '@/lib/parsers/fms';
import type { FMSFlightPlan } from '@/types/fms';
import type { ResolvedProcedure } from '@/types/navigation';
import { appendCorteRoute, buildExportFile, exportFileStem } from './exportFile';

const base: FMSFlightPlan = {
  version: 1100,
  cycle: '2409',
  departure: { icao: 'EHAM', runway: '36L' },
  arrival: { icao: 'EDDF', runway: '25L' },
  waypoints: [
    { type: 1, id: 'EHAM', via: 'ADEP', altitude: 0, latitude: 52.3, longitude: 4.76 },
    { type: 11, id: 'ARNEM', via: 'DRCT', altitude: 29000, latitude: 51.98, longitude: 5.79 },
    { type: 11, id: 'UNOKO', via: 'UL620', altitude: 29000, latitude: 50.5, longitude: 8.0 },
    { type: 1, id: 'EDDF', via: 'ADES', altitude: 0, latitude: 50.03, longitude: 8.57 },
  ],
};

const wp = (fixId: string, latitude: number, longitude: number) =>
  ({
    fixId,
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
    latitude,
    longitude,
    resolved: true,
  }) as ResolvedProcedure['waypoints'][number];

const sid: ResolvedProcedure = {
  type: 'SID',
  name: 'ARNEM2S',
  runway: '36L',
  transition: null,
  waypoints: [wp('EH020', 52.2, 5.0), wp('ARNEM', 51.98, 5.79)],
};

const star: ResolvedProcedure = {
  type: 'STAR',
  name: 'UNOKO1A',
  runway: null,
  transition: 'UNOKO',
  waypoints: [wp('UNOKO', 50.5, 8.0), wp('ROLIS', 50.3, 8.2)],
};

describe('buildExportFile', () => {
  it('writes the X-Plane file as before, with the procedures named and their fixes left out', () => {
    const file = buildExportFile('xplane', base, { sid, star }, 29000);
    expect(file.filename).toBe('EHAMEDDF.fms');
    const parsed = parseFMSFile(file.content);
    expect(parsed.data?.departure.sid).toBe('ARNEM2S');
    expect(parsed.data?.arrival.star).toBe('UNOKO1A');
    expect(parsed.data?.waypoints.map((w) => w.id)).toEqual(['EHAM', 'EDDF']);
  });

  it('writes the FlightFactor Boeing file without procedure lines but with the join fixes', () => {
    const file = buildExportFile('flightfactorBoeing', base, { sid, star }, 29000);
    expect(file.filename).toBe('EHAMEDDF.fms');
    const lines = file.content.split('\n');
    expect(lines.slice(0, 5)).toEqual([
      'I',
      '1100 Version',
      'CYCLE 2409',
      'ADEP EHAM',
      'ADES EDDF',
    ]);
    expect(
      lines.some((l) => /^(DEPRWY|DESRWY|SID|SIDTRANS|STAR|STARTRANS|APP|APPTRANS) /.test(l))
    ).toBe(false);
    const parsed = parseFMSFile(file.content);
    expect(parsed.data?.waypoints.map((w) => w.id)).toEqual(['EHAM', 'ARNEM', 'UNOKO', 'EDDF']);
  });

  it('writes the Rotate and JARDesign route as one line with the SID and STAR keywords', () => {
    const rotate = buildExportFile('rotate', base, { sid, star }, 29000);
    expect(rotate.filename).toBe('EHAMEDDF.txt');
    expect(rotate.content).toBe('EHAM SID ARNEM UL620 UNOKO STAR EDDF\n');
    const jar = buildExportFile('jardesign', base, { sid, star }, 29000);
    expect(jar.filename).toBe('EHAMEDDF.txt');
    expect(jar.content).toBe(rotate.content);
  });

  it('writes the IXEG route as the same line in a .fpl file', () => {
    const file = buildExportFile('ixeg', base, {}, 29000);
    expect(file.filename).toBe('EHAMEDDF.fpl');
    expect(file.content).toBe('EHAM SID ARNEM UL620 UNOKO STAR EDDF\n');
  });

  it('writes a FlightFactor A320 company route with runway, named procedures and level', () => {
    const file = buildExportFile('flightfactorA320', base, { sid, star }, 25000);
    expect(file.filename).toBe('corte.in');
    expect(file.content).toBe(
      'RTE EHAMEDDF EHAM 36L ARNEM2S ARNEM UL620 UNOKO UNOKO1A UNOKO EDDF FL250\n'
    );
  });

  it('writes the Garmin GTN plan as a .gfp', () => {
    const file = buildExportFile('garminGtn', base, { sid, star }, 29000);
    expect(file.filename).toBe('EHAMEDDF.gfp');
    expect(file.content).toBe(
      'FPN/RI:DA:EHAM:D:ARNEM2S:R:36L:F:ARNEM.UL620.UNOKO:AA:EDDF:A:UNOKO1A.UNOKO(25L)\n'
    );
  });

  it('names the file, and the company route, as the pilot asked', () => {
    expect(buildExportFile('rotate', base, {}, null, 'AMSFRA').filename).toBe('AMSFRA.txt');
    expect(buildExportFile('flightfactorA320', base, {}, null, 'AMSFRA').content).toMatch(
      /^RTE AMSFRA /
    );
    expect(buildExportFile('xplane', base, {}, null, '  ').filename).toBe('EHAMEDDF.fms');
  });

  it('leaves the level out of the company route when none is set', () => {
    const file = buildExportFile('flightfactorA320', base, {}, null);
    expect(file.content).toBe('RTE EHAMEDDF EHAM 36L DCT ARNEM UL620 UNOKO EDDF\n');
  });
});

describe('appendCorteRoute', () => {
  const line = 'RTE EHAMEDDF EHAM 36L DCT ARNEM UL620 UNOKO EDDF FL250\n';

  it('starts a new file with the route', () => {
    expect(appendCorteRoute('', line)).toEqual({ text: line, name: 'EHAMEDDF' });
  });

  it('appends after the last route and adds the missing newline first', () => {
    const existing = 'RTE LHRAMS01 EGLL 27L BPK7G BPK DCT CLN UL620 REDFA EHAM';
    expect(appendCorteRoute(existing, line).text).toBe(`${existing}\n${line}`);
  });

  it('numbers the route when the file already has one of that name', () => {
    const existing = `${line}rte ehamed01 EHAM DCT EDDF\n`;
    const result = appendCorteRoute(existing, line);
    expect(result.name).toBe('EHAMED02');
    expect(result.text).toBe(`${existing}RTE EHAMED02 EHAM 36L DCT ARNEM UL620 UNOKO EDDF FL250\n`);
  });
});

describe('exportFileStem', () => {
  it('keeps letters, digits, dashes and underscores and drops the rest', () => {
    expect(exportFileStem('ams-fra_01')).toBe('AMS-FRA_01');
    expect(exportFileStem('AMS FRA.txt')).toBe('AMSFRATXT');
    expect(exportFileStem('')).toBe('');
  });
});
