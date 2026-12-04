import type { StartupLocation } from '@/types/apt';

/**
 * X-Plane's ramp start index for every startup location, by position in the
 * airport's list. X-Plane numbers ramps by name, so the index is the place in
 * the list sorted by name (latitude breaks a tie between two with one name).
 */
export function rampXPlaneIndices(
  locations: readonly Pick<StartupLocation, 'name' | 'latitude'>[]
): number[] {
  const sorted = locations
    .map((loc, originalIndex) => ({ loc, originalIndex }))
    .sort((a, b) => {
      const nameCompare = a.loc.name.localeCompare(b.loc.name);
      if (nameCompare !== 0) return nameCompare;
      return a.loc.latitude - b.loc.latitude;
    });
  const indices = new Array<number>(locations.length);
  sorted.forEach((item, sortedIndex) => {
    indices[item.originalIndex] = sortedIndex;
  });
  return indices;
}
