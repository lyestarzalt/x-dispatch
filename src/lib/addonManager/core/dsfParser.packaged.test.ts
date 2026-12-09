import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const PACKED = '/Applications/X-Dispatch.app/Contents/Resources/app.asar/node_modules/7zip-bin/7za';

const spawned = vi.hoisted(() => [] as string[]);

vi.mock('7zip-bin', () => ({ path7za: PACKED, default: { path7za: PACKED } }));
vi.mock('child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('child_process')>();
  const spawn = (bin: string) => {
    spawned.push(bin);
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      kill: () => true,
    });
    setImmediate(() => child.emit('error', new Error('ENOTDIR')));
    return child;
  };
  return { ...actual, spawn, default: { ...actual, spawn } };
});

const { readDsfDefinitions } = await import('./dsfParser');

let dir: string | undefined;
afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

describe('readDsfDefinitions in the packaged app', () => {
  // Breadcrumbs on X-DISPATCH-AJ: dozens of "spawn ...app.asar\node_modules\7zip-bin"
  // failures at startup, one per compressed tile, so their libraries went unchecked.
  it('runs 7-Zip from app.asar.unpacked, not from inside the archive', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-dsf-packed-'));
    const tile = path.join(dir, '+47-123.dsf');
    fs.writeFileSync(tile, Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]));

    await readDsfDefinitions(tile);

    expect(spawned).toEqual([PACKED.replace('app.asar/', 'app.asar.unpacked/')]);
  });
});
