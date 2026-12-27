import { describe, expect, it } from 'vitest';
import { testPack } from '../scenery/packFixture';
import {
  ADDON_SETUP_FLIGHT,
  ADDON_SETUP_NONE,
  launchSetupTarget,
  sceneryUnderSetup,
} from './launchChoice';
import type { AddonProfile, AddonSetup } from './types';

const profile: AddonProfile = {
  id: 'p1',
  name: 'Europe',
  updatedAt: 0,
  preferenceSetId: null,
  scenery: ['KJFK'],
  plugins: null,
  scripts: null,
  aircraft: null,
};
const flight: AddonSetup = { scenery: ['EGLL'], plugins: null, scripts: null, aircraft: null };

describe('launchSetupTarget', () => {
  it('resolves each choice, and nothing for a profile that is gone or a flight with no plan', () => {
    expect(launchSetupTarget(ADDON_SETUP_NONE, [profile], flight)).toBeNull();
    expect(launchSetupTarget(ADDON_SETUP_FLIGHT, [profile], flight)).toBe(flight);
    expect(launchSetupTarget(ADDON_SETUP_FLIGHT, [profile], null)).toBeNull();
    expect(launchSetupTarget('p1', [profile], null)).toBe('p1');
    expect(launchSetupTarget('deleted', [profile], null)).toBeNull();
  });
});

describe('sceneryUnderSetup', () => {
  const entries = [testPack('EGLL'), testPack('KJFK', { enabled: false })];
  it('shows the list as the setup will leave it', () => {
    expect(sceneryUnderSetup(entries, flight, []).map((e) => e.enabled)).toEqual([false, true]);
    expect(sceneryUnderSetup(entries, 'p1', [profile]).map((e) => e.enabled)).toEqual([
      true,
      false,
    ]);
    expect(sceneryUnderSetup(entries, null, [])).toBe(entries);
  });
});
