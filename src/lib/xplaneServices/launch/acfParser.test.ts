/**
 * Tests for the aircraft scanner's add-on version detection.
 *
 * Focus areas:
 *  - a version*.txt next to the .acf wins over acf/_version (the file carries
 *    the full "4.05.35", the .acf only "ver 4.05")
 *  - acf/_version is the fallback, with its "ver " prefix stripped
 *  - stock aircraft with neither source report an empty version
 *  - junk version*.txt contents (prose, free text, oversized files) are rejected
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acfObjects,
  isExteriorAcfObject,
  isGlassAcfObject,
  isInteriorAcfObject,
  scanAircraftDirectory,
} from './acfParser';

vi.mock('@/lib/utils/logger', () => {
  const noop = () => {};
  const channel = { info: noop, warn: noop, error: noop, debug: noop };
  return {
    default: {
      info: noop,
      warn: noop,
      error: noop,
      debug: noop,
      main: channel,
      data: channel,
      ipc: channel,
      security: channel,
      launcher: channel,
      tracker: channel,
      addon: channel,
    },
  };
});

let TEMP_ROOT: string;

function makeAircraft(name: string, acfLines: string[], versionTxt?: string): string {
  const dir = path.join(TEMP_ROOT, 'Aircraft', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.acf`), ['I', '1200 version', ...acfLines].join('\n'));
  if (versionTxt !== undefined) {
    fs.writeFileSync(path.join(dir, 'version.txt'), versionTxt);
  }
  return dir;
}

beforeEach(() => {
  TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-acf-test-'));
});

afterEach(() => {
  fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
});

describe('aircraft version detection', () => {
  it('prefers version.txt over acf/_version', async () => {
    makeAircraft('B738X', ['P acf/_name Boeing 737-800X', 'P acf/_version ver 4.05'], '4.05.35\n');

    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    expect(aircraft?.version).toBe('4.05.35');
  });

  it('falls back to acf/_version with the ver prefix stripped', async () => {
    makeAircraft('B738X', ['P acf/_name Boeing 737-800X', 'P acf/_version ver 4.05']);

    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    expect(aircraft?.version).toBe('4.05');
  });

  it('reports an empty version when neither source exists', async () => {
    makeAircraft('C172', ['P acf/_name Cessna 172']);

    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    expect(aircraft?.version).toBe('');
  });

  it('rejects a version.txt that does not look like a version', async () => {
    makeAircraft('Junk', ['P acf/_name Junk'], 'see the changelog for details\n');

    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    expect(aircraft?.version).toBe('');
  });

  it('rejects an oversized version.txt', async () => {
    makeAircraft('Big', ['P acf/_name Big'], '1.0\n' + 'x'.repeat(500));

    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    expect(aircraft?.version).toBe('');
  });

  it('reads per-model version files like version-777.txt', async () => {
    const dir = makeAircraft('B772', ['P acf/_name Boeing 777', 'P acf/_version For X-Plane 11']);
    fs.writeFileSync(path.join(dir, 'version-777.txt'), '020523\n');

    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    expect(aircraft?.version).toBe('020523');
  });

  it('rejects free-text acf/_version values', async () => {
    makeAircraft('B772', ['P acf/_name Boeing 777', 'P acf/_version For X-Plane 11']);

    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    expect(aircraft?.version).toBe('');
  });
});

describe('livery pictures', () => {
  function livery(aircraftDir: string, name: string, files: string[]): void {
    const dir = path.join(aircraftDir, 'liveries', name);
    fs.mkdirSync(dir, { recursive: true });
    for (const file of files) fs.writeFileSync(path.join(dir, file), '');
  }

  it('shows the picture named after the .acf, as X-Plane does', async () => {
    // One livery folder serves every 737 model; each model has its own picture.
    const dir = makeAircraft('737_80NG', []);
    livery(dir, 'United', ['737_60NG_icon11.png', '737_80NG_icon11.png', '737_90NG_icon11.png']);
    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    const united = aircraft?.liveries.find((l) => l.name === 'United');
    expect(path.basename(united?.previewImage ?? '')).toBe('737_80NG_icon11.png');
  });

  it("falls back to icon11.png, then to another model's picture", async () => {
    const dir = makeAircraft('Cessna_172SP', []);
    livery(dir, 'Plain', ['Cessna_172SP_G1000_icon11.png', 'icon11.png']);
    livery(dir, 'Other', ['Cessna_172SP_G1000_icon11.png']);
    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    const picture = (name: string) =>
      path.basename(aircraft?.liveries.find((l) => l.name === name)?.previewImage ?? '');
    expect(picture('Plain')).toBe('icon11.png');
    expect(picture('Other')).toBe('Cessna_172SP_G1000_icon11.png');
  });
});

describe('X-Plane version the .acf was saved for', () => {
  function writeAcf(name: string, header: string[]): void {
    const dir = path.join(TEMP_ROOT, 'Aircraft', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, `${name}.acf`),
      [...header, 'ACF', 'P acf/_name Test'].join('\r\n')
    );
  }

  it('reads 12 from a Plane Maker 12 header and 11 from an older one', async () => {
    writeAcf('New', ['I', '1200 Version']);
    writeAcf('Old', ['I', ' 1100 Version']);
    const aircraft = await scanAircraftDirectory(TEMP_ROOT);
    const version = (dir: string) =>
      aircraft.find((a) => a.path.includes(`/${dir}/`))?.xplaneVersion;
    expect(version('New')).toBe(12);
    expect(version('Old')).toBe(11);
  });

  it('leaves it unknown when the header has no version line', async () => {
    writeAcf('Odd', ['I', 'something else']);
    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    expect(aircraft?.xplaneVersion).toBeNull();
  });
});

describe('engine type', () => {
  it('reads the first engine type Plane Maker writes', async () => {
    makeAircraft('KingAir', [
      'P acf/_name King Air',
      'P _engn/0/_type TRB_FRE',
      'P _engn/1/_type TRB_FRE',
    ]);
    makeAircraft('Glider', ['P acf/_name Glider']);
    const list = await scanAircraftDirectory(TEMP_ROOT);
    expect(list.find((a) => a.name === 'King Air')?.engineType).toBe('TRB_FRE');
    expect(list.find((a) => a.name === 'Glider')?.engineType).toBe('');
  });
});

describe('weight and balance places', () => {
  // Lines of Laminar's Cessna 172 SP (X-Plane 12).
  const C172 = [
    'P acf/_name Cessna 172 SP',
    'P acf/_m_empty 1721.000000000',
    'P acf/_m_max 2558.000732422',
    'P acf/_m_fuel_max_tot 350.000030518',
    'P acf/_cgY 0.300000012',
    'P acf/_cgZ 2.900000095',
    'P acf/_cgZ_aft 3.899999857',
    'P acf/_cgZ_fwd 2.900000095',
    'P acf/_tank_name/0 Left',
    'P acf/_tank_name/1 Right',
    'P acf/_tank_rat/0 0.500000000',
    'P acf/_tank_rat/1 0.500000000',
    'P acf/_tank_xyz/0,0 -4.000000000',
    'P acf/_tank_xyz/0,1 2.200000048',
    'P acf/_tank_xyz/0,2 4.000000000',
    'P acf/_tank_xyz/1,0 4.000000000',
    'P acf/_tank_xyz/1,1 2.200000048',
    'P acf/_tank_xyz/1,2 4.000000000',
    'P acf/_fixed_name/0 Pilot',
    'P acf/_fixed_max/0 220.000000000',
    'P acf/_fixed_role/0 0',
    'P acf/_fixed_ref/0,0 -0.853018343',
    'P acf/_fixed_ref/0,1 0.300000012',
    'P acf/_fixed_ref/0,2 3.346456528',
    'P acf/_fixed_name/1 Unused',
    'P acf/_fixed_max/1 0.000000000',
    'P acf/_fixed_name/2 Baggage',
    'P acf/_fixed_max/2 120.000000000',
    'P acf/_fixed_role/2 1',
    'P acf/_fixed_ref/2,0 0.000000000',
    'P acf/_fixed_ref/2,1 -0.200000003',
    'P acf/_fixed_ref/2,2 8.202099800',
  ];

  it('places each station, tank and the empty centre of gravity in the file frame', async () => {
    makeAircraft('C172', C172);
    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    const balance = aircraft?.balance;
    expect(balance?.cgForward).toBeCloseTo(2.9);
    expect(balance?.cgAft).toBeCloseTo(3.9);
    expect(balance?.emptyCg).toEqual([0, expect.closeTo(0.3), expect.closeTo(2.9)]);
    // The station with no weight is left out of both lists, so they stay in step.
    expect(aircraft?.payloadStations.map((s) => s.name)).toEqual(['Pilot', 'Baggage']);
    expect(balance?.stations).toEqual([
      { at: [expect.closeTo(-0.853), expect.closeTo(0.3), expect.closeTo(3.346)], kind: 'person' },
      { at: [0, expect.closeTo(-0.2), expect.closeTo(8.202)], kind: 'cargo' },
    ]);
    expect(balance?.tanks).toEqual([
      [-4, expect.closeTo(2.2), 4],
      [4, expect.closeTo(2.2), 4],
    ]);
  });

  it('puts the payload of an aircraft without stations at its empty centre of gravity', async () => {
    makeAircraft(
      'NoStations',
      C172.filter((line) => !line.includes('_fixed_'))
    );
    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    expect(aircraft?.payloadStations.map((s) => s.name)).toEqual(['Payload']);
    expect(aircraft?.balance?.stations).toEqual([
      { at: [0, expect.closeTo(0.3), expect.closeTo(2.9)], kind: 'cargo' },
    ]);
  });

  it('gives no balance where the file sets no limits', async () => {
    makeAircraft(
      'NoLimits',
      C172.filter((line) => !line.includes('_cgZ_'))
    );
    const [aircraft] = await scanAircraftDirectory(TEMP_ROOT);
    expect(aircraft?.balance).toBeUndefined();
  });
});

describe('3D objects attached in the .acf', () => {
  // Lines of Laminar's Cessna 172 SP (X-Plane 12), with one offset changed to check the unit.
  const CESSNA = [
    'P _obja/0/_obj_flags 6157',
    'P _obja/0/_v10_att_file_stl ../Cessna_172SP_cockpit.obj',
    'P _obja/21/_obj_flags 1080',
    'P _obja/21/_v10_att_file_stl fuselage.obj',
    'P _obja/21/_v10_att_x_acf_prt_ref 0.000000000',
    'P _obja/21/_v10_att_y_acf_prt_ref 1.000000000',
    'P _obja/21/_v10_att_z_acf_prt_ref -10.000000000',
    'P _obja/26/_obj_flags 8194',
    'P _obja/26/_v10_att_file_stl glass_out.obj',
    'P _obja/27/_obj_flags 3',
    'P _obja/27/_v10_att_file_stl glass_inn.obj',
    'P _obja/40/_obj_flags 0',
    'P acf/_name Cessna 172 SP',
  ].join('\r\n');

  it('lists each object with its file and its offset in metres', () => {
    const objects = acfObjects(CESSNA);
    expect(objects.map((o) => o.file)).toEqual([
      '../Cessna_172SP_cockpit.obj',
      'fuselage.obj',
      'glass_out.obj',
      'glass_inn.obj',
    ]);
    const fuselage = objects[1];
    expect(fuselage?.offset[0]).toBe(0);
    expect(fuselage?.offset[1]).toBeCloseTo(0.3048, 6);
    expect(fuselage?.offset[2]).toBeCloseTo(-3.048, 6);
  });

  it('keeps the fuselage and outer glass as exterior, drops cockpit objects', () => {
    const exterior = acfObjects(CESSNA).filter(isExteriorAcfObject);
    expect(exterior.map((o) => o.file)).toEqual(['fuselage.obj', 'glass_out.obj']);
  });

  it('knows the outer glass from the paint, though its OBJ does not say so', () => {
    // 8194 is also what the Lancair Evolution, the Citation X and the 737 give their panes.
    const glass = acfObjects(CESSNA).filter(isGlassAcfObject);
    expect(glass.map((o) => o.file)).toEqual(['glass_out.obj']);
  });

  it('draws the depth pre-fill shell in neither view', () => {
    // Laminar's MD-82 (289, flagged as cabin) and A330 (288, not): an untextured hull just inside
    // the skin, which X-Plane never shows. Drawn, it fought the paint in grey blocks.
    const objects = acfObjects(
      [
        'P _obja/0/_obj_flags 24',
        'P _obja/0/_v10_att_file_stl Fuselage_1.obj',
        'P _obja/11/_obj_flags 141',
        'P _obja/11/_v10_att_file_stl cockpit_floor.obj',
        'P _obja/20/_obj_flags 289',
        'P _obja/20/_v10_att_file_stl prefill.obj',
        'P _obja/40/_obj_flags 288',
        'P _obja/40/_v10_att_file_stl A330_prefill.obj',
      ].join('\n')
    );
    expect(objects.filter(isExteriorAcfObject).map((o) => o.file)).toEqual(['Fuselage_1.obj']);
    expect(objects.filter(isInteriorAcfObject).map((o) => o.file)).toEqual(['cockpit_floor.obj']);
  });

  it('keeps the dataref an add-on hides an object with', () => {
    // The Zibo 737 (B737-800X 4.05, b738.acf): its plugin sets airstairs_hide to 1 at flight start.
    const objects = acfObjects(
      [
        'P _obja/55/_obj_flags 24',
        'P _obja/55/_v10_att_file_stl fuselage.obj',
        'P _obja/56/_obj_flags 28',
        'P _obja/56/_obj_hide_dataref laminar/B738/airstairs_hide',
        'P _obja/56/_v10_att_file_stl GSE/airstairs.obj',
        'P _obja/57/_obj_hide_dataref   ',
        'P _obja/57/_v10_att_file_stl GSE/arrow_3d.obj',
      ].join('\r\n')
    );
    expect(objects.map((o) => o.hideDataref)).toEqual([
      undefined,
      'laminar/B738/airstairs_hide',
      undefined,
    ]);
  });
});
