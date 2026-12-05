import { fmsFileStem, serializeFms } from '@/lib/flightplan/builder/fmsWriter';
import {
  type ProcedureParts,
  planForFile,
  planForRoute,
} from '@/lib/flightplan/builder/procedures';
import type { FMSFlightPlan } from '@/types/fms';
import type { Feet } from '@/types/units';
import { type PlanExportFormatId, planExportFormat } from './formats';
import { garminGfp, routeString } from './routeString';

export interface PlanExportFile {
  /** File name inside the format's folder. */
  filename: string;
  content: string;
}

function fileName(id: PlanExportFormatId, stem: string): string {
  const file = planExportFormat(id).file;
  return 'name' in file ? file.name : `${stem}${file.extension}`;
}

/** A file name the pilot typed, as the add-on CDUs can key it: capitals, digits, dash, underscore. */
export function exportFileStem(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

/**
 * The file one add-on reads for this plan. `base` is the resolved route (airports
 * and enroute fixes), `parts` the chosen procedures. `name` replaces the ORIGDEST
 * file name when the pilot typed one.
 */
export function buildExportFile(
  id: PlanExportFormatId,
  base: FMSFlightPlan,
  parts: ProcedureParts,
  cruiseAltitudeFt: Feet | null,
  name?: string
): PlanExportFile {
  const stem = exportFileStem(name ?? '') || fmsFileStem(base.departure.icao, base.arrival.icao);
  const filename = fileName(id, stem);
  switch (id) {
    case 'xplane':
      return { filename, content: serializeFms(planForFile(base, parts)) };
    case 'flightfactorBoeing':
      // The FMS rejects a file naming a procedure, so the join fixes stay in as plain legs.
      return {
        filename,
        content: serializeFms(planForRoute(base, parts), { procedures: false }),
      };
    case 'rotate':
    case 'jardesign':
    case 'ixeg':
      return {
        filename,
        content: `${routeString(planForRoute(base, parts), { procedures: 'generic' })}\n`,
      };
    case 'garminGtn':
      return { filename, content: `${garminGfp(planForRoute(base, parts))}\n` };
    case 'flightfactorA320': {
      const line = routeString(planForRoute(base, parts), {
        procedures: 'named',
        departureRunway: true,
        flightLevelFt: cruiseAltitudeFt,
      });
      return { filename, content: `RTE ${stem} ${line}\n` };
    }
  }
}

/**
 * Adds a `RTE NAME ...` line to a corte.in, which holds every company route. A
 * name already in the file gets its last two characters numbered (EHAMED01).
 */
export function appendCorteRoute(existing: string, line: string): { text: string; name: string } {
  const taken = new Set(
    existing
      .split(/\r?\n/)
      .map((l) => l.trim().toUpperCase().split(/\s+/)[1])
      .filter((name): name is string => !!name)
  );
  const [, requested = '', ...rest] = line.trim().split(/\s+/);
  let name = requested.toUpperCase();
  for (let i = 1; taken.has(name) && i < 99; i++) {
    name = `${requested.slice(0, 6)}${String(i).padStart(2, '0')}`;
  }
  const route = `RTE ${name} ${rest.join(' ')}\n`;
  const separator = existing && !existing.endsWith('\n') ? '\n' : '';
  return { text: `${existing}${separator}${route}`, name };
}
