import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAppStore } from '@/stores/appStore';
import type { ParsedAirport } from '@/types/apt';
import type { Coordinates } from '@/types/geo';
import type { Airspace, Navaid, Waypoint } from '@/types/navigation';
import type { NauticalMiles } from '@/types/units';

// Local nav data (around airport)
export interface NavigationData {
  vors: Navaid[];
  ndbs: Navaid[];
  dmes: Navaid[];
  ils: Navaid[];
  // Glide-slope navaids are stored as separate Navaid records (type GS) and
  // carry `glidepathAngle`. Join to an ILS/LOC record by `associatedRunway`
  // when you need both pieces (e.g. the airport-info ILS detail panel).
  gs: Navaid[];
  waypoints: Waypoint[];
  airspaces: Airspace[];
}

const navDataKeys = {
  all: ['navData'] as const,
  byLocation: (lat: number, lon: number, radius: number) =>
    ['navData', { lat, lon, radius }] as const,
  airspaces: ['navData', 'airspaces', 'global'] as const,
};

async function fetchNavData(
  lat: number,
  lon: number,
  radiusNm: NauticalMiles
): Promise<NavigationData> {
  const [vors, ndbs, dmes, ils, gs, waypoints, airspaces] = await Promise.all([
    window.navAPI.getVORsInRadius(lat, lon, radiusNm),
    window.navAPI.getNDBsInRadius(lat, lon, radiusNm),
    window.navAPI.getDMEsInRadius(lat, lon, radiusNm),
    window.navAPI.getILSInRadius(lat, lon, radiusNm),
    window.navAPI.getGlideSlopesInRadius(lat, lon, radiusNm),
    window.navAPI.getWaypointsInRadius(lat, lon, radiusNm),
    window.navAPI.getAirspacesNearPoint(lat, lon, radiusNm),
  ]);

  return { vors, ndbs, dmes, ils, gs, waypoints, airspaces };
}

export function useNavDataQuery(
  lat: number | null,
  lon: number | null,
  radiusNm: NauticalMiles = 50,
  enabled?: boolean
) {
  const hasCoords = lat !== null && lon !== null;
  const isEnabled = enabled ?? hasCoords;

  return useQuery({
    // Only include coordinates in key when they're valid to avoid cache collisions
    queryKey: hasCoords ? navDataKeys.byLocation(lat, lon, radiusNm) : ['navData', 'disabled'],
    queryFn: () => fetchNavData(lat!, lon!, radiusNm),
    enabled: isEnabled && hasCoords,
    staleTime: 10 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    // The previous airport's data stays until the new one arrives. Empty
    // placeholder data made every selection wipe the nav layers mid-flight,
    // and the ILS cones did not come back until a later style change.
    placeholderData: keepPreviousData,
  });
}

/**
 * Where the nav data around the selected airport is queried from: the airport datum, else the
 * first runway end. Every reader (map layers, toolbar counts, info tab) uses this one point, so
 * the airport's 50 NM of navaids cross the IPC once.
 */
export function selectedAirportNavLocation(airport: ParsedAirport | null): Coordinates | null {
  if (!airport) return null;
  const lat = parseFloat(airport.metadata?.datum_lat ?? '');
  const lon = parseFloat(airport.metadata?.datum_lon ?? '');
  if (Number.isFinite(lat) && Number.isFinite(lon)) return { latitude: lat, longitude: lon };
  const end = airport.runways[0]?.ends[0] ?? airport.waterRunways?.[0]?.ends[0];
  return end ? { latitude: end.latitude, longitude: end.longitude } : null;
}

/** The 50 NM of nav data around the selected airport, shared by every reader. */
export function useSelectedAirportNavData() {
  const airport = useAppStore((s) => s.selectedAirportData);
  const location = useMemo(() => selectedAirportNavLocation(airport), [airport]);
  const query = useNavDataQuery(location?.latitude ?? null, location?.longitude ?? null, 50);
  return { ...query, location };
}

export function getNavDataCounts(data: NavigationData | undefined) {
  const vors = data?.vors.length ?? 0;
  const ndbs = data?.ndbs.length ?? 0;
  const dmes = data?.dmes.length ?? 0;

  return {
    // Consolidated navaid count
    navaids: vors + ndbs + dmes,
    ils: data?.ils.length ?? 0,
    airspaces: data?.airspaces.length ?? 0,
  };
}

/** Nav data counts for the toolbar, from the selected airport's shared query. */
export function useNavDataCounts() {
  const { data: navData } = useSelectedAirportNavData();
  return getNavDataCounts(navData);
}
