import { describe, expect, it } from 'vitest';
import { airportHoverHtml, courseFromAircraft, mayHaveMetar } from './airportHoverPopup';

describe('airportHoverHtml', () => {
  it('shows only the code and name when there is nothing to read out', () => {
    const html = airportHoverHtml({ icao: 'KMOD', name: 'Modesto City', lines: [] });
    expect(html).toContain('KMOD');
    expect(html).toContain('Modesto City');
    expect(html).not.toContain('border-t');
  });

  it('adds one row per readout and escapes what it is given', () => {
    const html = airportHoverHtml({
      icao: 'KMOD',
      name: 'A <b>field</b>',
      lines: [
        { label: 'QNH', value: '30.02 "Hg' },
        { label: 'From aircraft', value: '245°M 32 NM' },
      ],
    });
    expect(html).toContain('A &lt;b&gt;field&lt;/b&gt;');
    expect(html).toContain('30.02 &quot;Hg');
    expect(html.match(/justify-between/g)).toHaveLength(2);
  });
});

describe('courseFromAircraft', () => {
  it('is null without an aircraft', () => {
    expect(courseFromAircraft(null, { latitude: 37.6, longitude: -121 })).toBeNull();
  });

  it('gives the course to the airport and the distance', () => {
    // One degree of latitude due north is 60 NM.
    const leg = courseFromAircraft(
      { latitude: 37, longitude: -121 },
      { latitude: 38, longitude: -121 }
    );
    expect(leg?.course).toBeCloseTo(0, 5);
    expect(leg?.distanceNm).toBeCloseTo(60, 0);
  });
});

describe('mayHaveMetar', () => {
  it('takes four-letter codes only', () => {
    expect(mayHaveMetar('KMOD')).toBe(true);
    expect(mayHaveMetar('XLF00AW')).toBe(false);
    expect(mayHaveMetar('7S3')).toBe(false);
  });
});
