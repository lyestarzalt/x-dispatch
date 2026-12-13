import { describe, expect, it } from 'vitest';
import { SUGGESTED_COMPANION_APPS, resolveSuggestedPath } from './suggested';

// XPME's own package (4.9.2, electron-builder) installs as "XPlane Map Enhancement":
// /opt/XPlane Map Enhancement/xplane-map-enhancement in the .deb. Every suggestion up
// to 2.24 spelled it differently, so launches of saved entries said the file was missing.
describe('resolveSuggestedPath', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\pilot\\AppData\\Local', HOME: '/Users/pilot' };
  const onDisk =
    (...paths: string[]) =>
    (p: string) =>
      paths.includes(p);

  it('moves the old Windows suggestion to a per-user install', () => {
    const real =
      'C:\\Users\\pilot\\AppData\\Local\\Programs\\XPlane Map Enhancement\\XPlane Map Enhancement.exe';
    expect(
      resolveSuggestedPath(
        'C:\\Program Files\\XPlaneMapEnhancement\\XplaneMapEnhancement.exe',
        'win32',
        { env, exists: onDisk(real) }
      )
    ).toBe(real);
  });

  it('moves the hyphenated Windows suggestion to a per-machine install', () => {
    const real = 'C:\\Program Files\\XPlane Map Enhancement\\XPlane Map Enhancement.exe';
    expect(
      resolveSuggestedPath(
        'C:\\Program Files\\X-Plane Map Enhancement\\X-Plane Map Enhancement.exe',
        'win32',
        { env, exists: onDisk(real) }
      )
    ).toBe(real);
  });

  it('moves the old macOS suggestion to the real bundle', () => {
    expect(
      resolveSuggestedPath('/Applications/X-Plane Map Enhancement.app', 'darwin', {
        env,
        exists: onDisk('/Applications/XPlane Map Enhancement.app'),
      })
    ).toBe('/Applications/XPlane Map Enhancement.app');
  });

  it('finds a bundle in the home Applications folder', () => {
    const real = '/Users/pilot/Applications/XPlane Map Enhancement.app';
    expect(
      resolveSuggestedPath('/Applications/XPlane Map Enhancement.app', 'darwin', {
        env,
        exists: onDisk(real),
      })
    ).toBe(real);
  });

  it('moves the old Linux suggestion to the .deb install', () => {
    const real = '/opt/XPlane Map Enhancement/xplane-map-enhancement';
    expect(
      resolveSuggestedPath('/opt/XPlaneMapEnhancement/xplane-map-enhancement', 'linux', {
        env,
        exists: onDisk(real),
      })
    ).toBe(real);
  });

  it('keeps a suggested path that exists', () => {
    const old = 'C:\\Program Files\\XPlaneMapEnhancement\\XplaneMapEnhancement.exe';
    expect(resolveSuggestedPath(old, 'win32', { env, exists: onDisk(old) })).toBe(old);
  });

  it('keeps a path the pilot chose', () => {
    const own = 'E:\\Tools\\XPME\\XPlane Map Enhancement.exe';
    const real = 'C:\\Program Files\\XPlane Map Enhancement\\XPlane Map Enhancement.exe';
    expect(resolveSuggestedPath(own, 'win32', { env, exists: onDisk(real) })).toBe(own);
  });

  it('keeps the suggested path when XPME is not installed', () => {
    const old = '/Applications/X-Plane Map Enhancement.app';
    expect(resolveSuggestedPath(old, 'darwin', { env, exists: onDisk() })).toBe(old);
  });
});

describe('SUGGESTED_COMPANION_APPS', () => {
  it('exports a non-empty array', () => {
    expect(SUGGESTED_COMPANION_APPS.length).toBeGreaterThan(0);
  });

  it('includes XPME with --start-service and a mount-friendly delay', () => {
    const xpme = SUGGESTED_COMPANION_APPS.find((s) => s.id === 'xpme');
    expect(xpme).toBeDefined();
    expect(xpme!.args).toBe('--start-service');
    expect(xpme!.delayBeforeXPlaneSec).toBeGreaterThanOrEqual(5);
    expect(xpme!.pathHints.win32).toBeTruthy();
    expect(xpme!.pathHints.darwin).toBeTruthy();
    expect(xpme!.pathHints.linux).toBeTruthy();
  });

  it('has unique ids', () => {
    const ids = SUGGESTED_COMPANION_APPS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
