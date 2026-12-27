import { describe, expect, it } from 'vitest';
import { libraryIdentifiers } from './libraryList';
import { testPack } from './packFixture';

function library(name: string, exports: string[], enabled = true) {
  const pack = testPack(name, { enabled });
  pack.classification.libraryExports = exports;
  return pack;
}

describe('libraryIdentifiers', () => {
  it('lists each identifier once, with every pack that exports it', () => {
    const list = libraryIdentifiers([
      library('OpenSceneryX', ['opensceneryx']),
      library('RuScenery', ['ruscenery', 'opensceneryx'], false),
      testPack('An airport'),
    ]);
    expect(list).toEqual([
      {
        identifier: 'opensceneryx',
        packs: [
          { folderName: 'OpenSceneryX', enabled: true },
          { folderName: 'RuScenery', enabled: false },
        ],
        allOff: false,
      },
      {
        identifier: 'ruscenery',
        packs: [{ folderName: 'RuScenery', enabled: false }],
        allOff: true,
      },
    ]);
  });
});
