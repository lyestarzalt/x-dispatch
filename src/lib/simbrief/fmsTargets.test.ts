import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/ofp-v2.json';
import { resolveFmsTargets } from './fmsTargets';
import { slimOfp } from './ofp';

const ofp = slimOfp(fixture);
const target = (formatKey: string, label: string) => ({
  id: label,
  formatKey,
  label,
  folderPath: `/sim/${label}`,
});

describe('resolveFmsTargets', () => {
  it('matches a target to the file this OFP has for its format', () => {
    const [xp12] = resolveFmsTargets(ofp, [target('xpe', 'X-Plane 12')]);
    expect(xp12).toMatchObject({ label: 'X-Plane 12', folderPath: '/sim/X-Plane 12' });
    expect(xp12!.url.startsWith('https://')).toBe(true);
    expect(xp12!.filename.length).toBeGreaterThan(4);
  });

  it('drops a target whose format the OFP does not carry', () => {
    expect(resolveFmsTargets(ofp, [target('nope', 'Unknown')])).toEqual([]);
    expect(resolveFmsTargets(ofp, [])).toEqual([]);
  });
});
