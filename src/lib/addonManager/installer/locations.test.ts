import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildMinimalLnk } from '@/lib/utils/buildLnkFixture';
import {
  LocationStore,
  canLink,
  describeLocations,
  isInLocation,
  isInsideOrSame,
  linkFolder,
  removeLink,
  resolvePlacement,
  validateLocation,
} from './locations';

vi.mock('@/lib/utils/logger', () => {
  const scope = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { default: { addon: scope } };
});

let root: string;
let xplane: string;
let customScenery: string;
let drive: string;

beforeEach(() => {
  // Real path: on macOS the temp folder is itself behind a link.
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xd-locations-')));
  xplane = path.join(root, 'X-Plane 12');
  customScenery = path.join(xplane, 'Custom Scenery');
  drive = path.join(root, 'D', 'Scenery');
  fs.mkdirSync(customScenery, { recursive: true });
  fs.mkdirSync(drive, { recursive: true });
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('validateLocation', () => {
  it('accepts a folder on another drive and returns its real path', async () => {
    expect(await validateLocation(xplane, drive, [])).toEqual({ ok: true, value: drive });
    // The link test leaves nothing behind on either side.
    expect(fs.readdirSync(drive)).toEqual([]);
    expect(fs.readdirSync(customScenery)).toEqual([]);
  });

  it('refuses a folder inside X-Plane, also when reached through a link', async () => {
    const inside = path.join(xplane, 'Aircraft');
    fs.mkdirSync(inside);
    expect(await validateLocation(xplane, inside, [])).toEqual({
      ok: false,
      error: 'LOCATION_INSIDE_XPLANE',
    });
    expect(await validateLocation(xplane, customScenery, [])).toEqual({
      ok: false,
      error: 'LOCATION_INSIDE_XPLANE',
    });
    const alias = path.join(root, 'alias');
    fs.symlinkSync(inside, alias, 'dir');
    expect(await validateLocation(xplane, alias, [])).toEqual({
      ok: false,
      error: 'LOCATION_INSIDE_XPLANE',
    });
  });

  it('refuses a folder that holds X-Plane', async () => {
    expect(await validateLocation(xplane, root, [])).toEqual({
      ok: false,
      error: 'LOCATION_CONTAINS_XPLANE',
    });
  });

  it('refuses the same folder twice, a file and a missing folder', async () => {
    expect(await validateLocation(xplane, drive, [{ id: 'a', path: drive }])).toEqual({
      ok: false,
      error: 'LOCATION_DUPLICATE',
    });
    const file = path.join(root, 'file.txt');
    fs.writeFileSync(file, 'x');
    expect(await validateLocation(xplane, file, [])).toEqual({
      ok: false,
      error: 'LOCATION_NOT_FOLDER',
    });
    expect(await validateLocation(xplane, path.join(root, 'nope'), [])).toEqual({
      ok: false,
      error: 'LOCATION_NOT_FOLDER',
    });
  });

  it('refuses a folder when a link to it cannot be made', async () => {
    vi.spyOn(fs.promises, 'symlink').mockRejectedValue(
      Object.assign(new Error('EPERM'), { code: 'EPERM' })
    );
    expect(await validateLocation(xplane, drive, [])).toEqual({
      ok: false,
      error: 'LOCATION_LINK_UNSUPPORTED',
    });
    vi.restoreAllMocks();
    expect(fs.readdirSync(drive)).toEqual([]);
  });
});

describe('links', () => {
  it('links a folder and removes the link without touching the folder', async () => {
    const pack = path.join(drive, 'KSEA');
    fs.mkdirSync(pack);
    fs.writeFileSync(path.join(pack, 'apt.dat'), 'apt');
    const link = path.join(customScenery, 'KSEA');

    await linkFolder(pack, link);
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(path.join(link, 'apt.dat'), 'utf8')).toBe('apt');

    await removeLink(link);
    expect(fs.existsSync(link)).toBe(false);
    expect(fs.readFileSync(path.join(pack, 'apt.dat'), 'utf8')).toBe('apt');
  });

  it('refuses to remove a real folder as if it were a link', async () => {
    const real = path.join(customScenery, 'Real');
    fs.mkdirSync(real);
    fs.writeFileSync(path.join(real, 'keep.txt'), 'keep');
    await expect(removeLink(real)).rejects.toThrow();
    expect(fs.existsSync(path.join(real, 'keep.txt'))).toBe(true);
  });

  it('says whether a link is possible', async () => {
    expect(await canLink(customScenery, drive)).toBe(true);
    expect(await canLink(customScenery, path.join(root, 'unplugged'))).toBe(false);
  });
});

describe('resolvePlacement', () => {
  const target = () => path.join(customScenery, 'KSEA');
  const location = () => ({ id: 'd', path: drive });

  it('installs in Custom Scenery when no location is chosen', async () => {
    expect(await resolvePlacement({ targetPath: target(), shortcuts: true })).toEqual({
      ok: true,
      value: { kind: 'direct', installPath: target() },
    });
  });

  it('puts a new pack in the chosen location with a link in Custom Scenery', async () => {
    expect(
      await resolvePlacement({ targetPath: target(), shortcuts: true, location: location() })
    ).toEqual({
      ok: true,
      value: { kind: 'location', installPath: path.join(drive, 'KSEA'), linkPath: target() },
    });
  });

  it('keeps a pack that is a real folder where it is, whatever location is chosen', async () => {
    fs.mkdirSync(target());
    expect(
      await resolvePlacement({ targetPath: target(), shortcuts: true, location: location() })
    ).toEqual({ ok: true, value: { kind: 'direct', installPath: target() } });
  });

  it('writes through an existing link to the folder it points to', async () => {
    const elsewhere = path.join(root, 'E', 'KSEA v1');
    fs.mkdirSync(elsewhere, { recursive: true });
    fs.symlinkSync(elsewhere, target(), 'dir');
    expect(
      await resolvePlacement({ targetPath: target(), shortcuts: true, location: location() })
    ).toEqual({ ok: true, value: { kind: 'linked', installPath: elsewhere } });
  });

  it('writes through a Windows shortcut to the folder it points to', async () => {
    const elsewhere = path.join(root, 'E', 'KSEA');
    fs.mkdirSync(elsewhere, { recursive: true });
    fs.writeFileSync(`${target()}.lnk`, buildMinimalLnk(elsewhere, 'ascii'));
    expect(
      await resolvePlacement({ targetPath: target(), shortcuts: true, location: location() })
    ).toEqual({ ok: true, value: { kind: 'linked', installPath: elsewhere } });
    // Shortcuts are a scenery matter only.
    expect(await resolvePlacement({ targetPath: target(), shortcuts: false })).toEqual({
      ok: true,
      value: { kind: 'direct', installPath: target() },
    });
  });

  it('ignores a shortcut that leads nowhere', async () => {
    fs.writeFileSync(`${target()}.lnk`, buildMinimalLnk(path.join(root, 'gone'), 'ascii'));
    expect(await resolvePlacement({ targetPath: target(), shortcuts: true })).toEqual({
      ok: true,
      value: { kind: 'direct', installPath: target() },
    });
  });

  it('stops at a link whose drive is not connected, and leaves the link', async () => {
    fs.symlinkSync(path.join(root, 'unplugged', 'KSEA'), target(), 'dir');
    expect(
      await resolvePlacement({ targetPath: target(), shortcuts: true, location: location() })
    ).toEqual({ ok: false, error: { code: 'LINK_TARGET_MISSING', path: target() } });
    expect(fs.lstatSync(target()).isSymbolicLink()).toBe(true);
  });

  it('stops when the location is gone or was removed from the list', async () => {
    const missing = { id: 'x', path: path.join(root, 'unplugged') };
    expect(
      await resolvePlacement({ targetPath: target(), shortcuts: true, location: missing })
    ).toEqual({ ok: false, error: { code: 'LOCATION_UNAVAILABLE', path: missing.path } });
    expect(
      await resolvePlacement({ targetPath: target(), shortcuts: true, location: null })
    ).toEqual({ ok: false, error: { code: 'LOCATION_UNAVAILABLE', path: '' } });
  });

  it('never merges into a folder of the same name already in the location', async () => {
    fs.mkdirSync(path.join(drive, 'KSEA'));
    expect(
      await resolvePlacement({ targetPath: target(), shortcuts: true, location: location() })
    ).toEqual({
      ok: false,
      error: { code: 'LOCATION_NAME_TAKEN', path: path.join(drive, 'KSEA') },
    });
  });
});

describe('isInLocation, isInsideOrSame', () => {
  it('is true only for a folder directly inside a location', () => {
    expect(isInLocation(path.join(drive, 'KSEA'), [drive])).toBe(true);
    expect(isInLocation(path.join(drive, 'Group', 'KSEA'), [drive])).toBe(false);
    expect(isInLocation(drive, [drive])).toBe(false);
    expect(isInLocation(path.join(root, 'E', 'KSEA'), [drive])).toBe(false);
    expect(isInLocation(path.join(drive, 'KSEA'), [])).toBe(false);
  });

  it('does not take a sibling with a longer name for a child', () => {
    expect(isInsideOrSame(xplane, path.join(xplane, 'Aircraft'))).toBe(true);
    expect(isInsideOrSame(xplane, xplane)).toBe(true);
    expect(isInsideOrSame(xplane, `${xplane} backup`)).toBe(false);
  });
});

describe('LocationStore', () => {
  it('keeps a list per X-Plane folder and survives an unreadable file', () => {
    const store = new LocationStore(root, xplane);
    expect(store.read()).toEqual([]);
    store.update((current) => [...current, { id: 'a', path: drive }]);
    expect(new LocationStore(root, xplane).read()).toEqual([{ id: 'a', path: drive }]);
    expect(new LocationStore(root, path.join(root, 'X-Plane 11')).read()).toEqual([]);

    fs.writeFileSync(path.join(root, 'addon_locations.json'), '{ broken');
    expect(new LocationStore(root, xplane).read()).toEqual([]);
  });

  it('reports a location whose drive is not connected as unavailable', async () => {
    const [here, gone] = await describeLocations([
      { id: 'a', path: drive },
      { id: 'b', path: path.join(root, 'unplugged') },
    ]);
    expect(here).toMatchObject({ available: true });
    expect(typeof here?.freeBytes).toBe('number');
    expect(gone).toMatchObject({ available: false, freeBytes: null });
  });
});
