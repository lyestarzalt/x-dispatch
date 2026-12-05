/**
 * Airway routing between two airports. Pure: the navdata reads and the NAT tracks come in
 * as arguments, so it runs in the main process (`autoRouteInProcess.ts`) or on the
 * auto-route worker thread (`autoRouteWorker.entry.ts`) alike. Keep Electron and the logger
 * out of its imports: the worker cannot load them.
 *
 * The airway table stores fix names, not positions, so the graph is built per
 * request from the fixes inside a box around the great circle. A* over
 * great-circle distance finds the cheapest path, where cost is miles plus the
 * rules that make a route look filed rather than merely short:
 *
 * - segments whose published level band excludes the cruise level are left out
 * - the network is joined at published SID exits and STAR entries when known
 * - fixes in either terminal area are avoided unless they are the join fix
 * - one-way airways are honoured and airway changes cost a few miles
 * - segments through active prohibited or restricted airspace cost double
 *
 * Free route airspace leaves gaps in the airway table, so when airways alone
 * give nothing or only a long detour, a second pass allows direct legs between
 * airway fixes, the way FRA routes are filed.
 */
import { pointInRing } from '@/lib/utils/geomath/polygon';
import { EARTH_RADIUS_NM, toDegrees } from '@/lib/utils/geomath/sphere';
import type { WaypointPosition } from '@/lib/xplaneServices/dataService/navdata/routerQueries';
import type { Airspace, AirwaySegment, Navaid } from '@/types/navigation';
import type { Degrees, Feet, NauticalMiles } from '@/types/units';
import { bandAllows } from './airwayRules';
import { type LatLon, bearingDeg, greatCircleNm, greatCirclePoints } from './geometry';
import type { OceanicTrack } from './oceanicTracks';
import type {
  AirwayPreference,
  AutoRouteResult,
  ProcedureChoice,
  RestrictedAirspacePolicy,
  RouteJoin,
} from './types';

export { bandAllows };

/** Box padding around the endpoints; wide enough to let the route bend round gaps. */
const MIN_PADDING_NM = 150;
/** Points sampled along the great circle to find how far poleward a leg really goes. */
const GREAT_CIRCLE_SAMPLES = 24;
/** A box reaching this close to a pole takes every longitude; a lon span means little there. */
const POLAR_LAT = 80;
const PADDING_FRACTION = 0.25;
/**
 * Without published joins, direct legs onto and off the network are allowed this far
 * and cost double, so the router still prefers to pick up an airway early.
 */
const JOIN_RADIUS_NM = 80;
const JOIN_PENALTY = 2;
/** Fallback when nothing is inside the join radius: still connect the nearest few fixes. */
const JOIN_FALLBACK_COUNT = 5;
/** Airways of the wrong altitude family cost a little more so a jet stays on the upper network. */
const WRONG_FAMILY_PENALTY = 1.15;
/** When the pilot asked for a family, the other one costs a lot more. */
const CHOSEN_FAMILY_PENALTY = 1.5;
/** A track whose published levels leave out the cruise level costs this much more. */
const OUT_OF_BAND_PENALTY = 1.6;
const HIGH_FAMILY_MIN_FT = 18000;
/** Switching airway costs a few miles so the route reads as a handful of long airways. */
const AIRWAY_CHANGE_PENALTY_NM = 15;
/**
 * Fixes this close to either airport belong to arrivals and departures, not the enroute
 * part. On a short hop the area shrinks so the middle of the leg stays usable.
 */
const TERMINAL_AREA_NM = 30;
const TERMINAL_AREA_MAX_SHARE = 0.25;
const TERMINAL_PENALTY = 1.25;
/** A strict result longer than this share of the direct distance triggers the relaxed pass. */
const MAX_DETOUR_FACTOR = 1.3;
const MAX_DETOUR_SLACK_NM = 40;
/** Relaxed pass: direct legs between airway fixes only, a handful of neighbours each. */
const DIRECT_LEG_NM = 100;
/**
 * Latitude difference beyond which two fixes are always more than DIRECT_LEG_NM apart: a great
 * circle is never shorter than its change of latitude, R·|Δφ|. The margin keeps pairs at the
 * edge, where rounding could matter, for the exact distance test.
 */
const DIRECT_LEG_MAX_DLAT_DEG = toDegrees(DIRECT_LEG_NM / EARTH_RADIUS_NM) * (1 + 1e-9);
const DIRECT_NEIGHBOURS = 6;
const DIRECT_PENALTY = 1.35;
/**
 * Oceanic pass: fixes with no onward network (coastal exits, half-degree reporting points)
 * get long direct legs, so a crossing is filed as MALOT 5320N 5330N ... TUDEP while the
 * continental parts still prefer airways.
 */
const OCEANIC_LEG_NM = 700;
const OCEANIC_NEIGHBOURS = 8;
const OCEANIC_PENALTY = 1.5;
/** An organised track at a usable level is cheaper than the same miles flown at random. */
const TRACK_PREFERENCE = 0.9;
/** North American Routes published with a track are the expected way on and off it. */
const NAR_PREFERENCE = 0.8;
/** Fixes inside a run of direct legs are dropped while the track stays within this corridor. */
const STRAIGHT_CORRIDOR_NM = 8;
/** ARINC 424 lat/lon reporting points, "5250N" is 52N 050W and "50E60" 50N 160E. */
const REPORTING_POINT_RE = /^\d{4}[NSEW]$|^\d{2}[NSEW]\d{2}$/;
/**
 * Prohibited areas are routed round where the network allows. Restricted areas are
 * crossed by published airways all the time, so they only nudge.
 */
const AIRSPACE_PENALTY: Partial<Record<Airspace['class'], number>> = { P: 2, R: 1.15 };
/** Settings → Flight planner "route around": a restricted area costs as much as a prohibited one did. */
const AIRSPACE_AVOID_PENALTY: Partial<Record<Airspace['class'], number>> = { P: 4, R: 2.5 };

