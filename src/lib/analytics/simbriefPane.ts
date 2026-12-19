import { ANALYTICS_SIMBRIEF_ERRORS, type AnalyticsEventProps } from './events';

type SimbriefError = (typeof ANALYTICS_SIMBRIEF_ERRORS)[number];

/** What happened in one visit to the planner's SimBrief pane. */
export interface SimbriefPaneVisit {
  /** An OFP was made. */
  created: boolean;
  /** The last Create that failed: the thrown error, read for its code only. */
  failure: unknown;
}

/** What the pane showed when it closed. */
export interface SimbriefPaneState {
  signedIn: boolean;
  /** ICAO type of the picked aircraft. */
  aircraftIcao: string | undefined;
  /** The picked airframe; undefined is SimBrief's default one. */
  airframeOwn: boolean | undefined;
  optionCount: number;
}

function errorCode(failure: unknown): SimbriefError {
  const code = (failure as { code?: unknown } | null)?.code;
  return (ANALYTICS_SIMBRIEF_ERRORS as readonly unknown[]).includes(code)
    ? (code as SimbriefError)
    : 'other';
}

/** The simbrief_pane_closed properties for a visit: how far it got, never the flight. */
export function simbriefPaneSummary(
  visit: SimbriefPaneVisit,
  state: SimbriefPaneState
): AnalyticsEventProps<'simbrief_pane_closed'> {
  const failed = !visit.created && visit.failure !== null;
  return {
    outcome: visit.created ? 'created' : failed ? 'failed' : 'left',
    signed_in: state.signedIn,
    aircraft_type: state.aircraftIcao || null,
    airframe: state.airframeOwn === undefined ? 'default' : state.airframeOwn ? 'own' : 'shared',
    options_set: state.optionCount,
    error_code: failed ? errorCode(visit.failure) : null,
  };
}
