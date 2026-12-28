import type { LonLat } from '@/types/geo';
import type { Meters } from '@/types/units';

/** One building of an airport as the map draws it: its outline on the ground and how tall it is. */
export interface AirportBuilding {
  /** Corners in order, not repeated at the end. */
  outline: LonLat[];
  heightM: Meters;
}
