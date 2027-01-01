import { describe, expect, it } from 'vitest';
import { migrateLaunchState, useLaunchStore } from './launchStore';

const migrate = (persisted: Record<string, unknown>, version: number) =>
  migrateLaunchState(persisted, version) as unknown as Record<string, unknown>;

describe('launch store migration', () => {
  it('v15 → v16 starts with no add-on part hidden and keeps the rest', () => {
    const state = migrate({ quickPictureSize: 'large', favorites: ['/a.acf'] }, 15);
    expect(state.previewHiddenParts).toEqual({});
    expect(state.quickPictureSize).toBe('large');
    expect(state.favorites).toEqual(['/a.acf']);
  });

  it('v17 → v18 keeps showing aircraft saved for an older X-Plane and keeps the rest', () => {
    const state = migrate({ showFavoritesOnly: true, favorites: ['Aircraft/a.acf'] }, 17);
    expect(state.hideOlderAircraft).toBe(false);
    expect(state.showFavoritesOnly).toBe(true);
    expect(state.favorites).toEqual(['Aircraft/a.acf']);
  });

  it('v16 → v17 starts with no add-on setup chosen and keeps the rest', () => {
    const state = migrate({ previewHiddenParts: { '/a.acf': { x: true } } }, 16);
    expect(state.addonSetup).toBe('none');
    expect(state.previewHiddenParts).toEqual({ '/a.acf': { x: true } });
  });

  it('keeps each part the pilot switched, per aircraft, and only those', () => {
    const { setPreviewPartHidden } = useLaunchStore.getState();
    setPreviewPartHidden('/Zibo/b738.acf', 'laminar/B738/airstairs_hide', false);
    setPreviewPartHidden('/Zibo/b738.acf', 'laminar/B738/hud_disable', false);
    setPreviewPartHidden('/UH60/uh60m.acf', 'uh60m/kill/gears', true);
    setPreviewPartHidden('/Zibo/b738.acf', 'laminar/B738/hud_disable', true);
    expect(useLaunchStore.getState().previewHiddenParts).toEqual({
      '/Zibo/b738.acf': {
        'laminar/B738/airstairs_hide': false,
        'laminar/B738/hud_disable': true,
      },
      '/UH60/uh60m.acf': { 'uh60m/kill/gears': true },
    });
  });
});
