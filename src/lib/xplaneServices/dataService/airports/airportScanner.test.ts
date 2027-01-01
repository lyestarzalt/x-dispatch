import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/utils/logger', () => ({
  default: {
    main: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    data: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

const { scanAptFile, standSizeCode } = await import('./airportScanner');

let tmpDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-scanner-'));
});

afterEach(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

function writeApt(lines: string[]): string {
  const file = path.join(tmpDir, 'apt.dat');
  fs.writeFileSync(file, ['I', '1200 Generated', '', ...lines, '99', ''].join('\n'));
  return file;
}

const RUNWAY = '100 45.00 1 0 0.00 1 2 1 06  41.65 -70.52 0 0 1 0 0 0 24  41.66 -70.51 0 0 1 0 0 0';

describe('standSizeCode', () => {
  it('reads the ICAO code letter of a 1301 row', () => {
    expect(standSizeCode('1301 E airline DLH LH')).toBe('E');
    expect(standSizeCode('1301 F cargo')).toBe('F');
  });

  it('ignores a blank or unknown size', () => {
    expect(standSizeCode('1301   general_aviation')).toBeUndefined();
    expect(standSizeCode('1301 Z ga')).toBeUndefined();
  });
});

describe('scanAptFile stand sizes', () => {
  it('keeps the widest stand code per airport', async () => {
    const file = writeApt([
      '1 10 0 0 KAAA Alpha Field',
      RUNWAY,
      '1300 41.65 -70.52 90.0 gate jets Gate 1',
      '1301 C airline',
      '1300 41.65 -70.52 90.0 gate heavy Gate 2',
      '1301 E airline',
      '1300 41.65 -70.52 90.0 tie_down props Spot 3',
      '1301 A general_aviation',
      '1 10 0 0 KBBB Bravo Strip',
      RUNWAY,
      '1300 41.65 -70.52 90.0 tie_down props Spot 1',
    ]);

    const { airports } = await scanAptFile(file);

    expect(airports.get('KAAA')?.maxStandCode).toBe('E');
    expect(airports.get('KBBB')?.maxStandCode).toBeUndefined();
  });
});

describe('scanAptFile primary surface', () => {
  it('takes the best runway by what it is made of, not by its code', async () => {
    // A grass strip (3) beside a runway in X-Plane 12's near-black asphalt (35), as at RJTT.
    const file = writeApt([
      '1 10 0 0 KAAA Alpha Field',
      RUNWAY.replace(/^100 (\S+) \S+/, '100 $1 3'),
      RUNWAY.replace(/^100 (\S+) \S+/, '100 $1 35'),
      '1 10 0 0 KBBB Bravo Strip',
      RUNWAY.replace(/^100 (\S+) \S+/, '100 $1 35'),
      RUNWAY.replace(/^100 (\S+) \S+/, '100 $1 3'),
    ]);

    const { airports } = await scanAptFile(file);

    expect(airports.get('KAAA')?.primarySurfaceType).toBe(35);
    expect(airports.get('KBBB')?.primarySurfaceType).toBe(35);
  });
});

describe('scanAptFile airport codes', () => {
  it('keeps the ICAO, FAA and local codes beside the header ID (Port McNeill, GitHub #523)', async () => {
    const file = writeApt([
      '1    209 0 0 AT5 Port McNeill',
      '1302 city Port Mcneill',
      '1302 datum_lat 50.575555556',
      '1302 datum_lon -127.028611111',
      '1302 iata_code YMP',
      '1302 local_code CAT5',
      RUNWAY,
      '1 10 0 0 XKAA Alpha Field',
      '1302 icao_code KAAA',
      '1302 faa_code AAA',
      RUNWAY,
    ]);

    const { airports } = await scanAptFile(file);

    expect(airports.get('AT5')).toMatchObject({ icao: 'AT5', localCode: 'CAT5', iataCode: 'YMP' });
    expect(airports.get('AT5')?.icaoCode).toBeUndefined();
    expect(airports.get('XKAA')).toMatchObject({ icaoCode: 'KAAA', faaCode: 'AAA' });
  });

  it('keeps the codes of an airport whose other metadata is malformed', async () => {
    const file = writeApt([
      '1 10 0 0 AT4 Qualicum Beach',
      '1302 iata_code TOOLONG',
      '1302 local_code CAT4',
      RUNWAY,
    ]);

    const { airports } = await scanAptFile(file);

    expect(airports.get('AT4')?.localCode).toBe('CAT4');
  });
});