/** Only en-route navaids sit on airways; ILS, glideslope and markers are noise here. */
const AIRWAY_NAVAID_TYPES = ['VOR', 'NDB', 'DME', 'VOR-DME', 'VORTAC', 'TACAN'];
/** A continental leg can box in well over the default 5000 fixes. */
const FIX_QUERY_LIMIT = 200000;
const AIRSPACE_QUERY_LIMIT = 5000;

const START = '@start';
const END = '@end';
const JOIN_PREFIX = '@join/';

interface Edge {
  to: string;
  weight: number;
  airway: string | null;
}

interface RouteStep {
  fixId: string;
  airway: string | null;
}

export interface AutoRouteInput {
  /** The airports, for the terminal-area rule. */
  departure: LatLon;
  arrival: LatLon;
  /** Where the enroute part starts and ends: a fixed SID exit or STAR entry, else the airports. */
  from: LatLon;
  to: LatLon;
  /** Candidate joins when no procedure is fixed yet; the router picks the pair that routes best. */
  exits?: RouteJoin[];
  entries?: RouteJoin[];
  cruiseAltitudeFt: Feet | null;
  /** The airway family to lean to; by default the one for the cruise level. */
  airways?: AirwayPreference;
  /**
   * Direct legs between fixes when the airways alone make a long detour; on by default. Off
   * keeps the airway route however long; the oceanic pass still runs where no airway reaches.
   */
  directLegs?: boolean;
  /** Cross restricted areas on airways (default) or route round them. */
  restrictedAirspace?: RestrictedAirspacePolicy;
  /** A NAT track the route must use, by designator ("NATA"); the other tracks are left out. */
  track?: string;
  /** Receives one line per pass, for the main log. */
  trace?: (message: string) => void;
}

/** An airway segment with its graph keys and airway names worked out once. */
interface KeyedSegment {
  segment: AirwaySegment;
  from: string;
  to: string;
  /** A segment shared by several airways is stored as "A31-A411". */
  names: string[];
}

/** The navdata reads the router makes; `routerQueries.ts` implements them on a database handle. */
export interface RouterData {
  airways(): AirwaySegment[];
  waypointsInBounds(
    minLat: number,
    maxLat: number,
    minLon: number,
    maxLon: number,
    limit: number
  ): WaypointPosition[];
  navaidsInBounds(
    minLat: number,
    maxLat: number,
    minLon: number,
    maxLon: number,
    types: string[],
    limit: number
  ): Pick<Navaid, 'id' | 'country' | 'latitude' | 'longitude'>[];
  airspacesInBounds(
    minLat: number,
    maxLat: number,
    minLon: number,
    maxLon: number,
    limit: number
  ): Airspace[];
}

let cachedSegments: { data: RouterData; segments: KeyedSegment[] } | null = null;

export function resetAutoRouterCacheForTests(): void {
  cachedSegments = null;
}

/**
 * Airway segments rarely change within a session; loading them is the expensive part, and
 * building their keys is the next one, so both are kept for the data source they came from.
 */
function loadSegments(data: RouterData): KeyedSegment[] {
  if (cachedSegments?.data !== data) {
    cachedSegments = {
      data,
      segments: data.airways().map((segment) => ({
        segment,
        from: fixKey(segment.fromFix, segment.fromRegion),
        to: fixKey(segment.toFix, segment.toRegion),
        names: segment.name.split('-'),
      })),
    };
  }
  return cachedSegments.segments;
}

export function invalidateAutoRouterCache(): void {
  cachedSegments = null;
}

/**
 * The `k` nearest of a stream of candidates, ordered by distance and then by `order`, which is
 * what a stable sort by distance of the whole stream gives when `order` is the arrival order.
 * Keeping only `k` while scanning spares building and sorting every candidate in range.
 * `count` is every candidate offered.
 */
export class NearestK {
  keys: string[] = [];
  nms: number[] = [];
  private orders: number[] = [];
  count = 0;

  constructor(private readonly k: number) {}

  reset(): void {
    this.keys = [];
    this.nms = [];
    this.orders = [];
    this.count = 0;
  }

  offer(key: string, nm: number, order: number): void {
    this.count++;
    let i = this.keys.length;
    // Walk back past every kept candidate that sorts after this one.
    while (
      i > 0 &&
      (this.nms[i - 1]! > nm || (this.nms[i - 1] === nm && this.orders[i - 1]! > order))
    ) {
      i--;
    }
    if (i >= this.k) return;
    this.keys.splice(i, 0, key);
    this.nms.splice(i, 0, nm);
    this.orders.splice(i, 0, order);
    if (this.keys.length > this.k) {
      this.keys.pop();
      this.nms.pop();
      this.orders.pop();
    }
  }
}

class MinHeap {
  private items: { key: string; cost: number }[] = [];

  push(key: string, cost: number): void {
    this.items.push({ key, cost });
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent]!.cost <= this.items[i]!.cost) break;
      [this.items[parent], this.items[i]] = [this.items[i]!, this.items[parent]!];
      i = parent;
    }
  }

  pop(): { key: string; cost: number } | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0 && last) {
      this.items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < this.items.length && this.items[l]!.cost < this.items[smallest]!.cost) smallest = l;
        if (r < this.items.length && this.items[r]!.cost < this.items[smallest]!.cost) smallest = r;
        if (smallest === i) break;
        [this.items[smallest], this.items[i]] = [this.items[i]!, this.items[smallest]!];
        i = smallest;
      }
    }
    return top;
  }

  get size(): number {
    return this.items.length;
  }
}

/**
 * Collapses a fix-by-fix path into filing form. Consecutive legs on the same
 * airway keep only their first and last fix; direct legs are written with DCT.
 */
export function compressPath(steps: RouteStep[]): string {
  const out: string[] = [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    const arriving = i === 0 ? null : steps[i - 1]!.airway;
    const isLast = i === steps.length - 1;
    // A fix is filed where the airway changes, including onto or off a direct leg.
    const boundary = i === 0 || isLast || arriving === null || arriving !== step.airway;
    if (!boundary) continue;
    out.push(step.fixId);
    if (!isLast) out.push(step.airway ?? 'DCT');
  }
  return out.join(' ');
}

