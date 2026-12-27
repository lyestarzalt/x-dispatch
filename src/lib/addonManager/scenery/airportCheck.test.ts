import { describe, expect, it } from 'vitest';
import { airportSceneryWarnings } from './airportCheck';
import { testPack } from './packFixture';

describe('airportSceneryWarnings', () => {
  it('says nothing for an airport no pack declares, or one healthy pack', () => {
    expect(airportSceneryWarnings([testPack('A', { icaos: ['EGLL'] })], 'LFPG')).toEqual([]);
    expect(airportSceneryWarnings([testPack('A', { icaos: ['EGLL'] })], 'egll')).toEqual([]);
  });

  it('warns when every pack for the airport is off', () => {
    const entries = [testPack('EGLL', { icaos: ['EGLL'], enabled: false })];
    expect(airportSceneryWarnings(entries, 'EGLL')).toEqual([{ kind: 'ALL_OFF', packs: ['EGLL'] }]);
  });

  it('warns about the used pack missing libraries and about packs behind it', () => {
    const entries = [
      testPack('Old', { icaos: ['EGLL'], enabled: false }),
      testPack('New', { icaos: ['EGLL'], missingLibraries: ['opensceneryx'] }),
      testPack('Other', { icaos: ['EGLL'] }),
    ];
    expect(airportSceneryWarnings(entries, 'EGLL')).toEqual([
      { kind: 'MISSING_LIBRARIES', pack: 'New', libraries: ['opensceneryx'] },
      { kind: 'OVERRIDDEN', winner: 'New', others: ['Other'] },
    ]);
  });
});
