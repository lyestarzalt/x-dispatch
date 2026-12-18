import type { Degrees, TrueDegrees } from '@/types/units';

/** What a picture of the 3D preview shows, for its file name and the text kept in the file. */
export interface PictureSubject {
  /** The aircraft's ICAO type (`B738`); empty when its file gives none. */
  aircraftCode: string;
  aircraftName: string;
  /** Livery folder name, or `Default`. */
  livery: string;
  /** When the picture was taken. */
  takenAt: Date;
  /** Where the flight starts, when a start is chosen. */
  start?: {
    /** Airport ICAO; empty for a point picked on the map. */
    airport: string;
    /** The stand, runway end or pin, as the app names it. */
    name: string;
    /** [-90, 90] */
    latitude: Degrees;
    /** [-180, 180] */
    longitude: Degrees;
    /** [0, 360) */
    heading: TrueDegrees;
  };
  /** The picture was ray traced. */
  traced: boolean;
}

/** A part of a file name: letters, digits and dashes only, so it is valid on every system. */
function namePart(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * The picture's file name: type, livery and the local date and time to the second, so no two
 * pictures share a name and a folder of them sorts by aircraft, then livery, then time.
 * `B738_KLM_2026-12-18_071530.png`.
 */
export function pictureFileName(subject: PictureSubject): string {
  const at = subject.takenAt;
  const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}_${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
  const parts = [
    namePart(subject.aircraftCode) || namePart(subject.aircraftName) || 'aircraft',
    namePart(subject.livery),
    stamp,
  ];
  return `${parts.filter(Boolean).join('_')}.png`;
}

/** The text kept inside the picture's file (see `addPngText`), by PNG keyword. */
export function pictureText(subject: PictureSubject): Record<string, string> {
  const { start } = subject;
  const aircraft = [subject.aircraftCode, subject.aircraftName].filter(Boolean).join(' ');
  return {
    Title: `${aircraft}, ${subject.livery}`,
    Software: 'X-Dispatch',
    'Creation Time': subject.takenAt.toISOString(),
    Aircraft: aircraft,
    Livery: subject.livery,
    Airport: start?.airport ?? '',
    Position: start?.name ?? '',
    Latitude: start ? start.latitude.toFixed(6) : '',
    Longitude: start ? start.longitude.toFixed(6) : '',
    Heading: start ? start.heading.toFixed(0) : '',
    Render: subject.traced ? 'ray traced' : 'preview',
  };
}