function fixKey(id: string, region: string): string {
  return `${id}/${region}`;
}

// ----------------------------------------------------------------------------
// Airspace
// ----------------------------------------------------------------------------

/** "FL195", "5000ft", "GND", "UNL" and friends to feet; null when unreadable. */
export function limitToFeet(text: string): Feet | null {
  const s = text.trim().toUpperCase();
  if (s === 'GND' || s === 'SFC' || s === 'MSL' || s === '0') return 0 as Feet;
  if (s === 'UNL' || s === 'UNLTD' || s === 'UNLIMITED') return Infinity as Feet;
  const fl = /^FL\s*(\d+)/.exec(s);
  if (fl) return (Number(fl[1]) * 100) as Feet;
  const ft = /^(\d+)\s*(FT|F|')?/.exec(s);
  if (ft) return Number(ft[1]) as Feet;
  return null;
}

interface AvoidArea {
  ring: [number, number][];
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
  penalty: number;
}

function avoidAreasAtLevel(
  spaces: Airspace[],
  cruiseFt: Feet,
  penalties: Partial<Record<Airspace['class'], number>>
): AvoidArea[] {
  const out: AvoidArea[] = [];
  for (const a of spaces) {
    const penalty = penalties[a.class];
    if (!penalty || a.coordinates.length < 3) continue;
    const floor = limitToFeet(a.lowerLimit) ?? 0;
    const ceiling = limitToFeet(a.upperLimit) ?? Infinity;
    if (cruiseFt < floor || cruiseFt > ceiling) continue;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const [lon, lat] of a.coordinates) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
    }
    out.push({ ring: a.coordinates, minLat, maxLat, minLon, maxLon, penalty });
  }
  return out;
}

function segmentsCross(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** True when the leg starts, ends or passes inside the area. */
export function legCrossesArea(a: LatLon, b: LatLon, area: AvoidArea): boolean {
  const minLat = Math.min(a.latitude, b.latitude);
  const maxLat = Math.max(a.latitude, b.latitude);
  const minLon = Math.min(a.longitude, b.longitude);
  const maxLon = Math.max(a.longitude, b.longitude);
  if (maxLat < area.minLat || minLat > area.maxLat) return false;
  if (maxLon < area.minLon || minLon > area.maxLon) return false;
  if (pointInRing(a.longitude, a.latitude, area.ring)) return true;
  if (pointInRing(b.longitude, b.latitude, area.ring)) return true;
  const ring = area.ring;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [cx, cy] = ring[i]!;
    const [dx, dy] = ring[j]!;
    if (segmentsCross(a.longitude, a.latitude, b.longitude, b.latitude, cx, cy, dx, dy)) {
      return true;
    }
  }
  return false;
}

// ----------------------------------------------------------------------------
// Graph
// ----------------------------------------------------------------------------

interface Graph {
  positions: Map<string, LatLon>;
  edges: Map<string, Edge[]>;
  /**
   * Fix keys that sit on some airway, open at the cruise level or not. Direct legs join
   * these: in free route airspace the published fixes stay, even where the airways through
   * them are closed at the level flown or were withdrawn altogether.
   */
  enroute: Set<string>;
  /**
   * Areas a direct leg is charged for crossing. Empty unless the pilot routes round restricted
   * areas: by default a direct leg is weighed by its length alone, as it always was.
   */
  avoid: AvoidArea[];
  /** Fix keys inside either terminal area. */
  terminal: Set<string>;
  /** The track the route must fly whole, once its entry and exit are in the graph. */
  chosenTrack?: { name: string; entry: string; exit: string; nm: number };
}

function addEdge(graph: Graph, from: string, to: string, weight: number, airway: string | null) {
  if (!graph.edges.has(from)) graph.edges.set(from, []);
  graph.edges.get(from)!.push({ to, weight, airway });
}

interface BuildOptions {
  /** Direct legs between airway fixes, for free route airspace. */
  direct: boolean;
  /** Long direct legs across gaps with no network at all, for oceanic crossings. */
  oceanic?: boolean;
}

/**
 * Longitude spans to query, padded. A leg whose endpoints are more than 180° apart is
 * shorter across the antimeridian, so it is covered by two spans that meet at ±180.
 */
export function longitudeRanges(lons: number[], padDeg: Degrees): [number, number][] {
  const min = Math.min(...lons);
  const max = Math.max(...lons);
  if (max - min <= 180) return [[min - padDeg, max + padDeg]];
  const west = Math.max(...lons.filter((l) => l < 0));
  const east = Math.min(...lons.filter((l) => l >= 0));
  return [
    [east - padDeg, 180],
    [-180, west + padDeg],
  ];
}

/**
 * Everything the passes share: the fixes in the box, the airway and track edges and the
 * terminal areas. Built once per auto-route; each pass works on its own copy.
 */
