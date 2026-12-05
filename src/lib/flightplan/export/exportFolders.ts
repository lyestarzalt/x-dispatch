/**
 * Where each export format's file goes, resolved in the main process from the
 * X-Plane folder. An add-on aircraft is found by folder name, one or two levels
 * under Aircraft, so a copy in "Extra Aircraft" counts too.
 */
import * as fs from 'fs';
import * as path from 'path';
import { isDirEntrySync } from '@/lib/utils/fsEntries';
import { type PlanExportFormatId, planExportFormat } from './formats';

async function subfolders(dir: string): Promise<string[]> {
  try {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    return entries.filter((e) => isDirEntrySync(e, dir)).map((e) => path.join(dir, e.name));
  } catch {
    return [];
  }
}

async function hasAcf(dir: string): Promise<boolean> {
  try {
    const names = await fs.promises.readdir(dir);
    return names.some((n) => n.toLowerCase().endsWith('.acf'));
  } catch {
    return false;
  }
}

/** Every folder holding an .acf, one or two levels under Aircraft, sorted by name. */
async function installedAircraft(xplanePath: string): Promise<string[]> {
  const top = await subfolders(path.join(xplanePath, 'Aircraft'));
  const nested = (await Promise.all(top.map(subfolders))).flat();
  const found: string[] = [];
  for (const dir of [...top, ...nested]) {
    if (await hasAcf(dir)) found.push(dir);
  }
  return found.sort((a, b) => path.basename(a).localeCompare(path.basename(b)));
}

export interface ExportDirOptions {
  platform: NodeJS.Platform;
  /** The user's Documents folder. */
  documentsPath: string;
  /** The GTN trainer's data folder when the GTNSIMDATA variable names one. */
  gtnSimData?: string;
}

/** The Garmin GTN trainer's plan folder: fixed on Windows (trainer 6.41 and later), Documents elsewhere. */
function gtnTrainerDir({ platform, documentsPath, gtnSimData }: ExportDirOptions): string {
  if (platform === 'win32') {
    return gtnSimData
      ? `${gtnSimData.replace(/[\\/]+$/, '')}\\Databases\\FPLN`
      : 'C:\\ProgramData\\Garmin\\Trainers\\Databases\\FPLN';
  }
  return path.join(documentsPath, 'Garmin', 'Trainers', 'GTN', 'FPLN');
}

/**
 * The folder a format's file goes in: Output/FMS plans, the GTN trainer's plan
 * folder, or the add-on's route folder (the one it already has, else the first
 * known one). Null when the add-on is not installed.
 */
export async function resolveExportDir(
  xplanePath: string,
  id: PlanExportFormatId,
  options: ExportDirOptions
): Promise<string | null> {
  const folder = planExportFormat(id).folder;
  if (folder.kind === 'fmsPlans') return path.join(xplanePath, 'Output', 'FMS plans');
  if (folder.kind === 'gtnTrainer') return gtnTrainerDir(options);
  const aircraft = await installedAircraft(xplanePath);
  const aircraftDir = aircraft.find((dir) => folder.match.test(path.basename(dir)));
  if (!aircraftDir) return null;
  for (const candidate of folder.routeFolders) {
    const dir = path.join(aircraftDir, candidate);
    if (fs.existsSync(dir)) return dir;
  }
  return path.join(aircraftDir, folder.routeFolders[0]!);
}
