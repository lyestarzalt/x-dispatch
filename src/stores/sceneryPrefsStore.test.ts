import { beforeEach, describe, expect, it } from 'vitest';
import { SceneryPriority } from '@/lib/addonManager/core/types';
import {
  migrateSceneryPrefs,
  renamePackInPrefs,
  sceneryPrefsFor,
  useSceneryPrefsStore,
} from './sceneryPrefsStore';

const XP = '/sims/X-Plane 12';

beforeEach(() => {
  useSceneryPrefsStore.setState({ byXPlanePath: {} });
});

describe('sceneryPrefsStore', () => {
  it('keeps tier overrides per X-Plane folder and clears them with null', () => {
    const store = useSceneryPrefsStore.getState();
    store.setCategoryOverride(XP, 'Odd', SceneryPriority.Library);
    store.setCategoryOverride('/other', 'Odd', SceneryPriority.Mesh);
    expect(sceneryPrefsFor(useSceneryPrefsStore.getState(), XP).categoryOverrides).toEqual({
      Odd: SceneryPriority.Library,
    });
    store.setCategoryOverride(XP, 'Odd', null);
    expect(sceneryPrefsFor(useSceneryPrefsStore.getState(), XP).categoryOverrides).toEqual({});
    expect(sceneryPrefsFor(useSceneryPrefsStore.getState(), null)).toEqual({
      categoryOverrides: {},
      customGroups: [],
      installLocationId: null,
    });
  });

  it('remembers where scenery was last installed, per X-Plane folder', () => {
    useSceneryPrefsStore.getState().setInstallLocation(XP, 'drive-d');
    expect(sceneryPrefsFor(useSceneryPrefsStore.getState(), XP).installLocationId).toBe('drive-d');
    expect(sceneryPrefsFor(useSceneryPrefsStore.getState(), '/other').installLocationId).toBeNull();
    useSceneryPrefsStore.getState().setInstallLocation(XP, null);
    expect(sceneryPrefsFor(useSceneryPrefsStore.getState(), XP).installLocationId).toBeNull();
  });

  it('migrates v1 prefs: overrides and groups kept, no install location yet', () => {
    const groups = [{ id: 'g', name: 'Mine', members: ['A'] }];
    const v1 = {
      byXPlanePath: {
        [XP]: { categoryOverrides: { Odd: SceneryPriority.Library }, customGroups: groups },
      },
    };
    expect(migrateSceneryPrefs(v1, 1)).toEqual({
      byXPlanePath: {
        [XP]: {
          categoryOverrides: { Odd: SceneryPriority.Library },
          customGroups: groups,
          installLocationId: null,
        },
      },
    });
    expect(migrateSceneryPrefs(undefined, 0)).toEqual({ byXPlanePath: {} });
  });

  it('adds, edits and removes custom groups', () => {
    const store = useSceneryPrefsStore.getState();
    const id = store.addCustomGroup(XP, { name: 'Mine', members: ['A'] });
    store.updateCustomGroup(XP, id, { rule: { mode: 'prefix', pattern: 'Orbx' } });
    let groups = sceneryPrefsFor(useSceneryPrefsStore.getState(), XP).customGroups;
    expect(groups).toEqual([
      { id, name: 'Mine', members: ['A'], rule: { mode: 'prefix', pattern: 'Orbx' } },
    ]);
    store.removeCustomGroup(XP, id);
    groups = sceneryPrefsFor(useSceneryPrefsStore.getState(), XP).customGroups;
    expect(groups).toEqual([]);
  });
});

describe('renamePackInPrefs', () => {
  it('moves the tier and the group membership to the new name, and nothing else', () => {
    const prefs = {
      categoryOverrides: { Old: SceneryPriority.Library, Other: SceneryPriority.Mesh },
      customGroups: [
        { id: 'a', name: 'Mine', members: ['Old', 'Other'] },
        { id: 'b', name: 'Theirs', members: ['Other'] },
      ],
      installLocationId: 'drive-d',
    };
    const renamed = renamePackInPrefs(prefs, 'Old', 'New');
    expect(renamed.categoryOverrides).toEqual({
      New: SceneryPriority.Library,
      Other: SceneryPriority.Mesh,
    });
    expect(renamed.customGroups[0]?.members).toEqual(['New', 'Other']);
    expect(renamed.customGroups[1]).toBe(prefs.customGroups[1]);
    expect(renamed.installLocationId).toBe('drive-d');
  });
});
