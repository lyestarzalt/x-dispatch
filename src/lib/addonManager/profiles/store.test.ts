import { describe, expect, it } from 'vitest';
import { type InstallProfiles, renameInProfiles } from './store';

const setup = (scenery: string[] | null) => ({
  scenery,
  plugins: null,
  scripts: null,
  aircraft: null,
});

describe('renameInProfiles', () => {
  it('renames a pack in every profile that has it off, and in the setup kept from before', () => {
    const current: InstallProfiles = {
      profiles: [
        { ...setup(['LFMN', 'Ortho']), id: 'a', name: 'IFR', updatedAt: 1, preferenceSetId: null },
        { ...setup(['Ortho']), id: 'b', name: 'VFR', updatedAt: 2, preferenceSetId: null },
        { ...setup(null), id: 'c', name: 'Plugins only', updatedAt: 3, preferenceSetId: null },
      ],
      preferenceSets: [],
      previous: setup(['LFMN']),
      activeId: 'a',
    };
    const next = renameInProfiles(current, 'scenery', 'LFMN', 'LFMN Nice');
    expect(next.profiles.map((profile) => profile.scenery)).toEqual([
      ['LFMN Nice', 'Ortho'],
      ['Ortho'],
      null,
    ]);
    expect(next.previous?.scenery).toEqual(['LFMN Nice']);
    expect(next.activeId).toBe('a');
  });
});
