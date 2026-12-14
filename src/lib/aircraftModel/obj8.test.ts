import { describe, expect, it } from 'vitest';
import { parseObj8 } from './obj8';

/** A one-triangle OBJ8 with the given lines between the index table and the draw. */
function obj(body: string[], header: string[] = []): string {
  return [
    'I',
    '800',
    'OBJ',
    '',
    'TEXTURE paint.png',
    ...header,
    'POINT_COUNTS 3 0 0 3',
    // Clockwise seen from +y (X-Plane's winding), normal up.
    'VT 0 0 0 0 1 0 0 0',
    'VT 1 0 0 0 1 0 1 0',
    'VT 0 0 1 0 1 0 0 1',
    'IDX 0',
    'IDX 1',
    'IDX 2',
    ...body,
  ].join('\n');
}

const corners = (positions: Float32Array | undefined) =>
  Array.from({ length: (positions?.length ?? 0) / 3 }, (_, i) =>
    Array.from(positions?.subarray(i * 3, i * 3 + 3) ?? []).map((v) => Math.round(v * 1e4) / 1e4)
  );

describe('parseObj8', () => {
  it('reads the material lines of the header', () => {
    const { header } = parseObj8(
      obj(['TRIS 0 3'], ['TEXTURE_NORMAL 1.0 paint_NML.png', 'NORMAL_METALNESS', 'BLEND_GLASS'])
    );
    expect(header).toEqual({
      texture: 'paint.png',
      normal: 'paint_NML.png',
      normalMetalness: true,
      glass: true,
    });
  });

  it('turns each clockwise triangle counter-clockwise, so its face matches its normal', () => {
    const [mesh] = parseObj8(obj(['TRIS 0 3'])).meshes;
    const [a, b, c] = corners(mesh?.positions) as [number[], number[], number[]];
    const ab = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const ac = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const faceNormalY = ab[2]! * ac[0]! - ab[0]! * ac[2]!;
    expect(faceNormalY).toBeGreaterThan(0);
    expect(Array.from(mesh?.normals.subarray(0, 3) ?? [])).toEqual([0, 1, 0]);
    expect(Array.from(mesh?.uvs ?? [])).toEqual([0, 0, 0, 1, 1, 0]);
  });

  it('separates double-sided triangles', () => {
    const { meshes } = parseObj8(obj(['TRIS 0 3', 'ATTR_no_cull', 'TRIS 0 3', 'ATTR_cull']));
    expect(meshes.map((m) => [m.doubleSided, m.positions.length / 9])).toEqual([
      [false, 1],
      [true, 1],
    ]);
  });

  it('applies a fixed translation written in the short form', () => {
    const { meshes } = parseObj8(
      obj(['ANIM_begin', 'ANIM_trans 0 2 0 0 2 0', 'TRIS 0 3', 'ANIM_end'])
    );
    expect(corners(meshes[0]?.positions)[0]).toEqual([0, 2, 0]);
  });

  it('holds every dataref at 0 except the gear, which is down', () => {
    const flap = parseObj8(
      obj(['ANIM_begin', 'ANIM_trans 0 0 0 0 5 0 0 1 sim/flightmodel2/wing/flap1_deg', 'TRIS 0 3'])
    );
    expect(corners(flap.meshes[0]?.positions)[0]).toEqual([0, 0, 0]);

    const gear = parseObj8(
      obj([
        'ANIM_begin',
        'ANIM_rotate_begin 0 0 1 sim/flightmodel2/gear/deploy_ratio[0]',
        'ANIM_rotate_key 0 90',
        'ANIM_rotate_key 1 0',
        'ANIM_rotate_end',
        'TRIS 0 3',
        'ANIM_end',
      ])
    );
    // Unrotated at deploy ratio 1: the corner on the x axis stays there.
    expect(corners(gear.meshes[0]?.positions)).toContainEqual([1, 0, 0]);
  });

  it('leaves out what a hide rule or a disabled draw removes, and restores after ANIM_end', () => {
    const { meshes } = parseObj8(
      obj([
        'ANIM_begin',
        'ANIM_hide 0 0 sim/cockpit2/switches/custom_slider_on[3]',
        'TRIS 0 3',
        'ANIM_end',
        'ATTR_draw_disable',
        'TRIS 0 3',
        'ATTR_draw_enable',
        'TRIS 0 3',
      ])
    );
    expect(meshes).toHaveLength(1);
    expect(meshes[0]?.positions.length).toBe(9);
  });

  it('reads an empty file as no meshes', () => {
    expect(parseObj8('').meshes).toEqual([]);
  });

  it('leaves the gear struts uncompressed (Cessna 172 SP nose strut, fuselage_gear.obj)', () => {
    // Strut travel is in metres of tyre deflection, 0 to 0.1: not a deploy ratio to set to 1,
    // which pushed the nose wheel a metre up into the cowling.
    const strut = parseObj8(
      obj([
        'ANIM_begin',
        'ANIM_trans 0 -0.12075 -0.036557 0 0 0 0 0.1 sim/flightmodel2/gear/tire_vertical_deflection_mtr[0]',
        'TRIS 0 3',
        'ANIM_end',
      ])
    );
    expect(corners(strut.meshes[0]?.positions)).toContainEqual([0, -0.1208, -0.0366]);
  });

  it('lists the lights an object declares, with the values for their definition', () => {
    // Laminar's hangar ceiling lamp (`light2_ceil.obj`).
    const { lights } = parseObj8(
      'LIGHT_PARAM\tspot_params_sp_pm 0 -0.1 -0 1 0.9 0.8 1 12500cd 0 -1 -0 0.42261825'
    );
    expect(lights).toEqual([
      {
        name: 'spot_params_sp_pm',
        position: [0, -0.1, -0],
        params: ['1', '0.9', '0.8', '1', '12500cd', '0', '-1', '-0', '0.42261825'],
      },
    ]);
  });

  it('compresses a strut by the amount asked for and says which triangles ride on it', () => {
    // Cessna 172 SP nose strut (fuselage_gear.obj): 0.12 m of travel for 0.1 m of deflection.
    const strut = [
      'TRIS 0 3',
      'ANIM_begin',
      'ANIM_trans 0 0 0 0 0.12075 0 0 0.1 sim/flightmodel2/gear/tire_vertical_deflection_mtr[0]',
      'TRIS 0 3',
      'ANIM_end',
    ];
    const out = parseObj8(obj(strut));
    expect(out.gearTravel).toEqual([0.1]);
    expect(out.meshes[0]?.gearRanges).toEqual([{ gear: 0, start: 3, end: 6 }]);
    expect(corners(out.meshes[0]?.positions).slice(3)).toContainEqual([0, 0, 0]);

    const pressed = parseObj8(obj(strut), { strutCompression: [0.05] });
    expect(corners(pressed.meshes[0]?.positions).slice(0, 3)).toContainEqual([0, 0, 0]);
    expect(corners(pressed.meshes[0]?.positions).slice(3)).toContainEqual([0, 0.0604, 0]);
  });
});
