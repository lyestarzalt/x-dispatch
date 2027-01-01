/**
 * What an assistant is told about a network (VATSIM or IVAO): the positions staffed at one
 * airport with its traffic, or the busiest staffed airports. Controllers' names are left
 * out: the answer goes to the service behind the assistant.
 */
import { findAirport } from '@/lib/airports/xplaneCode';
import { greatCircleNm } from '@/lib/flightplan/builder/geometry';
import {
  buildAirportStaffing,
  trafficCountsByAirport,
  trafficCountsForAirport,
} from '@/lib/networkTraffic/stations';
import type { Airport } from '@/lib/xplaneServices/dataService';
import type { NetworkPilot, NetworkStation } from '@/types/networkTraffic';
import { unknownAirport } from './weather';

export function onlineAtAirport(
  icao: string,
  stations: NetworkStation[],
  pilots: NetworkPilot[],
  airports: Airport[]
) {
  const staffing = buildAirportStaffing(stations, airports)[icao];
  return {
    airport: icao,
    positions: (staffing?.stations ?? []).map((station) => ({
      callsign: station.callsign,
      position: station.role,
      frequency: station.frequency || null,
      ...(station.atis && {
        atis_letter: station.atis.code,
        atis: station.atis.lines.join(' '),
      }),
    })),
    ...trafficCountsForAirport(pilots, icao),
  };
}

/** Airports with a position online, the one with the most filed traffic first. */
export function busiestStaffed(
  stations: NetworkStation[],
  pilots: NetworkPilot[],
  airports: Airport[],
  limit: number
) {
  const counts = trafficCountsByAirport(pilots);
  const rows = Object.values(buildAirportStaffing(stations, airports)).map((staffing) => {
    const traffic = counts.get(staffing.icao) ?? { departures: 0, arrivals: 0 };
    return { airport: staffing.icao, positions: staffing.roles, ...traffic };
  });
  rows.sort(
    (a, b) =>
      b.departures + b.arrivals - (a.departures + a.arrivals) || a.airport.localeCompare(b.airport)
  );
  return { staffed_airports: rows.length, airports: rows.slice(0, limit) };
}

export interface PilotFilter {
  /** Start of the callsign: "BAW" for an airline, "BAW123" for one flight. */
  callsign?: string;
  /** ICAO type designator as filed ("B738"). */
  aircraft?: string;
  from?: string;
  to?: string;
  /** Only flights within `within_nm` of this airport. */
  near?: string;
  within_nm?: number;
  on_ground?: boolean;
  limit?: number;
}

/** Flights one search answer lists unless the assistant asks for more. */
export const PILOT_LIST_DEFAULT = 25;
const NEAR_DEFAULT_NM = 50;

/**
 * Flights on a network that match every condition given, nearest first when `near` is set.
 * Pilots are named by callsign only: no real name and no network ID leaves the app.
 */
export function searchPilots(pilots: NetworkPilot[], airports: Airport[], filter: PilotFilter) {
  const upper = (text: string | undefined) => text?.trim().toUpperCase() ?? '';
  const callsign = upper(filter.callsign);
  const aircraft = upper(filter.aircraft);
  const from = upper(filter.from);
  const to = upper(filter.to);
  const centre = filter.near ? findAirport(airports, upper(filter.near)) : undefined;
  if (filter.near && !centre) {
    return { error: unknownAirport(filter.near), pilots_online: 0, matching: 0, flights: [] };
  }
  const withinNm = filter.within_nm ?? NEAR_DEFAULT_NM;

  const matches: { pilot: NetworkPilot; distanceNm: number | null }[] = [];
  for (const pilot of pilots) {
    const plan = pilot.flightPlan;
    if (callsign && !pilot.callsign.toUpperCase().startsWith(callsign)) continue;
    if (aircraft && upper(plan?.aircraft ?? undefined) !== aircraft) continue;
    if (from && plan?.departure !== from) continue;
    if (to && plan?.arrival !== to) continue;
    if (filter.on_ground !== undefined && pilot.onGround !== filter.on_ground) continue;
    let distanceNm: number | null = null;
    if (centre) {
      distanceNm = greatCircleNm(
        { latitude: centre.lat, longitude: centre.lon },
        { latitude: pilot.latitude, longitude: pilot.longitude }
      );
      if (distanceNm > withinNm) continue;
    }
    matches.push({ pilot, distanceNm });
  }
  if (centre) matches.sort((a, b) => (a.distanceNm ?? 0) - (b.distanceNm ?? 0));

  const shown = matches.slice(0, filter.limit ?? PILOT_LIST_DEFAULT);
  return {
    error: undefined,
    pilots_online: pilots.length,
    matching: matches.length,
    ...(shown.length < matches.length && { not_shown: matches.length - shown.length }),
    flights: shown.map(({ pilot, distanceNm }) => ({
      callsign: pilot.callsign,
      aircraft: pilot.flightPlan?.aircraft ?? null,
      from: pilot.flightPlan?.departure ?? null,
      to: pilot.flightPlan?.arrival ?? null,
      rules: pilot.flightPlan?.flightRules ?? null,
      filed_cruise_ft: pilot.flightPlan?.cruiseAltitudeFt ?? null,
      altitude_ft: Math.round(pilot.altitudeFt),
      groundspeed_kts: Math.round(pilot.groundspeedKts),
      heading_deg: Math.round(pilot.headingDeg),
      on_ground: pilot.onGround,
      latitude: Math.round(pilot.latitude * 100) / 100,
      longitude: Math.round(pilot.longitude * 100) / 100,
      ...(distanceNm !== null && { distance_nm: Math.round(distanceNm) }),
    })),
  };
}