function buildBaseGraph(
  input: AutoRouteInput,
  data: RouterData,
  tracks: OceanicTrack[]
): Graph | null {
  const { departure, arrival, from, to } = input;
  const totalNm = greatCircleNm(from, to);
  const padNm = Math.max(MIN_PADDING_NM, totalNm * PADDING_FRACTION);
  const padLat = padNm / 60;
  // The box follows the great circle, not just the endpoints: a long leg bends far poleward
  // of both, and a flight over the Arctic needs every longitude up there.
  const samples = [departure, arrival, ...greatCirclePoints(from, to, GREAT_CIRCLE_SAMPLES)];
  const lats = samples.map((p) => p.latitude);
  const minLat = Math.max(-90, Math.min(...lats) - padLat);
  const maxLat = Math.min(90, Math.max(...lats) + padLat);
  const farLat = Math.max(Math.abs(minLat), Math.abs(maxLat));
  const padLon = padNm / (60 * Math.max(0.2, Math.cos((farLat * Math.PI) / 180)));
  const lonRanges: [number, number][] =
    farLat >= POLAR_LAT
      ? [[-180, 180]]
      : longitudeRanges(
          samples.map((p) => p.longitude),
          padLon
        );

  // Airways name fixes by ICAO region. The fix tables keep that code in `areaCode`
  // (waypoints) and `country` (navaids); their `region` column is the ENRT marker.
  const positions = new Map<string, LatLon>();
  const airspaceRows: Airspace[] = [];
  for (const [minLon, maxLon] of lonRanges) {
    for (const wp of data.waypointsInBounds(minLat, maxLat, minLon, maxLon, FIX_QUERY_LIMIT)) {
      positions.set(fixKey(wp.id, wp.areaCode), {
        latitude: wp.latitude,
        longitude: wp.longitude,
      });
    }
    for (const nav of data.navaidsInBounds(
      minLat,
      maxLat,
      minLon,
      maxLon,
      AIRWAY_NAVAID_TYPES,
      FIX_QUERY_LIMIT
    )) {
      const key = fixKey(nav.id, nav.country);
      if (!positions.has(key)) {
        positions.set(key, { latitude: nav.latitude, longitude: nav.longitude });
      }
    }
    airspaceRows.push(
      ...data.airspacesInBounds(minLat, maxLat, minLon, maxLon, AIRSPACE_QUERY_LIMIT)
    );
  }
  if (positions.size === 0) return null;

  const terminalNm = Math.min(TERMINAL_AREA_NM, totalNm * TERMINAL_AREA_MAX_SHARE);
  const terminal = new Set<string>();
  for (const [key, p] of positions) {
    if (greatCircleNm(p, departure) <= terminalNm || greatCircleNm(p, arrival) <= terminalNm) {
      terminal.add(key);
    }
  }

  const cruiseFt = input.cruiseAltitudeFt ?? HIGH_FAMILY_MIN_FT;
  const cruiseFl = Math.round(cruiseFt / 100);
  const preference = input.airways ?? 'cruise';
  const preferHigh =
    preference === 'cruise' ? cruiseFt >= HIGH_FAMILY_MIN_FT : preference === 'high';
  const familyPenalty = preference === 'cruise' ? WRONG_FAMILY_PENALTY : CHOSEN_FAMILY_PENALTY;
  const avoid = avoidAreasAtLevel(
    airspaceRows,
    cruiseFt,
    input.restrictedAirspace === 'avoid' ? AIRSPACE_AVOID_PENALTY : AIRSPACE_PENALTY
  );

  const preferredNars = new Set(tracks.flatMap((t) => t.nars));
  const graph: Graph = {
    positions,
    edges: new Map(),
    enroute: new Set(),
    terminal,
    avoid: input.restrictedAirspace === 'avoid' ? avoid : [],
  };
  for (const { segment: s, from: a, to: b, names } of loadSegments(data)) {
    const pa = positions.get(a);
    const pb = positions.get(b);
    if (!pa || !pb) continue;
    graph.enroute.add(a);
    graph.enroute.add(b);
    // An airway not published at the cruise level is not an option: a plan that mixes a low
    // airway into a high-level route has no level that fits it, and the pilot cannot fix that.
    if (!bandAllows(s, cruiseFl)) continue;
    let weight = greatCircleNm(pa, pb) * (s.isHigh === preferHigh ? 1 : familyPenalty);
    for (const area of avoid) {
      if (legCrossesArea(pa, pb, area)) {
        weight *= area.penalty;
        break;
      }
    }
    // A segment shared by several airways is stored as "A31-A411": one edge per airway,
    // so the path can stay on whichever name it arrived on.
    for (const name of names) {
      const w = preferredNars.has(name) ? weight * NAR_PREFERENCE : weight;
      // direction: 0 both ways, 1 forward only, 2 backward only
      if (s.direction !== 2) addEdge(graph, a, b, w, name);
      if (s.direction !== 1) addEdge(graph, b, a, w, name);
    }
  }

  addTrackEdges(graph, tracks, cruiseFl, input.track !== undefined);
  return graph;
}

function cloneGraph(graph: Graph): Graph {
  return {
    positions: new Map(graph.positions),
    edges: new Map([...graph.edges].map(([key, list]) => [key, list.slice()])),
    enroute: graph.enroute,
    terminal: new Set(graph.terminal),
    chosenTrack: graph.chosenTrack,
    avoid: graph.avoid,
  };
}

/** A fix's nearest direct-leg neighbours, nearest first, and how many were in reach. */
interface DirectNeighbours {
  keys: string[];
  nms: number[];
  count: number;
}

/**
 * The base graph plus the pass's direct legs, on a copy the search may wire into. `reuse`
 * carries each fix's direct-leg neighbours from one pass to the next of the same auto-route.
 */
function graphForPass(
  base: Graph,
  opts: BuildOptions,
  reuse: Map<string, DirectNeighbours>
): Graph {
  const graph = cloneGraph(base);
  if (opts.direct) addDirectLegs(graph, opts.oceanic === true, reuse);
  return graph;
}

/**
 * Each track as one one-way edge from its entry to its exit, named by designator, so the
 * search flies it whole or not at all (the message asks for the designator only when the
 * entire track is flown). Named entry and exit fixes come from the database; lat/lon points
 * carry their own position. A track whose published levels leave out the cruise level is
 * penalised unless it is the one chosen, and its European feeder fixes get a cheap direct
 * leg onto the entry (westbound) or off the exit (eastbound).
 */
