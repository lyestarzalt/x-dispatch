import type { AircraftModel, HangarScene } from '@/types/aircraftModel';
import { type BuiltApron, buildApron } from './apronScenery';
import { type BuiltAircraft, buildAircraft } from './buildAircraft';
import { type BuiltHangar, buildHangar } from './buildHangar';

/**
 * Asked of every texture built ahead of the view. three.js gives a texture no more than the
 * graphics card offers, so the most any card offers is asked for.
 */
export const MOST_ANISOTROPY = 16;

/**
 * An aircraft is drawn by the one view that takes it and freed when that view goes, so its
 * decoded pictures are freed once on the graphics card. The hangar and the apron are kept from
 * view to view and keep theirs: each view sends them to a renderer of its own.
 */
const ONE_VIEW = { oneRenderer: true } as const;

const hangars = new WeakMap<HangarScene, Promise<BuiltHangar>>();
const aprons = new WeakMap<AircraftModel, { hangar: BuiltHangar; built: Promise<BuiltApron> }>();
const aircraft = new WeakMap<AircraftModel, Promise<BuiltAircraft>>();

/**
 * X-Plane's hangar, built once and kept for the session: it is the same for every aircraft, and
 * building it again on each visit to the 3D view was most of the wait for the hall. A view draws
 * it and gives it back as it found it; nothing frees it.
 */
export function keptHangar(scene: HangarScene): Promise<BuiltHangar> {
  let built = hangars.get(scene);
  if (!built) {
    built = buildHangar(scene, MOST_ANISOTROPY);
    hangars.set(scene, built);
    built.catch(() => hangars.delete(scene));
  }
  return built;
}

/** What stands outside that hangar, kept with it: once for each belt of trees. */
export function keptApron(apron: AircraftModel, hangar: BuiltHangar): Promise<BuiltApron> {
  const kept = aprons.get(apron);
  if (kept?.hangar === hangar) return kept.built;
  const built = buildApron(
    apron,
    MOST_ANISOTROPY,
    -hangar.size.depth / 2,
    hangar.size,
    hangar.falling,
    hangar.floods
  );
  aprons.set(apron, { hangar, built });
  built.catch(() => aprons.delete(apron));
  return built;
}

/**
 * Builds an aircraft before the 3D view opens, so its pictures are decoded by the time the view
 * asks for it.
 */
export function buildAircraftAhead(model: AircraftModel): void {
  if (aircraft.has(model)) return;
  const built = buildAircraft(model, MOST_ANISOTROPY, ONE_VIEW);
  aircraft.set(model, built);
  built.catch(() => aircraft.delete(model));
}

/** Frees an aircraft built ahead that no view took: it is no longer the one selected. */
export function dropAircraftAhead(model: AircraftModel): void {
  const waiting = aircraft.get(model);
  if (!waiting) return;
  aircraft.delete(model);
  void waiting.then((built) => built.dispose()).catch(() => undefined);
}

/** The aircraft built ahead, which is then the caller's to free; built now when there is none. */
export function takeAircraft(model: AircraftModel, anisotropy: number): Promise<BuiltAircraft> {
  const ahead = aircraft.get(model);
  if (!ahead) return buildAircraft(model, anisotropy, ONE_VIEW);
  aircraft.delete(model);
  return ahead;
}
