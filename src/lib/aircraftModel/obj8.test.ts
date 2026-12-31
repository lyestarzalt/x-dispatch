import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { OBJ8_LEFT_OUT, chainMatrix, parseObj8, restValue } from './obj8';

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
  it('gives a corner with no normal the facing of its triangle', () => {
    // X-Plane's hangar has three such corners; a normal of no length cannot be lit.
    const model = parseObj8(obj(['TRIS 0 3']).replace('VT 1 0 0 0 1 0 1 0', 'VT 1 0 0 0 0 0 1 0'));
    expect(corners(model.meshes[0]?.normals)).toEqual([
      [0, 1, 0],
      [0, 1, 0],
      [0, 1, 0],
    ]);
    // app_hangar1_int1.obj: no normals and all three corners in one line, so no facing either.
    const sliver = obj(['TRIS 0 3'])
      .replace(/VT (\S+ \S+ \S+) 0 1 0/g, 'VT $1 0 0 0')
      .replace('VT 0 0 1', 'VT 2 0 0');
    expect(parseObj8(sliver).meshes).toEqual([]);
  });

  it('reads the material lines of the header', () => {
    const { header } = parseObj8(
      obj(['TRIS 0 3'], ['TEXTURE_NORMAL 1.0 paint_NML.png', 'NORMAL_METALNESS', 'BLEND_GLASS'])
    );
    expect(header).toEqual({
      texture: 'paint.png',
      normal: 'paint_NML.png',
      gloss: { file: 'paint_NML.png', channel: 'a' },
      metalness: { file: 'paint_NML.png', channel: 'b' },
      glass: true,
      draped: null,
      lit: null,
    });
  });

  // flood_1_led_16m_dir.obj: its lamp faces glow at night at the luminance it states.
  it('reads the night texture and the luminance the object gives it', () => {
    const { header, meshes } = parseObj8(
      obj(['TRIS 0 3'], ['TEXTURE_LIT flood_lights_1_LIT.png', 'GLOBAL_luminance 1000'])
    );
    expect(header.lit).toEqual({ file: 'flood_lights_1_LIT.png', nits: 1000 });
    expect(meshes[0]?.lightLevel).toBeNull();
  });

  it('blends by default, as X-Plane does, and cuts where the object says so', () => {
    const blend = (body: string[], header: string[] = []) =>
      parseObj8(obj(body, header)).meshes.map((mesh) => mesh.blend);
    expect(blend(['TRIS 0 3'])).toEqual([{ cutoff: null, shadowCutoff: null }]);
    // Most of X-Plane's buildings: app_hangar1_ext1.obj says GLOBAL_no_blend 0.5.
    expect(blend(['TRIS 0 3'], ['GLOBAL_no_blend 0.4'])).toEqual([
      { cutoff: 0.4, shadowCutoff: 0.4 },
    ]);
    expect(blend(['TRIS 0 3'], ['GLOBAL_shadow_blend 0.5'])).toEqual([
      { cutoff: null, shadowCutoff: 0.5 },
    ]);
    expect(
      blend(
        [
          'ATTR_blend',
          'TRIS 0 3',
          'ATTR_no_blend',
          'TRIS 0 3',
          'ATTR_shadow_blend 0.9',
          'TRIS 0 3',
        ],
        ['GLOBAL_no_blend 0.4']
      )
    ).toEqual([
      { cutoff: 0.5, shadowCutoff: 0.5 },
      { cutoff: null, shadowCutoff: null },
      { cutoff: null, shadowCutoff: 0.9 },
    ]);
  });

  it('gives draped triangles the blending of their own NO_BLEND line', () => {
    const { meshes } = parseObj8(
      obj(['TRIS 0 3', 'ATTR_draped', 'TRIS 0 3'], ['GLOBAL_no_blend 0.4', 'NO_BLEND 0.5'])
    );
    expect(meshes.map((mesh) => mesh.blend.cutoff)).toEqual([0.4, 0.5]);
  });

  it('keeps apart the triangles whose night texture a dataref sets', () => {
    const { meshes } = parseObj8(
      obj(
        [
          'TRIS 0 3',
          'ATTR_light_level 0 1 sim/cockpit2/switches/landing_lights_on 4000',
          'TRIS 0 3',
          'ATTR_light_level 0 1 laminar/a333/cabin_lights 500',
          'TRIS 0 3',
          'ATTR_light_level_reset',
          'TRIS 0 3',
        ],
        ['TEXTURE_LIT paint_LIT.png']
      )
    );
    expect(meshes.map((mesh) => [mesh.positions.length / 9, mesh.lightLevel])).toEqual([
      [2, null],
      [1, { ratio: 1, nits: 4000 }],
      [1, { ratio: 0, nits: 500 }],
    ]);
  });

  // The Airbus A330-300's fuselage (A330_trent_700.obj) names its maps X-Plane 12's way.
  it("reads X-Plane 12's TEXTURE_MAP lines: gloss in green, the material in red", () => {
    const { header } = parseObj8(
      obj(
        ['TRIS 0 3'],
        [
          'TEXTURE_MAP normal\tA330_trent_700_NRM.png',
          'TEXTURE_MAP material_gloss\tA330_trent_700_MAT.png',
          'NORMAL_METALNESS',
        ]
      )
    );
    expect(header.normal).toBe('A330_trent_700_NRM.png');
    expect(header.gloss).toEqual({ file: 'A330_trent_700_MAT.png', channel: 'g' });
    expect(header.metalness).toEqual({ file: 'A330_trent_700_MAT.png', channel: 'r' });
  });

  it('reads a gloss-only map from red, and no metalness the object does not declare', () => {
    const { header } = parseObj8(obj(['TRIS 0 3'], ['TEXTURE_MAP gloss wing_GLS.png']));
    expect(header.gloss).toEqual({ file: 'wing_GLS.png', channel: 'r' });
    expect(header.metalness).toBeNull();
    expect(header.normal).toBeNull();
  });

  // app_hangar1_ext1.obj: its ground slab is draped, with a texture of its own.
  it('keeps draped triangles apart, with the draped texture', () => {
    const { header, meshes } = parseObj8(
      obj(
        ['TRIS 0 3', 'ATTR_draped', 'TRIS 0 3', 'ATTR_no_draped', 'ATTR_poly_os 2', 'TRIS 0 3'],
        ['TEXTURE_DRAPED slab.png', 'TEXTURE_DRAPED_NORMAL 1.0 slab_NML.png']
      )
    );
    expect(header.draped).toEqual({
      texture: 'slab.png',
      normal: 'slab_NML.png',
      gloss: { file: 'slab_NML.png', channel: 'a' },
      metalness: null,
    });
    expect(meshes.map((mesh) => [mesh.draped, mesh.polygonOffset])).toEqual([
      [false, 0],
      [false, 2],
      [true, 0],
    ]);
  });

  it('reads only the branch of a condition that holds in X-Plane 12', () => {
    const { meshes } = parseObj8(
      obj(['IF NOT VERSION10', 'TRIS 0 3', 'ELSE', 'TRIS 0 3', 'TRIS 0 3', 'ENDIF', 'TRIS 0 3'])
    );
    expect(meshes[0]?.positions.length).toBe(27);
  });

  it('wraps a looping animation: the gear down at 1 of a loop of 1 is back at 0', () => {
    const turned = (loop: string[]) =>
      parseObj8(
        obj([
          'ANIM_begin',
          'ANIM_trans_begin sim/flightmodel2/gear/deploy_ratio[0]',
          'ANIM_trans_key 0 0 0 0',
          'ANIM_trans_key 1 0 5 0',
          'ANIM_trans_end',
          ...loop,
          'TRIS 0 3',
          'ANIM_end',
        ])
      ).meshes[0]?.positions[1];
    expect(turned([])).toBe(5);
    expect(turned(['ANIM_keyframe_loop 1'])).toBe(0);
  });

  it('lists what it does not know, and nothing it knowingly leaves out', () => {
    const { unread } = parseObj8(
      obj(
        ['ATTR_manip_brand_new hand x', 'ATTR_hard', 'ATTR_future_thing 1', 'TRIS 0 3'],
        ['TEXTURE_LIT lit.png', 'TEXTURE_MAP fuzz fuzz.png', '# a comment']
      )
    );
    expect(unread).toEqual(['TEXTURE_MAP fuzz', 'ATTR_future_thing']);
  });

  it('says why each directive it leaves out is left out', () => {
    for (const [name, why] of Object.entries(OBJ8_LEFT_OUT)) {
      expect(why, name).toMatch(/^(cockpit|physics|placement|not drawn)/);
    }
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

  it('reads only the nearest of the detail levels an object holds', () => {
    const model = parseObj8(
      obj([
        'ATTR_LOD 0 2000',
        'TRIS 0 3',
        'LIGHT_NAMED obs_red_night 0 5 0',
        'ATTR_LOD 2000 50000',
        'TRIS 0 3',
        'LIGHT_NAMED obs_red_night 0 5 0',
      ])
    );
    expect(model.meshes.reduce((sum, mesh) => sum + mesh.positions.length / 9, 0)).toBe(1);
    expect(model.lights).toHaveLength(1);
  });

  it('reads the detail level meant for the distance it is seen from, keeping the lamps', () => {
    // The shape of X-Plane's jet bridge: fine to 400 m, coarse beyond, lamps on the fine one.
    const jetBridge = obj([
      'ATTR_LOD 0 400',
      'TRIS 0 3',
      'TRIS 0 3',
      'LIGHT_NAMED obs_red_night 0 5 0',
      'ATTR_LOD 400 2500',
      'TRIS 0 3',
    ]);
    const triangles = (seenFromM: number) =>
      parseObj8(jetBridge, { seenFromM }).meshes.reduce(
        (sum, mesh) => sum + mesh.positions.length / 9,
        0
      );
    expect(triangles(100)).toBe(2);
    expect(triangles(1000)).toBe(1);
    // Beyond every range it is still drawn, as coarsely as it goes.
    expect(triangles(9000)).toBe(1);
    expect(parseObj8(jetBridge, { seenFromM: 1000 }).lights).toHaveLength(1);
  });

  it('reads every level that holds the distance when they overlap', () => {
    // A floodlight's shape: details to 200 m, the mast itself to 1500 m.
    const mast = obj(['ATTR_LOD 0 200', 'TRIS 0 3', 'ATTR_LOD 0 1500', 'TRIS 0 3']);
    const triangles = (seenFromM: number) =>
      parseObj8(mast, { seenFromM }).meshes.reduce(
        (sum, mesh) => sum + mesh.positions.length / 9,
        0
      );
    expect(triangles(100)).toBe(2);
    expect(triangles(1000)).toBe(1);
  });

  it('reads an object that only adds detail up close whole when asked to', () => {
    // X-Plane's jet bridge rotunda (jw_rotunda_1a.obj): part of it to 500 m, the rest to 3000 m.
    // Neither is a lighter version of the other, so read for 1000 m alone it has holes.
    const rotunda = obj(['ATTR_LOD 0 500', 'TRIS 0 3', 'ATTR_LOD 0 3000', 'TRIS 0 3', 'TRIS 0 3']);
    const triangles = (text: string, wholeWhenLayered: boolean) =>
      parseObj8(text, { seenFromM: 1000, wholeWhenLayered }).meshes.reduce(
        (sum, mesh) => sum + mesh.positions.length / 9,
        0
      );
    expect(triangles(rotunda, false)).toBe(2);
    expect(triangles(rotunda, true)).toBe(3);
    // An object with a lighter version for far off still gives that one alone.
    const jetBridge = obj([
      'ATTR_LOD 0 400',
      'TRIS 0 3',
      'TRIS 0 3',
      'ATTR_LOD 400 2500',
      'TRIS 0 3',
    ]);
    expect(triangles(jetBridge, true)).toBe(1);
  });

  it('says how near the detail an object adds up close is drawn from', () => {
    const rotunda = obj(['ATTR_LOD 0 500', 'TRIS 0 3', 'ATTR_LOD 0 3000', 'TRIS 0 3', 'TRIS 0 3']);
    const reach = (text: string) =>
      parseObj8(text, { seenFromM: 1000, wholeWhenLayered: true }).meshes.map((mesh) => [
        mesh.withinM,
        mesh.positions.length / 9,
      ]);
    // The shell is there at every distance, the rest from 500 m in.
    expect(reach(rotunda)).toEqual([
      [null, 2],
      [500, 1],
    ]);
    // A lighter version for far off is the object at every distance the map looks from.
    expect(reach(obj(['ATTR_LOD 0 400', 'TRIS 0 3', 'ATTR_LOD 400 2500', 'TRIS 0 3']))).toEqual([
      [null, 1],
    ]);
    expect(parseObj8(obj(['TRIS 0 3'])).meshes[0]?.withinM).toBeNull();
  });

  it("marks the lights on an airport beacon's turning head with the axis they turn about", () => {
    const model = parseObj8(
      obj([
        'ANIM_begin',
        'ANIM_trans 2 0 0 2 0 0 0 0 none',
        'ANIM_rotate_begin 0 1 0 sim/graphics/animation/airport_beacon_rotation',
        'ANIM_rotate_key 0 0',
        'ANIM_rotate_key -180 180',
        'ANIM_rotate_end',
        'LIGHT_NAMED apt_beacon_green_axial 0.1 3 0',
        'ANIM_end',
        'LIGHT_NAMED obs_red_night 0 5 0',
      ])
    );
    expect(model.lights[0]?.spin).toEqual({ pivot: [2, 0, 0], axis: [0, 1, 0] });
    expect(model.lights[1]?.spin).toBeNull();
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
    expect(lights).toHaveLength(1);
    expect(lights[0]?.name).toBe('spot_params_sp_pm');
    expect(lights[0]?.position[1]).toBeCloseTo(-0.1);
    expect(lights[0]?.params).toEqual([
      '1',
      '0.9',
      '0.8',
      '1',
      '12500cd',
      '0',
      '-1',
      '-0',
      '0.42261825',
    ]);
  });

  it('carries a light with the animation around it, and lists a named one', () => {
    // Cessna 172 SP belly beacon (fuselage.obj): the object is drawn turned half round.
    const { lights } = parseObj8(
      [
        'ANIM_begin',
        'ANIM_rotate 1 0 -0 180 180',
        'LIGHT_PARAM airplane_beacon_rotate_sp 0.00000005 -1.5645431 -6.2068973 1 0 50 0.73727736',
        'ANIM_end',
        'LIGHT_NAMED airplane_nav_left -18.868969 0.422812 -12.299906',
      ].join('\n')
    );
    expect(lights[0]?.position[1]).toBeCloseTo(1.5645431);
    expect(lights[0]?.position[2]).toBeCloseTo(6.2068973);
    expect(lights[1]).toMatchObject({ name: 'airplane_nav_left', params: [] });
    expect(lights[1]?.position[0]).toBeCloseTo(-18.868969);
  });

  it('lists a light hidden only while the battery or its switch is off', () => {
    // XFER H145 (H145_ext_main.obj) hides its lights on the battery; the last is a plugin's choice.
    const { lights, meshes } = parseObj8(
      [
        'VT 0 0 0 0 1 0 0 0',
        'VT 1 0 0 0 1 0 1 0',
        'VT 0 0 1 0 1 0 0 1',
        'IDX 0',
        'IDX 1',
        'IDX 2',
        'ANIM_begin',
        'ANIM_hide 0.000000 0.000000 sim/cockpit2/electrical/battery_on[0]',
        'LIGHT_PARAM airplane_nav_left_size -1.333170 0.584918 9.735520 0.40 -1.00',
        'TRIS 0 3',
        'ANIM_end',
        'ANIM_begin',
        'ANIM_hide 0.000000 0.000000 sim/cockpit2/switches/beacon_on',
        'LIGHT_PARAM airplane_beacon_strobe 0 3 14 0.18 1',
        'ANIM_end',
        'ANIM_begin',
        'ANIM_hide 0.000000 0.000000 XFER/h145/equip/2nd_ldg_light',
        'LIGHT_PARAM airplane_landing_core 0 -1 2 1 1 1 2 3.5',
        'ANIM_end',
      ].join('\n')
    );
    expect(lights.map((light) => light.name)).toEqual([
      'airplane_nav_left_size',
      'airplane_beacon_strobe',
    ]);
    // What the battery hides stays hidden as geometry: only the lights are read switched on.
    expect(meshes).toHaveLength(0);
  });

  it('reads a keyframe table listed from its highest value down', () => {
    // Airbus A330-300 main gear (A330_main_gear.obj): the strut's keys run from pushed in to out.
    const strut = [
      'ANIM_begin',
      'ANIM_trans_begin sim/flightmodel2/gear/tire_vertical_deflection_mtr[1]',
      'ANIM_trans_key 0.69209999 0 0 0.69999995',
      'ANIM_trans_key 0 0 0 -0',
      'ANIM_trans_end',
      'TRIS 0 3',
      'ANIM_end',
    ];
    const out = corners(parseObj8(obj(strut)).meshes[0]?.positions);
    expect(out).toContainEqual([0, 0, 0]);
    const half = { strutCompression: [0, 0.346049995] };
    const pressed = corners(parseObj8(obj(strut), half).meshes[0]?.positions);
    expect(pressed[0]?.[2]).toBeCloseTo(0.35 + (out[0]?.[2] ?? 0), 4);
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

  describe('moving parts', () => {
    // A flap on a hinge set back from the wing, carried in turn by a gear leg that swings.
    const body = [
      'TRIS 0 3',
      'ANIM_begin',
      'ANIM_trans 0 2 0 0 2 0 0 0 none',
      'ANIM_rotate_begin 0 0 1 sim/flightmodel2/gear/deploy_ratio[0]',
      'ANIM_rotate_key 0 90',
      'ANIM_rotate_key 1 0',
      'ANIM_rotate_end',
      'TRIS 0 3',
      'ANIM_begin',
      'ANIM_trans 3 0 0 3 0 0 0 0 none',
      'ANIM_rotate 1 0 0 0 40 0 40 sim/flightmodel2/wing/flap1_deg[1]',
      'ANIM_trans 0 0 1 0 0 1 0 0 none',
      'TRIS 0 3',
      'LIGHT_NAMED landing 0 0 0',
      'ANIM_end',
      'ANIM_end',
    ];
    const moving = (dataref: string) => /deploy_ratio|flap1_deg/.test(dataref);
    const sorted = (positions: Float32Array | undefined) =>
      corners(positions)
        .map((corner) => corner.join(','))
        .sort();

    it('reads the same triangles in the same pose, the moving ones last and listed by part', () => {
      const still = parseObj8(obj(body));
      const model = parseObj8(obj(body), { moving });
      expect(still.parts).toEqual([]);
      expect(still.meshes[0]?.partRanges).toEqual([]);
      expect(sorted(model.meshes[0]?.positions)).toEqual(sorted(still.meshes[0]?.positions));
      expect(model.parts).toHaveLength(2);
      expect(model.meshes[0]?.partRanges).toEqual([
        { part: 0, start: 3, end: 6 },
        { part: 1, start: 6, end: 9 },
      ]);
      expect(model.lights[0]?.part).toBe(1);
    });

    it('carries each part by its chain: at rest where it was read, elsewhere as a fresh read', () => {
      const model = parseObj8(obj(body), { moving });
      for (const part of model.parts) {
        const atRest = chainMatrix(part.chain, restValue).toArray();
        atRest.forEach((value, i) => expect(value).toBeCloseTo(part.rest[i] ?? NaN, 6));
      }
      const values: Record<string, number> = {
        'sim/flightmodel2/gear/deploy_ratio[0]': 0.25,
        'sim/flightmodel2/wing/flap1_deg[1]': 30,
      };
      const posed = parseObj8(obj(body), { moving, values });
      const mesh = model.meshes[0];
      const carried: string[] = [];
      for (const { part, start, end } of mesh?.partRanges ?? []) {
        const { chain, rest } = model.parts[part] ?? { chain: [], rest: [] };
        const delta = chainMatrix(chain, (name) => values[name] ?? 0).multiply(
          chainMatrix([{ kind: 'fixed', matrix: rest }], restValue).invert()
        );
        for (let corner = start; corner < end; corner++) {
          const at = new Vector3().fromArray(mesh?.positions ?? [], corner * 3).applyMatrix4(delta);
          carried.push(
            at
              .toArray()
              .map((v) => Math.round(v * 1e4) / 1e4 || 0)
              .join(',')
          );
        }
      }
      const fresh = corners(posed.meshes[0]?.positions)
        .slice(3)
        .map((corner) => corner.map((v) => v || 0).join(','));
      expect(carried.sort()).toEqual(fresh.sort());
    });
  });
});