function addTrackEdges(
  graph: Graph,
  tracks: OceanicTrack[],
  cruiseFl: number,
  chosen: boolean
): void {
  if (tracks.length === 0) return;
  const keyById = new Map<string, string>();
  for (const key of graph.positions.keys()) {
    const id = key.split('/')[0]!;
    if (!keyById.has(id)) keyById.set(id, key);
  }
  const place = (p: { id: string; latitude: number; longitude: number }): string | null => {
    const known = keyById.get(p.id);
    if (known) return known;
    if (Number.isNaN(p.latitude)) return null;
    const key = fixKey(p.id, 'NAT');
    graph.positions.set(key, { latitude: p.latitude, longitude: p.longitude });
    return key;
  };
  for (const track of tracks) {
    if (track.points.length < 2) continue;
    const entry = place(track.points[0]!);
    const exit = place(track.points[track.points.length - 1]!);
    if (!entry || !exit) continue;
    // Length along the published points; a named mid point the box lacks is skipped.
    let nm = 0;
    let prev: LatLon = graph.positions.get(entry)!;
    for (let i = 1; i < track.points.length; i++) {
      const p = track.points[i]!;
      const at =
        i === track.points.length - 1
          ? graph.positions.get(exit)!
          : keyById.has(p.id)
            ? graph.positions.get(keyById.get(p.id)!)!
            : Number.isNaN(p.latitude)
              ? null
              : { latitude: p.latitude, longitude: p.longitude };
      if (!at) continue;
      nm += greatCircleNm(prev, at);
      prev = at;
    }
    const levelOk = chosen || track.levels.length === 0 || track.levels.includes(cruiseFl);
    // The exit has no leg of its own; it still has to count as a node the endpoints can join.
    if (!graph.edges.has(exit)) graph.edges.set(exit, []);
    addEdge(
      graph,
      entry,
      exit,
      nm * (levelOk ? TRACK_PREFERENCE : OUT_OF_BAND_PENALTY),
      track.name
    );
    if (chosen) graph.chosenTrack = { name: track.name, entry, exit, nm };
    for (const fix of track.feederFixes) {
      const key = keyById.get(fix);
      if (!key) continue;
      const feeder = graph.positions.get(key)!;
      if (track.eastbound) {
        addEdge(
          graph,
          exit,
          key,
          greatCircleNm(graph.positions.get(exit)!, feeder) * TRACK_PREFERENCE,
          null
        );
      } else {
        addEdge(
          graph,
          key,
          entry,
          greatCircleNm(feeder, graph.positions.get(entry)!) * TRACK_PREFERENCE,
          null
        );
      }
    }
  }
}

/**
 * A lookup of the `keys` lying between `minNm` (exclusive) and `maxNm` of one of them, through a
 * 1° grid instead of a pass over every key. It returns exactly the keys such a pass would, in
 * the same order: the cells searched cover every point within `maxNm`, including near a pole
 * (all longitudes) and across the antimeridian, and the distance test is the same.
 */
export function nodesWithinNm(
  keys: readonly string[],
  positions: ReadonlyMap<string, LatLon>
): (from: string, minNm: number, maxNm: number) => string[] {
  const scan = gridScan(keys, positions);
  return (from, minNm, maxNm) => {
    const found: number[] = [];
    scan(from, minNm, maxNm, (index) => found.push(index));
    return found.sort((a, b) => a - b).map((index) => keys[index]!);
  };
}

/**
 * The `k` nearest of what `nodesWithinNm` returns, nearest first, equal distances in key order:
 * the same as sorting its result by distance and keeping `k`, without building that list.
 */
export function nearestWithinNm(
  keys: readonly string[],
  positions: ReadonlyMap<string, LatLon>,
  k: number
): (from: string, minNm: number, maxNm: number) => { key: string; nm: number }[] {
  const scan = gridScan(keys, positions);
  const nearest = new NearestK(k);
  return (from, minNm, maxNm) => {
    nearest.reset();
    scan(from, minNm, maxNm, (index, nm) => nearest.offer(keys[index]!, nm, index));
    return nearest.keys.map((key, i) => ({ key, nm: nearest.nms[i]! }));
  };
}

/** Calls `visit` with the index and distance of every key between `minNm` and `maxNm` of one. */
function gridScan(
  keys: readonly string[],
  positions: ReadonlyMap<string, LatLon>
): (
  from: string,
  minNm: number,
  maxNm: number,
  visit: (index: number, nm: number) => void
) => void {
  const lonCell = (lon: number) => ((((Math.floor(lon) + 180) % 360) + 360) % 360) - 180;
  const cellKey = (lat: number, lon: number) => (lat + 100) * 1000 + lon + 500;
  const cells = new Map<number, number[]>();
  keys.forEach((key, index) => {
    const p = positions.get(key)!;
    const c = cellKey(Math.floor(p.latitude), lonCell(p.longitude));
    if (!cells.has(c)) cells.set(c, []);
    cells.get(c)!.push(index);
  });
  return (from, minNm, maxNm, visit) => {
    const p = positions.get(from)!;
    const radiusRad = maxNm / EARTH_RADIUS_NM;
    const radiusDeg = (radiusRad * 180) / Math.PI;
    const latRad = (p.latitude * Math.PI) / 180;
    // Within an angular radius r of a point at latitude φ, longitude differs by at most
    // asin(sin r / cos φ); when the circle reaches a pole every longitude is in range.
    const reachesPole = Math.cos(latRad) <= Math.sin(radiusRad);
    const lonHalf = reachesPole
      ? 180
      : (Math.asin(Math.sin(radiusRad) / Math.cos(latRad)) * 180) / Math.PI;
    const lonFrom = Math.floor(p.longitude - lonHalf) - 1;
    const lonTo = Math.floor(p.longitude + lonHalf) + 1;
    const lonCells =
      lonTo - lonFrom >= 359
        ? Array.from({ length: 360 }, (_, i) => i - 180)
        : [...new Set(Array.from({ length: lonTo - lonFrom + 1 }, (_, i) => lonCell(lonFrom + i)))];
    const latFrom = Math.floor(p.latitude - radiusDeg) - 1;
    const latTo = Math.floor(p.latitude + radiusDeg) + 1;
    for (let lat = latFrom; lat <= latTo; lat++) {
      for (const lon of lonCells) {
        for (const index of cells.get(cellKey(lat, lon)) ?? []) {
          const key = keys[index]!;
          if (key === from) continue;
          const nm = greatCircleNm(p, positions.get(key)!);
          if (nm > minNm && nm <= maxNm) visit(index, nm);
        }
      }
    }
  };
}

