/**
 * A SimBrief OFP and a logbook entry as an assistant reads them: the figures
 * the pilot sees on the page, without the navlog, the track or the NOTAMs.
 */
import { parseDurationSeconds, primaryAlternate } from '@/lib/simbrief/ofp';
import { parseStepClimbs } from '@/lib/simbrief/stepClimbs';
import type { FlightSummary, LandingReport } from '@/types/flightRecorder';
import type { SimBriefAirport, SimBriefOFP } from '@/types/simbrief';

const num = (value: string | undefined): number | null => {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) ? n : null;
};
const text = (value: string | undefined): string | null => (value ? value : null);
const minutes = (value: string | undefined): number | null => {
  const seconds = parseDurationSeconds(value);
  return seconds === null ? null : Math.round(seconds / 60);
};

function airport(a: SimBriefAirport) {
  return {
    icao: a.icao_code,
    name: a.name,
    planned_runway: text(a.plan_rwy),
    metar: text(a.metar),
  };
}

export function simbriefBriefing(ofp: SimBriefOFP) {
  const g = ofp.general;
  const alternate = primaryAlternate(ofp);
  return {
    flight: `${g.icao_airline ?? ''}${g.flight_number ?? ''}` || null,
    aircraft: { icao: ofp.aircraft.icao_code, name: ofp.aircraft.name, reg: ofp.aircraft.reg },
    generated: text(ofp.params.time_generated),
    airac_cycle: text(ofp.params.airac),
    from: airport(ofp.origin),
    to: airport(ofp.destination),
    alternate: alternate ? { icao: alternate.icao_code, name: alternate.name } : null,
    route: g.route,
    sid: text(g.sid_ident),
    star: text(g.star_ident),
    initial_altitude_ft: num(g.initial_altitude),
    step_climbs: parseStepClimbs(g.stepclimb_string).map((s) => ({
      at: s.fix,
      altitude_ft: s.altitudeFt,
    })),
    cruise_mach: num(g.cruise_mach),
    cost_index: text(g.costindex),
    distance_nm: num(g.route_distance),
    time_enroute_min: minutes(ofp.times.est_time_enroute),
    block_time_min: minutes(ofp.times.est_block),
    average_wind_component_kts: num(g.avg_wind_comp),
    /** Every fuel and weight figure below is in this unit. */
    weight_unit: ofp.params.units === 'kgs' ? 'kg' : 'lbs',
    fuel: {
      block: num(ofp.fuel.plan_ramp),
      takeoff: num(ofp.fuel.plan_takeoff),
      trip: num(ofp.fuel.enroute_burn),
      landing: num(ofp.fuel.plan_landing),
      taxi: num(ofp.fuel.taxi),
      contingency: num(ofp.fuel.contingency),
      alternate: num(ofp.fuel.alternate_burn),
      reserve: num(ofp.fuel.reserve),
      extra: num(ofp.fuel.extra),
    },
    weights: {
      passengers: num(ofp.weights.pax_count),
      payload: num(ofp.weights.payload),
      zero_fuel: num(ofp.weights.est_zfw),
      takeoff: num(ofp.weights.est_tow),
      landing: num(ofp.weights.est_ldw),
      max_takeoff: num(ofp.weights.max_tow),
      max_landing: num(ofp.weights.max_ldw),
    },
  };
}

function landingEntry(l: LandingReport) {
  return {
    rating: l.rating,
    touchdown_rate_fpm: Math.round(l.touchdownRateFpm),
    peak_g: Number(l.peakG.toFixed(2)),
    groundspeed_kts: Math.round(l.groundspeedKt),
    pitch_deg: Number(l.pitchDeg.toFixed(1)),
    roll_deg: Number(l.rollDeg.toFixed(1)),
    flare: l.flare,
    float_seconds: Number(l.floatSec.toFixed(1)),
    bounces: l.bounces,
    runway: l.runway
      ? {
          airport: l.runway.icao,
          runway: l.runway.runway,
          distance_past_threshold_m: Math.round(l.runway.distancePastThresholdM),
          centerline_offset_m: Number(l.runway.centerlineOffsetM.toFixed(1)),
        }
      : null,
  };
}

/** One logbook line. `landings` replaces the last landing when the full flight is read. */
export function logbookEntry(f: FlightSummary, landings?: LandingReport[]) {
  return {
    id: f.id,
    started: new Date(f.startedAt).toISOString(),
    status: f.status,
    aircraft: f.aircraft.name ?? f.aircraft.icao,
    from: f.departure?.icao ?? null,
    to: f.arrival?.icao ?? null,
    block_time_min: Math.round(f.blockTimeSec / 60),
    air_time_min: Math.round(f.airTimeSec / 60),
    distance_nm: Math.round(f.distanceNm),
    max_altitude_ft: Math.round(f.maxAltFt),
    max_groundspeed_kts: Math.round(f.maxGroundspeedKt),
    fuel_burned_kg:
      f.fuelStartKg !== null && f.fuelEndKg !== null
        ? Math.round(f.fuelStartKg - f.fuelEndKg)
        : null,
    ...(landings
      ? { landings: landings.map(landingEntry) }
      : { landing: f.landing ? landingEntry(f.landing) : null, landing_count: f.landingCount }),
  };
}
