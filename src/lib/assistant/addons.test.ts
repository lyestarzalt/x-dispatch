import { describe, expect, it } from 'vitest';
import type { AddonProfile, ProfilesState } from '@/lib/addonManager/profiles/types';
import {
  type AddonRow,
  addonAnswer,
  applyAnswer,
  findSetup,
  sceneryWarningAnswer,
  setupsAnswer,
} from './addons';

const ROWS: AddonRow[] = [
  { name: 'EGLL Heathrow by Orbx', enabled: true },
  { name: 'EHAM Amsterdam', enabled: false },
  { name: 'Orbx Global Mesh', enabled: true },
];

describe('addonAnswer', () => {
  it('counts everything and lists up to the limit', () => {
    const answer = addonAnswer('scenery', ROWS, { limit: 2 });
    expect(answer).toMatchObject({ installed: 3, enabled: 2, matching: 3, not_shown: 1 });
    expect(answer.addons.map((row) => row.name)).toEqual([
      'EGLL Heathrow by Orbx',
      'EHAM Amsterdam',
    ]);
  });

  it('filters by search text and by state', () => {
    expect(addonAnswer('scenery', ROWS, { search: 'orbx' }).matching).toBe(2);
    const off = addonAnswer('scenery', ROWS, { state: 'disabled' });
    expect(off.addons).toEqual([{ name: 'EHAM Amsterdam', enabled: false }]);
    expect(off).not.toHaveProperty('not_shown');
  });
});

describe('sceneryWarningAnswer', () => {
  it('says what is wrong in plain words and names the packs', () => {
    const answer = sceneryWarningAnswer('EGLL', [
      { kind: 'ALL_OFF', packs: ['EGLL Heathrow by Orbx'] },
      { kind: 'OVERRIDDEN', winner: 'A', others: ['B'] },
    ]);
    expect(answer.problems[0]).toMatchObject({ packs: ['EGLL Heathrow by Orbx'] });
    expect(answer.problems[1]).toMatchObject({ used: 'A', ignored: ['B'] });
    expect(sceneryWarningAnswer('EHAM', [])).toEqual({ airport: 'EHAM', problems: [] });
  });
});

const profile = (id: string, name: string, patch: Partial<AddonProfile> = {}): AddonProfile => ({
  id,
  name,
  updatedAt: 0,
  preferenceSetId: null,
  scenery: [],
  plugins: null,
  scripts: null,
  aircraft: null,
  ...patch,
});
const STATE: ProfilesState = {
  profiles: [profile('1', 'VFR Alps'), profile('2', 'Airliner', { plugins: [] })],
  preferenceSets: [],
  hasPrevious: true,
  activeProfileId: '2',
};

describe('saved setups', () => {
  it('lists each with what it covers and which is in use', () => {
    expect(setupsAnswer(STATE)).toEqual({
      setups: [
        { name: 'VFR Alps', covers: ['scenery'], in_use: false },
        { name: 'Airliner', covers: ['scenery', 'plugins'], in_use: true },
      ],
      previous_setup_kept: true,
    });
  });

  it('finds one by name whatever the case, and names the choices otherwise', () => {
    expect(findSetup(STATE, ' vfr alps ')).toMatchObject({ id: '1' });
    expect(findSetup(STATE, 'IFR')).toContain('VFR Alps, Airliner');
    expect(findSetup({ ...STATE, profiles: [] }, 'IFR')).toContain('No add-on setup is saved');
  });

  it('reports what an apply switched and what it could not', () => {
    const answer = applyAnswer({
      changed: { scenery: 4, plugins: 1, scripts: 0, aircraft: 0 },
      locked: ['Zibo'],
      failed: [],
      preferences: 'none',
      simRunning: true,
    });
    expect(answer.switched.scenery).toBe(4);
    expect(answer.left_alone_because_locked).toEqual(['Zibo']);
    expect(answer).not.toHaveProperty('could_not_switch');
    expect(answer.note).toContain('next start');
  });
});
