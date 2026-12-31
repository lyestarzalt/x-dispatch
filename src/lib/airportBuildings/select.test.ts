import { describe, expect, it } from 'vitest';
import {
  isBuildingFacade,
  isBuildingSized,
  isSceneFacade,
  isSceneSized,
  maySceneObject,
} from './select';

describe('isBuildingFacade', () => {
  it.each([
    'lib/airport/Modern_Airports/Terminal_kit/term_building_Tall_01.fac',
    'lib/airport/hangars/flat/white_30.fac',
    'lib/airport/buildings/parking_garages/garage_02.fac',
    'lib/buildings/facades/industrial/warehouse_07_90x.fac',
    'lib/airport/Common_Elements/Misc_Buildings/Cargo_Terminal.fac',
  ])('takes %s', (name) => {
    expect(isBuildingFacade(name, 10)).toBe(true);
  });

  // Real names from the Marseille and Paris tiles; each stands 10 m tall in the tile.
  it.each([
    'lib/airport/Common_Elements/Fence_Facades/Fence.fac',
    'lib/constructions/fencing/fence_MetalHigh_01.fac',
    'lib/constructions/fencing/fence_Wall-2m_01.fac',
    'lib/g10/global_objects/fencing_Wall_2m.fac',
    'lib/airport/Ramp_Equipment/Jetways/Jetway_1_solid.fac',
    'lib/airport/Ramp_Equipment/jet_blast_deflectors/angled_mesh_01.fac',
    'lib/airport/Ramp_Equipment/Covered_Walkway.fac',
    'lib/airport/Common_Elements/Parking/Parking_01.fac',
    'lib/constructions/piers/embankment_01.fac',
    'lib/airport/Modern_Airports/Terminal_kit/term_roof_long_skylight_01.fac',
    'lib/airport/pavement/asphalt.pol',
  ])('leaves out %s', (name) => {
    expect(isBuildingFacade(name, 10)).toBe(false);
  });

  it('leaves out a facade too low to be a building', () => {
    expect(isBuildingFacade('lib/airport/hangars/flat/white_30.fac', 2)).toBe(false);
  });
});

describe('isBuildingSized', () => {
  it('wants both ground and height', () => {
    expect(isBuildingSized(200, 8)).toBe(true);
    // A lamp post: tall, on no ground.
    expect(isBuildingSized(1, 15)).toBe(false);
    // A row of cars: wide and low.
    expect(isBuildingSized(120, 1.6)).toBe(false);
  });
});

describe('isSceneFacade', () => {
  it('takes buildings, and the jet bridges and walkways that stand beside them', () => {
    expect(isSceneFacade('lib/airport/Modern_Airports/Terminal_kit/term_main_01.fac', 15)).toBe(
      true
    );
    expect(isSceneFacade('lib/airport/Ramp_Equipment/Jetways/Jetway_1_glass.fac', 0)).toBe(true);
    expect(isSceneFacade('lib/airport/Ramp_Equipment/Covered_Walkway.fac', 3)).toBe(true);
    expect(isSceneFacade('lib/airport/Common_Elements/Fence_Facades/Fence.fac', 3)).toBe(false);
  });
});

describe('maySceneObject', () => {
  it('takes lamp masts and buildings from any library', () => {
    expect(maySceneObject('lib/street/streetlights/AreaFlood_Short.obj')).toBe(true);
    expect(maySceneObject('lib/g10/streetlights/ParkingLot.obj')).toBe(true);
    expect(maySceneObject('lib/airport/landscape/apron_light.obj')).toBe(true);
    expect(maySceneObject('lib/g10/US/industrial/light/FactA60x30.obj')).toBe(true);
    expect(maySceneObject('lib/airport/Ramp_Equipment/Uni_Jetway_400.obj')).toBe(true);
  });

  it('leaves out what is parked, planted or painted', () => {
    expect(maySceneObject('lib/cars/car_static.obj')).toBe(false);
    expect(maySceneObject('lib/vehicles/static/trucks/semiTrailer_40ft.obj')).toBe(false);
    expect(maySceneObject('lib/airport/aircraft/airliners/heavy.obj')).toBe(false);
    expect(maySceneObject('lib/airport/Ramp_Equipment/GPU_1.obj')).toBe(false);
    expect(maySceneObject('lib/airport/landscape/tree_1.obj')).toBe(false);
    expect(maySceneObject('lib/airport/ground/terrain_FX/patches/sand_light/patch_1.obj')).toBe(
      false
    );
    expect(maySceneObject('lib/lights/uplights/60degree_cone/300m/white.obj')).toBe(false);
  });
});

describe('isSceneSized', () => {
  it('adds what is as tall as a mast to what is as big as a building', () => {
    expect(isSceneSized(1, 15)).toBe(true);
    expect(isSceneSized(200, 8)).toBe(true);
    // A taxiway sign and a row of cars.
    expect(isSceneSized(1, 1.2)).toBe(false);
    expect(isSceneSized(120, 1.6)).toBe(false);
  });
});

describe('fences and parked things', () => {
  it('takes fences, hedges and blast deflectors as fences, never a terminal', async () => {
    const { isFenceFacade } = await import('./select');
    expect(isFenceFacade('lib/airport/Common_Elements/Fence_Facades/Fence.fac')).toBe(true);
    expect(isFenceFacade('lib/airport/Ramp_Equipment/Jet_Blast_Shield.fac')).toBe(true);
    expect(isFenceFacade('lib/constructions/fencing/fence_Hedge_01.fac')).toBe(true);
    expect(isFenceFacade('lib/airport/Modern_Airports/Facades/modern1.fac')).toBe(false);
  });

  it('takes apron equipment, cars and car park rows as parked', async () => {
    const { isParkedObject } = await import('./select');
    expect(isParkedObject('lib/airport/Ramp_Equipment/Belt_Loader.obj')).toBe(true);
    expect(isParkedObject('lib/cars/car_static.obj')).toBe(true);
    expect(isParkedObject('lib/airport/Common_Elements/Parking_Items/Row_of_Cars_10.agp')).toBe(
      true
    );
    expect(isParkedObject('lib/airport/Common_Elements/vehicles/Fuel_Truck_Small.obj')).toBe(true);
  });

  it('keeps jet bridges, apron lamps and aircraft out of the parked', async () => {
    const { isParkedObject } = await import('./select');
    expect(isParkedObject('lib/airport/Ramp_Equipment/jetways/jetway_1.obj')).toBe(false);
    expect(isParkedObject('lib/airport/Ramp_Equipment/Apron_Light_1.obj')).toBe(false);
    expect(isParkedObject('lib/airport/aircraft/airliners/heavy_e.obj')).toBe(false);
    expect(isParkedObject('lib/airport/Modern_Airports/Control_Towers/tower.obj')).toBe(false);
  });
});
