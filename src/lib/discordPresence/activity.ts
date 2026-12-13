import { isRecord } from '@/lib/utils/typeGuards';

/**
 * What the main window asks main to show on the pilot's Discord profile.
 * The window owns the settings and the flight; main owns the connection.
 */
export interface PresenceRequest {
  /** Off: the activity is cleared and the connection to Discord is closed. */
  enabled: boolean;
  /** First line under the app name, e.g. `EHAM to EGLL`. */
  details?: string;
  /** Second line, e.g. the aircraft type `B738`. */
  state?: string;
}

export const PRESENCE_OFF: PresenceRequest = { enabled: false };

/** Discord refuses a line shorter than 2 or longer than 128 characters. */
const MIN_LINE_LENGTH = 2;
const MAX_LINE_LENGTH = 128;

function presenceLine(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const line = value.trim().slice(0, MAX_LINE_LENGTH);
  return line.length >= MIN_LINE_LENGTH ? line : undefined;
}

export interface PresenceInput {
  /** Settings: show X-Dispatch on Discord at all. */
  presence: boolean;
  /** Settings: also show the route and the aircraft. */
  flightDetails: boolean;
  departureIcao: string | null;
  arrivalIcao: string | null;
  /** Aircraft type from the running simulator, null while X-Plane is not connected. */
  aircraftType: string | null;
}

/** The request for the current settings and flight. Lines are English: other people read them. */
export function buildPresenceRequest(input: PresenceInput): PresenceRequest {
  if (!input.presence) return PRESENCE_OFF;
  if (!input.flightDetails) return { enabled: true };
  const request: PresenceRequest = { enabled: true };
  const details =
    input.departureIcao && input.arrivalIcao
      ? presenceLine(`${input.departureIcao} to ${input.arrivalIcao}`)
      : undefined;
  const state = presenceLine(input.aircraftType);
  if (details) request.details = details;
  if (state) request.state = state;
  return request;
}

export function samePresenceRequest(a: PresenceRequest, b: PresenceRequest): boolean {
  return a.enabled === b.enabled && a.details === b.details && a.state === b.state;
}

/** IPC input is untrusted: anything unreadable turns the presence off. */
export function parsePresenceRequest(input: unknown): PresenceRequest {
  if (!isRecord(input) || input.enabled !== true) return PRESENCE_OFF;
  const request: PresenceRequest = { enabled: true };
  const details = presenceLine(input.details);
  const state = presenceLine(input.state);
  if (details) request.details = details;
  if (state) request.state = state;
  return request;
}
