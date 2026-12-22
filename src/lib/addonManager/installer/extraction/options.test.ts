import { afterEach, describe, expect, it } from 'vitest';
import { resolveEntryTarget } from './options';

const original = Object.getOwnPropertyDescriptor(process, 'platform')!;
const onPlatform = (platform: NodeJS.Platform) =>
  Object.defineProperty(process, 'platform', { value: platform });

describe('resolveEntryTarget with names Windows refuses', () => {
  afterEach(() => Object.defineProperty(process, 'platform', original));

  // X-DISPATCH-BK: an A380 livery folder "03-Qantas < 2016". Windows refuses the
  // name, mkdir threw, and the install died with an uncaught error in main.
  it('replaces the characters Windows refuses with an underscore', () => {
    onPlatform('win32');
    expect(resolveEntryTarget('A380-842/liveries/03-Qantas < 2016/objects/fuselage.png', {})).toBe(
      'A380-842/liveries/03-Qantas _ 2016/objects/fuselage.png'
    );
    expect(resolveEntryTarget('pack/a:b|c?d*e"f>g.txt', {})).toBe('pack/a_b_c_d_e_f_g.txt');
  });

  it('replaces control characters, which Windows refuses as well', () => {
    onPlatform('win32');
    expect(resolveEntryTarget('pack/bad\u0001name.txt', {})).toBe('pack/bad_name.txt');
  });

  it('applies the same names inside the add-on folder as at the top', () => {
    onPlatform('win32');
    expect(
      resolveEntryTarget('Archive/A380/liveries/Qantas <2016/a.png', { internalRoot: 'Archive/' })
    ).toBe('A380/liveries/Qantas _2016/a.png');
  });

  it('keeps names as they are on macOS and Linux, where they are allowed', () => {
    onPlatform('darwin');
    expect(resolveEntryTarget('A380/liveries/03-Qantas < 2016/a.png', {})).toBe(
      'A380/liveries/03-Qantas < 2016/a.png'
    );
    onPlatform('linux');
    expect(resolveEntryTarget('pack/a:b.txt', {})).toBe('pack/a:b.txt');
  });

  it('still refuses a path that climbs out of the add-on, whatever the platform', () => {
    onPlatform('win32');
    expect(resolveEntryTarget('pack/../../evil.dll', {})).toBeNull();
    expect(resolveEntryTarget('C:/Windows/evil.dll', {})).toBeNull();
  });
});
