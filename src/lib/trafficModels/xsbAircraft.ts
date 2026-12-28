/**
 * The index of a multiplayer model package (Bluebell, X-CSL and the like): its
 * `xsb_aircraft.txt`, which names each model's object file and the aircraft types, airlines
 * and liveries it stands for.
 *
 *   EXPORT_NAME __Bluebell_Airbus
 *   OBJ8_AIRCRAFT A320_BAW
 *   OBJ8 SOLID YES __Bluebell_Airbus/A320/A320_BAW.obj
 *   VERT_OFFSET 3.5
 *   AIRLINE A320 BAW
 */
import type { Meters } from '@/types/units';

export interface XsbAircraft {
  /** The package's own name for the model: `A320_BAW`. */
  id: string;
  /**
   * Its solid object: the export name of the package it is in, then the path inside that
   * package, with `/` between folders.
   */
  object: { exportName: string; path: string } | null;
  /** A texture that replaces the one the object names; null to keep the object's own. */
  texture: string | null;
  /** How far the model's origin stands above the ground with the gear down. */
  vertOffsetM: Meters;
  /** The aircraft it stands for: a type alone, or a type in an airline's paint. */
  matches: { type: string; airline: string | null }[];
}

export interface XsbPackage {
  /** The name other packages reach this one's files by; null when it gives none. */
  exportName: string | null;
  aircraft: XsbAircraft[];
}

/** Reads one `xsb_aircraft.txt`. Lines this reader has no use for are passed over. */
export function parseXsbAircraft(text: string): XsbPackage {
  let exportName: string | null = null;
  const aircraft: XsbAircraft[] = [];
  let current: XsbAircraft | null = null;
  for (const raw of text.split('\n')) {
    const words = raw.trim().split(/\s+/);
    const [command, first, second, third, fourth] = words;
    if (!command || command.startsWith('#')) continue;
    if (command === 'EXPORT_NAME') {
      exportName = first ?? null;
    } else if (command === 'OBJ8_AIRCRAFT') {
      current = { id: first ?? '', object: null, texture: null, vertOffsetM: 0, matches: [] };
      if (current.id) aircraft.push(current);
    } else if (!current) {
      continue;
    } else if (command === 'OBJ8' && first === 'SOLID' && third && !current.object) {
      // Packages written on Windows or classic Mac OS part folders with `\` or `:`.
      const parts = third.split(/[/\\:]/).filter(Boolean);
      const [head, ...rest] = parts;
      if (head && rest.length > 0) {
        current.object = { exportName: head, path: rest.join('/') };
        current.texture = fourth ?? null;
      }
    } else if (command === 'VERT_OFFSET') {
      const offset = Number(first);
      if (Number.isFinite(offset)) current.vertOffsetM = offset;
    } else if (command === 'ICAO' && first) {
      current.matches.push({ type: first.toUpperCase(), airline: null });
    } else if ((command === 'AIRLINE' || command === 'LIVERY') && first && second) {
      current.matches.push({ type: first.toUpperCase(), airline: second.toUpperCase() });
    }
  }
  return { exportName, aircraft: aircraft.filter((entry) => entry.object !== null) };
}
