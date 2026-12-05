import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveExportDir } from './exportFolders';

const opts = { platform: 'darwin' as const, documentsPath: '/Users/pilot/Documents' };

let xplane: string;

function aircraft(...segments: string[]): string {
  const dir = path.join(xplane, 'Aircraft', ...segments);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'plane.acf'), 'I\n');
  return dir;
}

beforeEach(() => {
  xplane = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-export-'));
});

afterEach(() => {
  fs.rmSync(xplane, { recursive: true, force: true });
});

describe('resolveExportDir', () => {
  it('uses Output/FMS plans for the .fms formats, installed aircraft or not', async () => {
    const fmsPlans = path.join(xplane, 'Output', 'FMS plans');
    expect(await resolveExportDir(xplane, 'xplane', opts)).toBe(fmsPlans);
    expect(await resolveExportDir(xplane, 'flightfactorBoeing', opts)).toBe(fmsPlans);
  });

  it('finds the add-on one or two folders under Aircraft, by folder name', async () => {
    const ixeg = aircraft('X-Aviation', 'IXEG 737 Classic');
    const jar = aircraft('Extra Aircraft', '320JARDesign');
    const ffa = aircraft('FlightFactor A320 ultimate');
    expect(await resolveExportDir(xplane, 'ixeg', opts)).toBe(path.join(ixeg, 'coroutes'));
    expect(await resolveExportDir(xplane, 'jardesign', opts)).toBe(path.join(jar, 'FlightPlans'));
    expect(await resolveExportDir(xplane, 'flightfactorA320', opts)).toBe(path.join(ffa, 'data'));
  });

  it('picks the route folder the add-on already has, or the first known one', async () => {
    const md11 = aircraft('Rotate-MD-11');
    fs.mkdirSync(path.join(md11, 'user-files', 'saved-routes'), { recursive: true });
    expect(await resolveExportDir(xplane, 'rotate', opts)).toBe(
      path.join(md11, 'user-files', 'saved-routes')
    );
    fs.rmSync(md11, { recursive: true, force: true });
    const md80 = aircraft('Rotate-MD-80-v1.44');
    expect(await resolveExportDir(xplane, 'rotate', opts)).toBe(path.join(md80, 'saved-routes'));
  });

  it('ignores a vendor folder without an .acf and anything three levels down', async () => {
    fs.mkdirSync(path.join(xplane, 'Aircraft', 'Rotate', 'deep', 'Rotate-MD-11'), {
      recursive: true,
    });
    expect(await resolveExportDir(xplane, 'rotate', opts)).toBeNull();
  });

  it('copes with a missing Aircraft folder', async () => {
    fs.rmSync(path.join(xplane, 'Aircraft'), { recursive: true, force: true });
    expect(await resolveExportDir(xplane, 'ixeg', opts)).toBeNull();
  });
});

describe('resolveExportDir for the Garmin GTN', () => {
  const docs = '/Users/pilot/Documents';
  it('uses the trainer folder under ProgramData on Windows, or the one GTNSIMDATA names', async () => {
    expect(
      await resolveExportDir(xplane, 'garminGtn', { platform: 'win32', documentsPath: docs })
    ).toBe('C:\\ProgramData\\Garmin\\Trainers\\Databases\\FPLN');
    expect(
      await resolveExportDir(xplane, 'garminGtn', {
        platform: 'win32',
        documentsPath: docs,
        gtnSimData: 'D:\\GTN',
      })
    ).toBe('D:\\GTN\\Databases\\FPLN');
  });

  it('uses Documents/Garmin/Trainers/GTN/FPLN elsewhere', async () => {
    expect(
      await resolveExportDir(xplane, 'garminGtn', { platform: 'darwin', documentsPath: docs })
    ).toBe(path.join(docs, 'Garmin', 'Trainers', 'GTN', 'FPLN'));
  });
});
