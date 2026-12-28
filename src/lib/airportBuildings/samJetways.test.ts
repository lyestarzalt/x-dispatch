import { describe, expect, it } from 'vitest';
import { SAM_UNLISTED, parseSamJetways, samPose, sharedSamPark } from './samJetways';

// One entry as SAM writes it and one as openSAM does, with the attributes openSAM's reader takes.
const SAM_XML = `<?xml version="1.0" encoding="UTF-8"?>
<scenery name="EDDK">
  <jetways>
    <jetway name="B10" latitude="50.878365" longitude="7.122390" heading="-128.5" height="4.6"
      wheelPos="9.3" cabinPos="16.7" cabinLength="2.8" minRot1="-85" maxRot1="5"
      initialRot1="-40.2" initialRot2="-22" initialRot3="-1.5" initialExtent="3.25" />
    <jetway name="no place" initialRot1="10" />
  </jetways>
</scenery>`;
const OPENSAM_XML = `<scenery name="EDDK"><jetways>
  <jetway name="B12" model_id="local_1" latitude="50.878100" longitude="7.122000" heading="231.5"
    initial_rot1="-35" initial_rot2="-18" initial_rot3="0" initial_extent="2" door="0"/>
</jetways></scenery>`;

describe('parseSamJetways', () => {
  it('reads where each jet bridge stands and how it is parked', () => {
    expect(parseSamJetways(SAM_XML)).toEqual([
      {
        latitude: 50.878365,
        longitude: 7.12239,
        heading: 231.5,
        rotate1: -40.2,
        rotate2: -22,
        rotate3: -1.5,
        extent: 3.25,
      },
    ]);
  });

  it('reads the newer file the same way', () => {
    const [jetway] = parseSamJetways(OPENSAM_XML);
    expect(jetway?.rotate1).toBe(-35);
    expect(jetway?.rotate2).toBe(-18);
    expect(jetway?.extent).toBe(2);
    expect(jetway?.heading).toBe(231.5);
  });
});

describe('samPose', () => {
  const own = [
    'ANIM_rotate_begin 0 1 0 sim/graphics/animation/whatever',
    'ANIM_rotate_begin 0 1 0 sam/jetway/rotate1',
    'ANIM_trans_begin sam/jetway/extent',
    'ANIM_rotate_begin 1 0 0 sam/jetway/wheelrotatec',
  ].join('\n');
  const library =
    'ANIM_rotate_begin 0 1 0 sam/jetway/15/rotate2\nANIM_trans_begin sam/jetway/15/extent';
  const park = { rotate1: -40, rotate2: -20, rotate3: 0, extent: 3 };

  it("sets the datarefs an object names to its pack's entry", () => {
    expect(samPose(own, park)).toEqual({ 'sam/jetway/rotate1': -40, 'sam/jetway/extent': 3 });
    expect(samPose(library, park)).toEqual({
      'sam/jetway/15/rotate2': -20,
      'sam/jetway/15/extent': 3,
    });
  });

  it('parks an unlisted library model as openSAM does, and leaves any other at rest', () => {
    expect(samPose(library, null)).toEqual({
      'sam/jetway/15/rotate2': SAM_UNLISTED.rotate2,
      'sam/jetway/15/extent': SAM_UNLISTED.extent,
    });
    expect(samPose(own, null)).toEqual({});
  });

  it('is empty for an object SAM does not move', () => {
    expect(samPose('ANIM_rotate_begin 0 1 0 sim/flightmodel2/gear/deploy_ratio[0]', park)).toEqual(
      {}
    );
  });
});

describe('sharedSamPark', () => {
  it('rounds to five degrees and half a metre', () => {
    expect(sharedSamPark({ rotate1: -40.2, rotate2: -22, rotate3: -1.5, extent: 3.25 })).toEqual({
      rotate1: -40,
      rotate2: -20,
      rotate3: -0,
      extent: 3.5,
    });
  });
});