/**
 * Relaxed pass only: direct legs between fixes that sit on an airway, found
 * through a degree grid. Terminal and approach fixes are not airway nodes, so
 * they never become shortcuts. Every en-route fix counts, not only those with an
 * airway open at the cruise level: that is what free route airspace is, and it
 * keeps a track exit from being hemmed in by the entries of the other direction.
 * The oceanic pass also admits lat/lon reporting points, and fixes left with few
 * neighbours get long legs to the nearest others.
 */
/** A direct leg's weight, charged like an airway segment for the areas the graph avoids. */
function directWeight(graph: Graph, from: LatLon, toKey: string, weight: number): number {
  if (graph.avoid.length === 0) return weight;
  const to = graph.positions.get(toKey);
  if (!to) return weight;
  for (const area of graph.avoid) {
    if (legCrossesArea(from, to, area)) return weight * area.penalty;
  }
  return weight;
}

function addDirectLegs(graph: Graph, oceanic: boolean, reuse: Map<string, DirectNeighbours>): void {
  const nodes = [...new Set([...graph.enroute, ...graph.edges.keys()])].filter(
    (key) => !key.startsWith('@')
  );
  const airwayNodes = nodes.length;
  if (oceanic) {
    for (const key of graph.positions.keys()) {
      if (!graph.edges.has(key) && REPORTING_POINT_RE.test(key.split('/')[0]!)) nodes.push(key);
    }
  }
  // Whole-degree cells under a numeric key: the lookups below run 25 times per fix.
  const cellKey = (lat: number, lon: number) => (lat + 100) * 1000 + lon + 500;
  // Each cell keeps its fixes' positions too, sparing a lookup by name per pair.
  const cells = new Map<number, { key: string; at: LatLon }[]>();
  for (const key of nodes) {
    const at = graph.positions.get(key)!;
    const c = cellKey(Math.floor(at.latitude), Math.floor(at.longitude));
    if (!cells.has(c)) cells.set(c, []);
    cells.get(c)!.push({ key, at });
  }
  // The cells holding a reporting point added for this pass. A fix with none of them in its
  // window sees exactly the candidates it saw in the pass before, so its neighbours carry over.
  const addedCells = new Set<number>();
  for (let i = airwayNodes; i < nodes.length; i++) {
    const at = graph.positions.get(nodes[i]!)!;
    addedCells.add(cellKey(Math.floor(at.latitude), Math.floor(at.longitude)));
  }
  const nearAdded = (lat: number, lon: number): boolean => {
    if (addedCells.size === 0) return false;
    for (let dl = -2; dl <= 2; dl++) {
      for (let dn = -2; dn <= 2; dn++) {
        if (addedCells.has(cellKey(lat + dl, lon + dn))) return true;
      }
    }
    return false;
  };

  const nearest = new NearestK(DIRECT_NEIGHBOURS);
  const sparse: string[] = [];
  for (let n = 0; n < nodes.length; n++) {
    const key = nodes[n]!;
    const p = graph.positions.get(key)!;
    const lat = Math.floor(p.latitude);
    const lon = Math.floor(p.longitude);
    const unchanged = n < airwayNodes && !nearAdded(lat, lon);
    let near = unchanged ? reuse.get(key) : undefined;
    if (!near) {
      // The six nearest within reach, ties in the order the cells are walked.
      nearest.reset();
      let order = 0;
      for (let dl = -2; dl <= 2; dl++) {
        for (let dn = -2; dn <= 2; dn++) {
          for (const other of cells.get(cellKey(lat + dl, lon + dn)) ?? []) {
            if (other.key === key) continue;
            // Most pairs in the 5x5 cells are out of reach on latitude alone; skip the trig.
            if (Math.abs(other.at.latitude - p.latitude) > DIRECT_LEG_MAX_DLAT_DEG) continue;
            const nm = greatCircleNm(p, other.at);
            if (nm <= DIRECT_LEG_NM) nearest.offer(other.key, nm, order++);
          }
        }
      }
      near = { keys: nearest.keys, nms: nearest.nms, count: nearest.count };
      if (unchanged) reuse.set(key, near);
    }
    for (let i = 0; i < near.keys.length; i++) {
      const other = near.keys[i]!;
      addEdge(
        graph,
        key,
        other,
        directWeight(graph, p, other, near.nms[i]! * DIRECT_PENALTY),
        null
      );
    }
    if (near.count < DIRECT_NEIGHBOURS) sparse.push(key);
  }
  if (!oceanic) return;

  const within = nearestWithinNm(nodes, graph.positions, OCEANIC_NEIGHBOURS);
  for (const key of sparse) {
    const p = graph.positions.get(key)!;
    for (const n of within(key, DIRECT_LEG_NM, OCEANIC_LEG_NM)) {
      const w = directWeight(graph, p, n.key, n.nm * OCEANIC_PENALTY);
      addEdge(graph, key, n.key, w, null);
      addEdge(graph, n.key, key, w, null);
    }
  }
}

// ----------------------------------------------------------------------------
// Joins
// ----------------------------------------------------------------------------

/** The graph key of a fix by name near a position, or null when it is not on any airway. */
function graphKeyNear(graph: Graph, id: string, at: LatLon): string | null {
  let best: string | null = null;
  let bestNm = 1;
  for (const key of graph.edges.keys()) {
    if (!key.startsWith(`${id}/`)) continue;
    const nm = greatCircleNm(graph.positions.get(key)!, at);
    if (nm < bestNm) {
      bestNm = nm;
      best = key;
    }
  }
  return best;
}

