import { greatCircleNm, unwrapLongitude } from '@/lib/flightplan/builder/geometry';
import {
  type FlightSummary,
  TRACK_ALT,
  TRACK_LAT,
  TRACK_LON,
  type TrackPointTuple,
} from '@/types/flightRecorder';
import type { LonLat, LonLatPath } from '@/types/geo';
import type { Feet, NauticalMiles } from '@/types/units';

/** At most `max` items, evenly spaced, always with the first and the last. */
export function sampleEvenly<T>(items: readonly T[], max: number): T[] {
  if (items.length <= max || max < 2) return [...items];
  const out: T[] = [];
  const step = (items.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(items[Math.round(i * step)]!);
  return out;
}

/**
 * `[lat, lon]` pairs as one `[lon, lat]` line, with longitudes carried past 180 so a track
 * over the Pacific is drawn the short way.
 */
export function unwrappedLine(points: readonly (readonly [number, number])[]): LonLatPath {
  const line: LonLatPath = [];
  let previous: number | null = null;
  for (const [lat, lon] of points) {
    const unwrapped: number = previous === null ? lon : unwrapLongitude(previous, lon);
    line.push([unwrapped, lat]);
    previous = unwrapped;
  }
  return line;
}

/** A recorded track as a line for the map, thinned to `max` points. */
export function trackLine(track: readonly TrackPointTuple[], max = 2000): LonLatPath {
  return unwrappedLine(sampleEvenly(track, max).map((p) => [p[TRACK_LAT], p[TRACK_LON]] as const));
}

export interface LogbookTrackProperties {
  id: string;
  selected: boolean;
}

export interface LogbookPlaceProperties {
  icao: string;
  latitude: number;
  longitude: number;
}

export interface LogbookMapData {
  tracks: GeoJSON.FeatureCollection<GeoJSON.LineString, LogbookTrackProperties>;
  places: GeoJSON.FeatureCollection<GeoJSON.Point, LogbookPlaceProperties>;
}

/**
 * Every flight's line and every airport flown to or from. The selected flight is drawn from
 * its full track when one is given, the rest from the preview kept in the logbook's index.
 */
export function logbookMapData(
  flights: readonly FlightSummary[],
  selectedId: string | null,
  selectedLine: LonLatPath | null
): LogbookMapData {
  const tracks: LogbookMapData['tracks'] = { type: 'FeatureCollection', features: [] };
  const places = new Map<string, LonLat>();
  for (const flight of flights) {
    const selected = flight.id === selectedId;
    const line = selected && selectedLine ? selectedLine : unwrappedLine(flight.preview);
    const first = flight.preview[0];
    const last = flight.preview[flight.preview.length - 1];
    if (flight.departure && first) places.set(flight.departure.icao, [first[1], first[0]]);
    if (flight.arrival && last) places.set(flight.arrival.icao, [last[1], last[0]]);
    if (line.length < 2) continue;
    tracks.features.push({
      type: 'Feature',
      properties: { id: flight.id, selected },
      geometry: { type: 'LineString', coordinates: line },
    });
  }
  return {
    tracks,
    places: {
      type: 'FeatureCollection',
      features: [...places].map(([icao, [longitude, latitude]]) => ({
        type: 'Feature',
        properties: { icao, latitude, longitude },
        geometry: { type: 'Point', coordinates: [longitude, latitude] },
      })),
    },
  };
}

/** Bounds of the whole world as the map shows it when a logbook spans it. */
export const WORLD_BOUNDS: [LonLat, LonLat] = [
  [-168, -56],
  [180, 70],
];
/** A logbook wider than this in longitude is shown as the whole world. */
const WORLD_SPAN_DEG = 200;

/** South-west and north-east corners around the lines, or null when there is nothing to frame. */
export function boundsOfLines(lines: readonly LonLatPath[]): [LonLat, LonLat] | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const line of lines) {
    for (const [lon, lat] of line) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }
  if (west === Infinity) return null;
  return [
    [west, south],
    [east, north],
  ];
}

/** What to frame for all flights at once: their bounds, or the world when they span it. */
export function logbookBounds(data: LogbookMapData): [LonLat, LonLat] | null {
  const bounds = boundsOfLines([
    ...data.tracks.features.map((f) => f.geometry.coordinates as LonLatPath),
    data.places.features.map((f) => f.geometry.coordinates as LonLat),
  ]);
  if (!bounds) return null;
  return bounds[1][0] - bounds[0][0] > WORLD_SPAN_DEG ? WORLD_BOUNDS : bounds;
}

export interface ProfilePoint {
  distanceNm: NauticalMiles;
  altitudeFt: Feet;
}

/** Altitude against distance flown, thinned to `max` points. */
export function altitudeProfile(track: readonly TrackPointTuple[], max = 400): ProfilePoint[] {
  const points = sampleEvenly(track, max);
  const profile: ProfilePoint[] = [];
  let distanceNm = 0;
  points.forEach((p, i) => {
    const before = points[i - 1];
    if (before) {
      distanceNm += greatCircleNm(
        { latitude: before[TRACK_LAT], longitude: before[TRACK_LON] },
        { latitude: p[TRACK_LAT], longitude: p[TRACK_LON] }
      );
    }
    profile.push({ distanceNm, altitudeFt: Math.max(0, p[TRACK_ALT]) });
  });
  return profile;
}

/** A round step that gives a handful of ticks across `span`. */
export function tickStep(span: number, target = 5): number {
  if (!(span > 0)) return 1;
  const raw = span / target;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const lead = raw / magnitude;
  const nice = lead >= 5 ? 5 : lead >= 2 ? 2 : 1;
  return nice * magnitude;
}
