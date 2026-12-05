/**
 * The flight plan files the planner can write, one per add-on FMS. The shapes
 * come from the add-ons' own manuals and sample files (X-Plane's .fms spec,
 * Rotate's one-line company route, FlightFactor's corte.in); the writers are in
 * `exportFile.ts`, the folders in `exportFolders.ts` (main process only).
 */

export type PlanExportFormatId =
  | 'xplane'
  | 'flightfactorBoeing'
  | 'flightfactorA320'
  | 'rotate'
  | 'jardesign'
  | 'ixeg'
  | 'garminGtn';

/** The file goes in Output/FMS plans, which X-Plane and most add-ons read. */
export interface FmsPlansFolder {
  kind: 'fmsPlans';
}

/** The file goes in the Garmin GTN trainer's plan folder, which the Reality XP GTN reads. */
export interface GtnTrainerFolder {
  kind: 'gtnTrainer';
}

/** The file goes inside the add-on's own folder under Aircraft. */
export interface AircraftFolder {
  kind: 'aircraft';
  /** Matched against the folder holding the .acf, one or two levels under Aircraft. */
  match: RegExp;
  /** Route folders inside that aircraft folder: the first that exists, else the first one, created. */
  routeFolders: readonly string[];
}

export interface PlanExportFormat {
  id: PlanExportFormatId;
  /** Product name, shown as is in every language. */
  label: string;
  /** Extension of a plan file, or the fixed file name the add-on reads. */
  file: { extension: string } | { name: string };
  folder: FmsPlansFolder | AircraftFolder | GtnTrainerFolder;
  /** `append` adds a route line to a file holding every route (corte.in). */
  mode: 'write' | 'append';
}

export const PLAN_EXPORT_FORMATS: readonly PlanExportFormat[] = [
  {
    id: 'xplane',
    label: 'X-Plane',
    file: { extension: '.fms' },
    folder: { kind: 'fmsPlans' },
    mode: 'write',
  },
  {
    // The 757, 767 and 777 FMS load an .fms only when it names no procedure.
    id: 'flightfactorBoeing',
    label: 'FlightFactor 757 / 767 / 777',
    file: { extension: '.fms' },
    folder: { kind: 'fmsPlans' },
    mode: 'write',
  },
  {
    id: 'flightfactorA320',
    label: 'FlightFactor A320 Ultimate',
    file: { name: 'corte.in' },
    folder: {
      kind: 'aircraft',
      match: /flight ?factor.*a320|a320.*ultimate/i,
      routeFolders: ['data'],
    },
    mode: 'append',
  },
  {
    // The MD-80 reads saved-routes; the MD-11 keeps its routes a folder deeper.
    id: 'rotate',
    label: 'Rotate MD-80 / MD-11',
    file: { extension: '.txt' },
    folder: {
      kind: 'aircraft',
      match: /rotate/i,
      routeFolders: ['saved-routes', 'user-files/saved-routes', 'user-data/saved-routes'],
    },
    mode: 'write',
  },
  {
    id: 'jardesign',
    label: 'JARDesign',
    file: { extension: '.txt' },
    folder: { kind: 'aircraft', match: /jar ?design/i, routeFolders: ['FlightPlans'] },
    mode: 'write',
  },
  {
    id: 'ixeg',
    label: 'IXEG 737 Classic',
    file: { extension: '.fpl' },
    folder: { kind: 'aircraft', match: /ixeg/i, routeFolders: ['coroutes'] },
    mode: 'write',
  },
  {
    id: 'garminGtn',
    label: 'Garmin GTN (Reality XP)',
    file: { extension: '.gfp' },
    folder: { kind: 'gtnTrainer' },
    mode: 'write',
  },
];

export function planExportFormat(id: PlanExportFormatId): PlanExportFormat {
  const format = PLAN_EXPORT_FORMATS.find((f) => f.id === id);
  if (!format) throw new Error(`Unknown export format ${id}`);
  return format;
}

export function isPlanExportFormatId(value: unknown): value is PlanExportFormatId {
  return typeof value === 'string' && PLAN_EXPORT_FORMATS.some((f) => f.id === value);
}
