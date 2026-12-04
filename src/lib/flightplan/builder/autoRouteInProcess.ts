/**
 * The auto-router on the main process's own database handle and NAT tracks. The app routes on
 * the worker thread (`autoRouteWorker.ts`); this is its fallback, and what tests call.
 */
import {
  getAirspacesInBounds,
  getAllAirwaysFromDb,
  getNavaidsInBounds,
  getWaypointPositionsInBounds,
} from '@/lib/xplaneServices/dataService/navdata/navCache';
import { type AutoRouteInput, type RouterData, autoRouteWith } from './autoRouter';
import { type OceanicTrack, getOceanicTracks, tracksForAutoRouting } from './oceanicTracks';
import type { AutoRouteResult } from './types';

/** The router's reads through `navCache`, on the main process's connection. */
export const navCacheRouterData: RouterData = {
  airways: getAllAirwaysFromDb,
  waypointsInBounds: getWaypointPositionsInBounds,
  navaidsInBounds: getNavaidsInBounds,
  airspacesInBounds: getAirspacesInBounds,
};

/**
 * The tracks the router may use: the chosen one from any unexpired message (so a track
 * published for the next period can be planned), else per direction the set valid now or,
 * failing that, the upcoming one.
 */
export function tracksForRouting(chosen?: string): OceanicTrack[] {
  if (chosen) return getOceanicTracks().filter((t) => t.name === chosen.toUpperCase());
  return tracksForAutoRouting();
}

export function autoRoute(input: AutoRouteInput): AutoRouteResult | null {
  return autoRouteWith(input, navCacheRouterData, tracksForRouting(input.track));
}
