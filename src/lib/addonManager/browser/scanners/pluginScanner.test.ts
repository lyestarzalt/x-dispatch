import { describe, expect, it } from 'vitest';
import { isMissingForSystem, pluginPlatforms } from './pluginScanner';

describe('pluginPlatforms', () => {
  it('reads a folder per system', () => {
    expect(pluginPlatforms(['lin_x64/FlyWithLua.xpl', 'win_x64/FlyWithLua.xpl'])).toEqual([
      'win',
      'lin',
    ]);
  });

  it('reads a file per system, disabled or not', () => {
    expect(pluginPlatforms(['64/mac.xpl', '64\\win.xfmp'])).toEqual(['win', 'mac']);
  });

  it('gives nothing for a layout that names no system', () => {
    expect(pluginPlatforms(['plugin.xpl'])).toEqual([]);
  });
});

describe('isMissingForSystem', () => {
  it('is true only when the plugin names systems and this one is not among them', () => {
    expect(isMissingForSystem(['win', 'lin'], 'darwin')).toBe(true);
    expect(isMissingForSystem(['win', 'mac'], 'darwin')).toBe(false);
    expect(isMissingForSystem([], 'darwin')).toBe(false);
    expect(isMissingForSystem(['win'], 'freebsd')).toBe(false);
  });
});
