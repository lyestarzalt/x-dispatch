import type { FMSFlightPlan, FMSWaypoint } from '@/types/fms';
import { NAT_TRACK_RE } from './routeTokens';

const FMS_VERSION = 1100;

function runwayField(runway: string | undefined): string | undefined {
  if (!runway) return undefined;
  const bare = runway.toUpperCase().replace(/^RW/, '');
  return `RW${bare}`;
}

function waypointLine(wp: FMSWaypoint): string {
  // X-Plane knows airways, not the day's NAT tracks: a track leg is a direct leg to it.
  const via = NAT_TRACK_RE.test(wp.via) ? 'DRCT' : wp.via;
  return [
    wp.type,
    wp.id,
    via,
    wp.altitude.toFixed(6),
    wp.latitude.toFixed(6),
    wp.longitude.toFixed(6),
  ].join(' ');
}

export interface SerializeFmsOptions {
  /**
   * Write the runway, SID, STAR and approach lines. Off for the FlightFactor
   * Boeings, whose FMS rejects a file that names a procedure.
   */
  procedures?: boolean;
}

/** X-Plane 11/12 FMS v1100 text. Optional header lines are omitted rather than left blank. */
export function serializeFms(plan: FMSFlightPlan, options: SerializeFmsOptions = {}): string {
  const procedures = options.procedures ?? true;
  // The spec makes CYCLE mandatory as line three; the parser copes with a missing one, so it is
  // only written when known.
  const lines: string[] = ['I', `${FMS_VERSION} Version`];
  if (plan.cycle) lines.push(`CYCLE ${plan.cycle}`);
  lines.push(`ADEP ${plan.departure.icao}`);
  const depRwy = procedures ? runwayField(plan.departure.runway) : undefined;
  if (depRwy) lines.push(`DEPRWY ${depRwy}`);
  if (procedures && plan.departure.sid) lines.push(`SID ${plan.departure.sid}`);
  if (procedures && plan.departure.sidTransition) {
    lines.push(`SIDTRANS ${plan.departure.sidTransition}`);
  }
  lines.push(`ADES ${plan.arrival.icao}`);
  const desRwy = procedures ? runwayField(plan.arrival.runway) : undefined;
  if (desRwy) lines.push(`DESRWY ${desRwy}`);
  // X-Plane rejects a STAR or approach without DESRWY, so without a runway they are left out.
  if (desRwy) {
    if (plan.arrival.star) lines.push(`STAR ${plan.arrival.star}`);
    if (plan.arrival.starTransition) lines.push(`STARTRANS ${plan.arrival.starTransition}`);
    if (plan.arrival.approach) lines.push(`APP ${plan.arrival.approach}`);
    if (plan.arrival.approachTransition) {
      lines.push(`APPTRANS ${plan.arrival.approachTransition}`);
    }
  }
  lines.push(`NUMENR ${plan.waypoints.length}`);
  for (const wp of plan.waypoints) lines.push(waypointLine(wp));
  return `${lines.join('\n')}\n`;
}

/** Safe file stem for Output/FMS plans, for example EHAMEDDF or EHAM-EDDF01. */
export function fmsFileStem(departureIcao: string, arrivalIcao: string, suffix = ''): string {
  const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return `${clean(departureIcao)}${clean(arrivalIcao)}${suffix}`;
}
