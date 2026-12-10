import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Vite leaves some modules out of the main bundle; the packaged app can only load
 * them if the forge hook copies them into its node_modules. 2.9.0 shipped with
 * node-unrar-js bundled as its browser build and node-7z copied without its
 * dependencies, so every drop of a .rar or .7z failed. This keeps the two lists
 * in step.
 */
function quotedNames(source: string, start: string): string[] {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`Marker not found: ${start}`);
  const block = source.slice(from, source.indexOf('];', from));
  return [...block.matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
}

describe('externals shipped with the packaged app', () => {
  const root = path.resolve(__dirname, '../../..');
  const vite = fs.readFileSync(path.join(root, 'vite.base.config.mts'), 'utf8');
  const forge = fs.readFileSync(path.join(root, 'forge.config.ts'), 'utf8');

  it('copies every external module into the package', () => {
    const external = quotedNames(vite, 'export const external = [');
    const copied = quotedNames(forge, 'const requiredPackages = [');
    for (const name of external) {
      expect(copied, `${name} is external but not copied by forge.config.ts`).toContain(name);
    }
  });

  // bufferutil 4.2.0's prebuilt binary killed 2.24.0 with SIGILL on a CPU without
  // the instructions it was built for (X-DISPATCH-AV), the moment X-Plane's
  // WebSocket sent data. ws masks frames in JavaScript and checks UTF-8 with
  // Node's own buffer.isUtf8 when these are absent; on a localhost socket the
  // native speed-up is worth nothing.
  it('ships no native WebSocket add-on', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
    };
    const declared = { ...pkg.dependencies, ...pkg.optionalDependencies };
    const external = quotedNames(vite, 'export const external = [');
    const copied = quotedNames(forge, 'const requiredPackages = [');
    for (const name of ['bufferutil', 'utf-8-validate']) {
      expect(declared, `${name} in package.json`).not.toHaveProperty(name);
      expect(external, `${name} in vite externals`).not.toContain(name);
      expect(copied, `${name} copied by forge.config.ts`).not.toContain(name);
    }
  });

  it('keeps the archive engines external', () => {
    const external = quotedNames(vite, 'export const external = [');
    expect(external).toEqual(expect.arrayContaining(['7zip-bin', 'node-7z', 'node-unrar-js']));
  });
});