function connectByRadius(graph: Graph, point: LatLon, node: string, reverse: boolean): void {
  const ranked: { key: string; nm: number }[] = [];
  for (const key of graph.edges.keys()) {
    if (key.startsWith('@')) continue;
    ranked.push({ key, nm: greatCircleNm(point, graph.positions.get(key)!) });
  }
  // Only the few within reach are sorted; the sort is stable, so the order is the one a sort of
  // every node gives.
  let candidates = ranked.filter((c) => c.nm <= JOIN_RADIUS_NM).sort((x, y) => x.nm - y.nm);
  if (candidates.length === 0) {
    candidates = ranked.sort((x, y) => x.nm - y.nm).slice(0, JOIN_FALLBACK_COUNT);
  }
  for (const c of candidates) {
    if (reverse) addEdge(graph, c.key, node, c.nm * JOIN_PENALTY, null);
    else addEdge(graph, node, c.key, c.nm * JOIN_PENALTY, null);
  }
}

/**
 * Wires START and END into the network. With candidate procedure joins each one
 * becomes a node reached from START (or reaching END) at the cost of the
 * procedure's own length, and enters the network for free at its fix.
 */
function connectEndpoints(graph: Graph, input: AutoRouteInput): Map<string, RouteJoin> {
  const joinNodes = new Map<string, RouteJoin>();
  graph.positions.set(START, input.from);
  graph.positions.set(END, input.to);
  graph.terminal.delete(START);
  graph.terminal.delete(END);

  const wire = (joins: RouteJoin[] | undefined, point: LatLon, node: string, reverse: boolean) => {
    if (!joins || joins.length === 0) {
      connectByRadius(graph, point, node, reverse);
      return;
    }
    for (const join of joins) {
      const at = { latitude: join.latitude, longitude: join.longitude };
      const jn = `${JOIN_PREFIX}${reverse ? 'in' : 'out'}/${join.id}/${join.procedure}/${join.transition ?? ''}`;
      graph.positions.set(jn, at);
      joinNodes.set(jn, join);
      const legNm = greatCircleNm(point, at);
      if (reverse) addEdge(graph, jn, node, legNm, null);
      else addEdge(graph, node, jn, legNm, null);
      const key = graphKeyNear(graph, join.id, at);
      if (key) {
        graph.terminal.delete(key);
        if (reverse) addEdge(graph, key, jn, 0, null);
        else addEdge(graph, jn, key, 0, null);
      } else {
        connectByRadius(graph, at, jn, reverse);
      }
    }
  };
  wire(input.exits, input.from, START, false);
  wire(input.entries, input.to, END, true);
  return joinNodes;
}

// ----------------------------------------------------------------------------
// Search
// ----------------------------------------------------------------------------

interface SearchResult {
  chain: { key: string; arrivedBy: string | null }[];
  distanceNm: NauticalMiles;
}

/**
 * A* from `startKey` to `goalKey` (START to END unless a track splits the search). The
 * chain holds every node strictly between them, plus the goal itself when it is a real fix.
 */
function search(
  graph: Graph,
  from: LatLon,
  to: LatLon,
  startKey = START,
  goalKey = END
): SearchResult | null {
  const best = new Map<string, number>([[startKey, 0]]);
  const cameFrom = new Map<string, { from: string; airway: string | null }>();
  const heap = new MinHeap();
  heap.push(startKey, greatCircleNm(from, to));
  const closed = new Set<string>();

  while (heap.size > 0) {
    const current = heap.pop()!;
    if (closed.has(current.key)) continue;
    if (current.key === goalKey) break;
    closed.add(current.key);
    const g = best.get(current.key)!;
    const arrivedBy = cameFrom.get(current.key)?.airway ?? null;
    for (const edge of graph.edges.get(current.key) ?? []) {
      if (closed.has(edge.to)) continue;
      // Leaving or joining an airway counts as a change too, so a route does not hop on
      // and off the network fix by fix.
      const changes = current.key !== startKey && edge.airway !== arrivedBy;
      const terminal = graph.terminal.has(edge.to) ? TERMINAL_PENALTY : 1;
      const tentative = g + edge.weight * terminal + (changes ? AIRWAY_CHANGE_PENALTY_NM : 0);
      if (tentative >= (best.get(edge.to) ?? Infinity)) continue;
      best.set(edge.to, tentative);
      cameFrom.set(edge.to, { from: current.key, airway: edge.airway });
      heap.push(edge.to, tentative + greatCircleNm(graph.positions.get(edge.to)!, to));
    }
  }
  if (!cameFrom.has(goalKey)) return null;

  const chain: { key: string; arrivedBy: string | null }[] = [];
  let cursor = goalKey;
  while (cursor !== startKey) {
    const link = cameFrom.get(cursor)!;
    if (cursor !== END) chain.unshift({ key: cursor, arrivedBy: link.airway });
    cursor = link.from;
  }

  let distanceNm = 0;
  let prev: LatLon = from;
  for (const node of chain) {
    const p = graph.positions.get(node.key)!;
    distanceNm += greatCircleNm(prev, p);
    prev = p;
  }
  distanceNm += greatCircleNm(prev, to);
  return { chain, distanceNm };
}

/**
 * The route through a chosen track, flown whole: the start to the track entry, then the
 * track exit to the destination, joined by the track itself.
 */
function searchViaTrack(
  graph: Graph,
  from: LatLon,
  to: LatLon,
  track: NonNullable<Graph['chosenTrack']>
): SearchResult | null {
  const entryAt = graph.positions.get(track.entry)!;
  const exitAt = graph.positions.get(track.exit)!;
  const inbound = search(graph, from, entryAt, START, track.entry);
  if (!inbound) return null;
  const outbound = search(graph, exitAt, to, track.exit, END);
  if (!outbound) return null;
  return {
    chain: [...inbound.chain, { key: track.exit, arrivedBy: track.name }, ...outbound.chain],
    distanceNm: inbound.distanceNm + track.nm + outbound.distanceNm,
  };
}

