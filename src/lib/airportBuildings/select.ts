/**
 * Which of the things a default airport places are buildings. X-Plane's library has no such
 * mark, so it is told from where the piece sits in the library and how big it is: a lamp post
 * is tall and a parked car is wide, and neither is both.
 */
import type { Meters } from '@/types/units';

/** Lower than this is a kerb, a blast fence or a row of cars. */
export const MIN_BUILDING_HEIGHT_M: Meters = 2.5;
/** Smaller than this on the ground is a mast, a sign or a cabinet (square metres). */
export const MIN_BUILDING_AREA_M2 = 30;

/**
 * Facades that are walls, not buildings: fences, jet bridges, blast deflectors, quays, the
 * painted car park, covered walkways. The terminal kit's roof pieces (skylights, pipes, roof
 * slabs) sit on a terminal that is already drawn.
 */
const NOT_A_BUILDING_FACADE =
  /fenc|wall|hedge|jetway|jet_blast|\/piers\/|covered_walkway|common_elements\/parking\/|\/term_roof_/i;
/** The terminal kit's roof pieces: no building by themselves, part of one when it is built whole. */
const ROOF_PIECE = /\/term_roof_/i;

/** True for a facade the map draws as a building. `heightM` is the height the airport gave it. */
export function isBuildingFacade(name: string, heightM: Meters): boolean {
  return (
    name.toLowerCase().endsWith('.fac') &&
    heightM >= MIN_BUILDING_HEIGHT_M &&
    !NOT_A_BUILDING_FACADE.test(name)
  );
}

/**
 * True for a facade a building is built whole with: every building facade, and the roof
 * pieces that lie on one, at whatever height the airport puts them.
 */
export function isBuildingPiece(name: string, heightM: Meters): boolean {
  if (isBuildingFacade(name, heightM)) return true;
  return (
    ROOF_PIECE.test(name) &&
    name.toLowerCase().endsWith('.fac') &&
    !NOT_A_BUILDING_FACADE.test(name.replace(ROOF_PIECE, '/'))
  );
}

/** Facades that are no building but stand as tall as one on the apron: jet bridges, covered walkways. */
const APRON_STRUCTURE_FACADE = /jetway|covered_walkway|\/walkway_/i;

/** True for a facade the airport is drawn with when it is built whole: a building piece, a jet bridge, a walkway. */
export function isSceneFacade(name: string, heightM: Meters): boolean {
  if (isBuildingPiece(name, heightM)) return true;
  return name.toLowerCase().endsWith('.fac') && APRON_STRUCTURE_FACADE.test(name);
}

/** A mast is at least this tall: lower is a bollard, a sign or a runway light. */
export const MIN_MAST_HEIGHT_M: Meters = 4;

/** Things no library folder name marks as fixed to the ground and worth seeing from afar. */
const NOT_STANDING =
  /aircraft|airplane|vehicle|markings|snow_removal|deicing|\/lights\/uplights\/|(^|[/_])(cars?|ground|signs|trees?|forests?|vegetation|plants?|people|animals?|ships?|boats?)([/_.]|$)/i;
/** Apron equipment is parked, not built, but for the jet bridges kept among it. */
const PARKED = /^lib\/airport\/(ramp_equipment|landscape)\//i;
const KEPT_AMONG_PARKED = /jetway|light/i;

/**
 * True for a placed object (`.obj`, `.agp`) the whole airport may be drawn with, before it is
 * measured: buildings from any library, lamp masts, jet bridges.
 */
export function maySceneObject(name: string): boolean {
  if (NOT_STANDING.test(name)) return false;
  return !PARKED.test(name) || KEPT_AMONG_PARKED.test(name);
}

/** True for a measured piece the whole airport is drawn with: as big as a building, or as tall as a mast. */
export function isSceneSized(areaM2: number, heightM: Meters): boolean {
  return isBuildingSized(areaM2, heightM) || heightM >= MIN_MAST_HEIGHT_M;
}

/** True for a measured piece that is as big as a building. */
export function isBuildingSized(areaM2: number, heightM: Meters): boolean {
  return areaM2 >= MIN_BUILDING_AREA_M2 && heightM >= MIN_BUILDING_HEIGHT_M;
}

/** Facades that fence the airfield in: fences, walls, hedges and the blast deflectors behind a stand. */
const FENCE_FACADE = /fenc|hedge|jet_blast/i;

/** True for a facade drawn as a fence: it follows the ground from corner to corner. */
export function isFenceFacade(name: string): boolean {
  return name.toLowerCase().endsWith('.fac') && FENCE_FACADE.test(name);
}

/** What is parked on an apron or beside a terminal, in the libraries X-Plane's airports use. */
const PARKED_OBJECT =
  /^lib\/airport\/(ramp_equipment|common_elements\/(parking(_items)?|vehicles))\/|^lib\/cars\/|^lib\/vehicles\/static\//i;

/**
 * True for a placed object (`.obj`, `.agp`) that is parked, not built: apron equipment, cars
 * and car park rows. Drawn only from close by. The jet bridges and lamps kept among the apron
 * equipment are scene objects and not this.
 */
export function isParkedObject(name: string): boolean {
  return (
    PARKED_OBJECT.test(name) && !KEPT_AMONG_PARKED.test(name) && !/aircraft|airplane/i.test(name)
  );
}
