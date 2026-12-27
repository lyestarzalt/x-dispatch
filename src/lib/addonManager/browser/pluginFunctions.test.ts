import { describe, expect, it } from 'vitest';
import { groupByFunction, pluginFunction } from './pluginFunctions';

describe('pluginFunction', () => {
  it('files a well-known plugin whatever its version or punctuation', () => {
    expect(pluginFunction('FlyWithLua')).toBe('scripting');
    expect(pluginFunction('DataRefTool_v2.6.1')).toBe('developer');
    expect(pluginFunction('X-Camera')).toBe('camera');
    expect(pluginFunction('BetterPushback')).toBe('ground');
    expect(pluginFunction('xPilot')).toBe('online');
    expect(pluginFunction('SAM')).toBe('sceneryAnimation');
    expect(pluginFunction('openSAM')).toBe('sceneryAnimation');
  });

  it('files anything it does not know under other, and never by a partial match', () => {
    expect(pluginFunction('MyOwnPlugin')).toBe('other');
    expect(pluginFunction('Samples')).toBe('other');
  });
});

describe('groupByFunction', () => {
  it('makes one section per function in a fixed order, other last', () => {
    const plugins = ['Zed', 'AviTab', 'FlyWithLua', 'XPPython3'].map((folderName) => ({
      folderName,
    }));
    expect(groupByFunction(plugins).map((s) => [s.fn, s.plugins.map((p) => p.folderName)])).toEqual(
      [
        ['scripting', ['FlyWithLua', 'XPPython3']],
        ['cockpit', ['AviTab']],
        ['other', ['Zed']],
      ]
    );
  });
});