/** Perpendicular distance of p from the great circle through a and b, in nautical miles. */
export function crossTrackNm(a: LatLon, b: LatLon, p: LatLon): NauticalMiles {
  const d13 = greatCircleNm(a, p) / EARTH_RADIUS_NM;
  const t13 = (bearingDeg(a, p) * Math.PI) / 180;
  const t12 = (bearingDeg(a, b) * Math.PI) / 180;
  return (Math.abs(Math.asin(Math.sin(d13) * Math.sin(t13 - t12))) *
    EARTH_RADIUS_NM) as NauticalMiles;
}

/**
 * A run of direct legs is filed with as few fixes as keep the track within a small
 * corridor of the searched path (Douglas-Peucker): DCT is valid between any two points,
 * so the intermediate fixes only add noise. Join fixes and airway fixes are kept.
 */
function straightenDirects(
  chain: SearchResult['chain'],
  positions: Map<string, LatLon>,
  keep: Set<string>
): SearchResult['chain'] {
  const keepIndex = new Set<number>();
  chain.forEach((node, i) => {
    const onAirway = node.arrivedBy !== null || chain[i + 1]?.arrivedBy != null;
    if (i === 0 || i === chain.length - 1 || onAirway || keep.has(node.key)) keepIndex.add(i);
  });
  const simplify = (lo: number, hi: number) => {
    if (hi - lo < 2) return;
    const a = positions.get(chain[lo]!.key);
    const b = positions.get(chain[hi]!.key);
    if (!a || !b) {
      for (let i = lo + 1; i < hi; i++) keepIndex.add(i);
      return;
    }
    let worst = -1;
    let worstNm = 0;
    for (let i = lo + 1; i < hi; i++) {
      const p = positions.get(chain[i]!.key);
      const nm = p ? crossTrackNm(a, b, p) : Infinity;
      if (nm > worstNm) {
        worstNm = nm;
        worst = i;
      }
    }
    if (worstNm <= STRAIGHT_CORRIDOR_NM) return;
    keepIndex.add(worst);
    simplify(lo, worst);
    simplify(worst, hi);
  };
  const anchors = [...keepIndex].sort((x, y) => x - y);
  for (let k = 0; k + 1 < anchors.length; k++) simplify(anchors[k]!, anchors[k + 1]!);
  return chain.filter((_, i) => keepIndex.has(i));
}

function toResult(
  found: SearchResult,
  graph: Graph,
  joinNodes: Map<string, RouteJoin>
): AutoRouteResult {
  let sid: ProcedureChoice | undefined;
  let star: ProcedureChoice | undefined;
  const steps: RouteStep[] = [];
  const chain = straightenDirects(found.chain, graph.positions, new Set(joinNodes.keys()));
  for (let i = 0; i < chain.length; i++) {
    const node = chain[i]!;
    const join = joinNodes.get(node.key);
    if (join) {
      const choice = { name: join.procedure, transition: join.transition };
      if (node.key.startsWith(`${JOIN_PREFIX}out/`)) sid = choice;
      else star = choice;
      // The join node shares its position with the fix that follows or precedes it.
      const twin = node.key.startsWith(`${JOIN_PREFIX}out/`) ? chain[i + 1] : chain[i - 1];
      if (twin && twin.key.split('/')[0] === join.id) continue;
      steps.push({ fixId: join.id, airway: chain[i + 1]?.arrivedBy ?? null });
      continue;
    }
    steps.push({ fixId: node.key.split('/')[0]!, airway: chain[i + 1]?.arrivedBy ?? null });
  }
  // A join fix followed by its own graph twin leaves a zero-length "DCT" to itself; drop it.
  const deduped = steps.filter((s, i) => i === 0 || s.fixId !== steps[i - 1]!.fixId);
  return { routeText: compressPath(deduped), distanceNm: found.distanceNm, sid, star };
}

/**
 * Routes on the given navdata, with `tracks` the NAT tracks the router may use (see
 * `tracksForRouting`). `autoRoute` in `autoRouteInProcess.ts` supplies both from the main
 * process; the worker thread supplies its own connection and the tracks the main process sent.
 */
export function autoRouteWith(
  input: AutoRouteInput,
  data: RouterData,
  tracks: OceanicTrack[]
): AutoRouteResult | null {
  const directNm = greatCircleNm(input.from, input.to);
  if (directNm < 1) return null;

  const base = buildBaseGraph(input, data, tracks);
  if (!base) return null;
  const reuse = new Map<string, DirectNeighbours>();

  const run = (name: string, opts: BuildOptions) => {
    const started = Date.now();
    const graph = graphForPass(base, opts, reuse);
    let result: AutoRouteResult | null = null;
    if (graph.edges.size > 0) {
      const joins = connectEndpoints(graph, input);
      const found = graph.chosenTrack
        ? searchViaTrack(graph, input.from, input.to, graph.chosenTrack)
        : search(graph, input.from, input.to);
      result = found ? toResult(found, graph, joins) : null;
    }
    input.trace?.(
      `${name}: ${result ? `${Math.round(result.distanceNm)} nm, ${result.routeText}` : 'none'} (${Date.now() - started}ms)`
    );
    return result;
  };

  // Airways alone first; direct legs only when that leaves a gap or a long detour.
  const limitNm = directNm * MAX_DETOUR_FACTOR + MAX_DETOUR_SLACK_NM;
  const airways = run('airways', { direct: false });
  if (airways && airways.distanceNm <= limitNm) return airways;
  // With direct legs off, a long way round on airways still beats a shortcut off them.
  if (airways && input.directLegs === false) return airways;
  const withDirect =
    input.directLegs === false ? null : run('airways and direct legs', { direct: true });
  let best = shorter(airways, withDirect);
  // Nothing, or only a long way round: let long legs bridge the gaps in the network.
  if (!best || best.distanceNm > limitNm) {
    best = shorter(best, run('oceanic', { direct: true, oceanic: true }));
  }
  return best;
}

function shorter(a: AutoRouteResult | null, b: AutoRouteResult | null): AutoRouteResult | null {
  if (!a) return b;
  if (!b) return a;
  return b.distanceNm < a.distanceNm ? b : a;
}
