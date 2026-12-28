import { describe, expect, it } from 'vitest';
import type { AircraftModel, AircraftModelPart, HangarScene } from '@/types/aircraftModel';
import { propPlacement } from './hangarProps';
import { scaleHangarScene } from './hangarScale';

function part(points: number[]): AircraftModelPart {
  return {
    positions: new Float32Array(points),
    normals: new Float32Array(points.length).fill(0),
    uvs: new Float32Array((points.length / 3) * 2),
    doubleSided: false,
    glass: false,
    texture: null,
    normalMap: null,
    gloss: null,
    metalness: null,
  };
}

function model(parts: AircraftModelPart[]): AircraftModel {
  const all = parts.flatMap((each) => [...each.positions]);
  const axis = (index: number) => all.filter((_, i) => i % 3 === index);
  return {
    parts,
    lights: [],
    textures: {},
    boundsMin: [Math.min(...axis(0)), Math.min(...axis(1)), Math.min(...axis(2))],
    boundsMax: [Math.max(...axis(0)), Math.max(...axis(1)), Math.max(...axis(2))],
    triangleCount: all.length / 9,
    placed: [],
  };
}

// X-Plane's hall in miniature: the door across x at z = 0, the hall back to z = -80.
const HALL = model([part([-44, 0, -80, 44, 24, -80, 44, 0, 0])]);
const EXTINGUISHER = {
  object: 'fire_extinguisher_1.obj',
  wall: 'left' as const,
  along: 20,
  inset: 0.5,
  heading: 90,
};
const BOOM = {
  object: 'boom_lift_1.obj',
  wall: 'back' as const,
  along: -24,
  inset: 2,
  heading: 90,
};

function scene(): HangarScene {
  const extinguisher = propPlacement(EXTINGUISHER, HALL.boundsMin, HALL.boundsMax);
  const boom = propPlacement(BOOM, HALL.boundsMin, HALL.boundsMax);
  const props = model([
    // The extinguisher's one part, a metre round its origin.
    part([
      ...[extinguisher.x, 0, extinguisher.z],
      ...[extinguisher.x + 1, 1, extinguisher.z + 1],
      ...[extinguisher.x, 1, extinguisher.z],
    ]),
    // The boom lift's two parts.
    part([boom.x, 0, boom.z, boom.x + 2, 3, boom.z, boom.x, 3, boom.z]),
    part([boom.x, 0, boom.z, boom.x, 0, boom.z + 2, boom.x + 2, 0, boom.z]),
  ]);
  props.placed = [
    {
      object: EXTINGUISHER.object,
      min: [extinguisher.x, extinguisher.z],
      max: [extinguisher.x + 1, extinguisher.z + 1],
    },
    { object: BOOM.object, min: [boom.x, boom.z], max: [boom.x + 2, boom.z + 2] },
  ];
  return {
    structure: HALL,
    door: null,
    props,
    shell: null,
    lights: [
      {
        position: [10, 20, -40],
        direction: [0, -1, 0],
        color: [1, 1, 1],
        intensity: 1000,
        coneCos: 0.5,
      },
    ],
    propLayout: [
      { prop: EXTINGUISHER, parts: 1 },
      { prop: BOOM, parts: 2 },
    ],
  };
}

describe('scaleHangarScene', () => {
  it('leaves the hall as read at its own size', () => {
    const read = scene();
    expect(scaleHangarScene(read, 1)).toBe(read);
  });

  it('draws the hall larger about the door, its textures stretched with it', () => {
    const scaled = scaleHangarScene(scene(), 2);
    expect(scaled.structure.boundsMin).toEqual([-88, 0, -160]);
    expect(scaled.structure.boundsMax).toEqual([88, 48, 0]);
    expect([...(scaled.structure.parts[0]?.positions ?? [])]).toEqual([
      -88, 0, -160, 88, 48, -160, 88, 0, 0,
    ]);
    expect(scaled.structure.parts[0]?.uvs).toBe(HALL.parts[0]?.uvs);
    expect(scaled.scale).toBe(2);
  });

  it('hangs the lamps as much higher and keeps the light they give the floor', () => {
    const [lamp] = scaleHangarScene(scene(), 2).lights;
    expect(lamp?.position).toEqual([20, 40, -80]);
    // Twice as far away, so four times the candela for the same light on the floor.
    expect(lamp?.intensity).toBe(4000);
  });

  it('moves each piece of equipment out to the walls at its own size', () => {
    const read = scene();
    const scaled = scaleHangarScene(read, 2);
    const at = propPlacement(EXTINGUISHER, HALL.boundsMin, HALL.boundsMax, 2);
    const extinguisher = scaled.props?.parts[0]?.positions;
    // Against the wider hall's left wall, as far from it as before.
    expect(extinguisher?.[0]).toBeCloseTo(at.x);
    expect(at.x).toBeCloseTo(-88 + 0.5);
    expect(extinguisher?.[2]).toBeCloseTo(at.z);
    // Its size is its own: the second corner is still a metre off the first.
    expect((extinguisher?.[3] ?? 0) - (extinguisher?.[0] ?? 0)).toBeCloseTo(1);

    const boom = propPlacement(BOOM, HALL.boundsMin, HALL.boundsMax, 2);
    for (const index of [1, 2]) {
      expect(scaled.props?.parts[index]?.positions[0]).toBeCloseTo(boom.x);
      expect(scaled.props?.parts[index]?.positions[2]).toBeCloseTo(boom.z);
    }
    expect(scaled.props?.placed?.[1]?.min[0]).toBeCloseTo(boom.x);
    // The scene as read is left alone.
    expect(read.props?.parts[0]?.positions[0]).toBeCloseTo(-43.5);
  });
});
