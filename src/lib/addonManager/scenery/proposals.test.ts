import { describe, expect, it } from 'vitest';
import { SceneryPriority } from '../core/types';
import { testPack } from './packFixture';
import { applyProposal, orderProposals } from './proposals';

const airport = (name: string) => testPack(name, { priority: SceneryPriority.Airport });
const overlay = (name: string) => testPack(name, { priority: SceneryPriority.Overlay });
const mesh = (name: string) => testPack(name, { priority: SceneryPriority.Mesh });
const names = (entries: { folderName: string }[]) => entries.map((entry) => entry.folderName);

describe('orderProposals by tier', () => {
  it('finds nothing in a list already in tier order', () => {
    expect(orderProposals([airport('A'), airport('B'), overlay('O'), mesh('M')])).toEqual([]);
  });

  it('proposes the one airport under a mesh, and leaves the rest alone', () => {
    const entries = [airport('A'), overlay('O'), mesh('M'), airport('LFMN')];
    expect(orderProposals(entries)).toEqual([
      { folderName: 'LFMN', reason: 'TIER', from: 3, to: 1 },
    ]);
  });

  it('proposes the one mesh above the airports to go below them', () => {
    const entries = [mesh('M'), airport('A'), airport('B'), overlay('O')];
    const proposals = orderProposals(entries);
    expect(proposals).toEqual([{ folderName: 'M', reason: 'TIER', from: 0, to: 3 }]);
    expect(names(applyProposal(entries, proposals[0]!))).toEqual(['A', 'B', 'O', 'M']);
  });

  it('judges a pack by the tier the pilot filed it under', () => {
    const entries = [airport('A'), mesh('M'), airport('Filed as mesh')];
    const priorityOf = (entry: { folderName: string; priority: SceneryPriority }) =>
      entry.folderName === 'Filed as mesh' ? SceneryPriority.Mesh : entry.priority;
    expect(orderProposals(entries, priorityOf)).toEqual([]);
  });

  it('leaves the list in tier order once every proposal is taken in turn', () => {
    let entries = [mesh('M1'), overlay('O1'), airport('A1'), mesh('M2'), airport('A2')];
    for (let guard = 0; guard < 10; guard++) {
      const [next] = orderProposals(entries);
      if (!next) break;
      entries = applyProposal(entries, next);
    }
    expect(orderProposals(entries)).toEqual([]);
    const tiers = entries.map((entry) => entry.priority);
    expect(tiers).toEqual([...tiers].sort((a, b) => a - b));
  });
});

describe("orderProposals by a maker's rule", () => {
  it('puts AutoOrtho overlays above the imagery packs', () => {
    const entries = [mesh('z_ao_eur'), mesh('z_ao_na'), overlay('yAutoOrtho_Overlays')];
    const proposals = orderProposals(entries, () => SceneryPriority.Mesh);
    expect(proposals).toEqual([
      {
        folderName: 'yAutoOrtho_Overlays',
        reason: 'AUTOORTHO_OVERLAYS',
        from: 2,
        to: 0,
        above: 'z_ao_eur',
      },
    ]);
    expect(names(applyProposal(entries, proposals[0]!))).toEqual([
      'yAutoOrtho_Overlays',
      'z_ao_eur',
      'z_ao_na',
    ]);
  });

  it('puts an imagery pack above z_autoortho', () => {
    const entries = [mesh('z_ao_eur'), mesh('z_autoortho'), mesh('z_ao_na')];
    expect(orderProposals(entries)).toEqual([
      { folderName: 'z_ao_na', reason: 'AUTOORTHO_BASE', from: 2, to: 1, above: 'z_autoortho' },
    ]);
  });

  it('puts simHeaven X-World layers of one region in the order of their numbers', () => {
    const entries = [
      overlay('simHeaven_X-World_Europe-2-regions'),
      overlay('simHeaven_X-World_Europe-8-network'),
      overlay('simHeaven_X-World_Europe-1-vfr'),
      overlay('simHeaven_X-World_America-1-vfr'),
    ];
    expect(orderProposals(entries)).toEqual([
      {
        folderName: 'simHeaven_X-World_Europe-1-vfr',
        reason: 'XWORLD_LAYERS',
        from: 2,
        to: 0,
        above: 'simHeaven_X-World_Europe-2-regions',
      },
    ]);
  });
});

describe('applyProposal', () => {
  it('does nothing when the list changed under it', () => {
    const entries = [airport('A'), mesh('M')];
    expect(applyProposal(entries, { folderName: 'M', reason: 'TIER', from: 0, to: 1 })).toBe(
      entries
    );
  });
});
