import { describe, expect, it } from 'vitest';
import { type PictureSubject, pictureFileName, pictureText } from './pictureFile';
import { addPngText, crc32, readPngText } from './pngText';

// The smallest PNG there is: one transparent pixel.
const ONE_PIXEL = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  ),
  (c) => c.charCodeAt(0)
);

const KLM: PictureSubject = {
  aircraftCode: 'B738',
  aircraftName: 'Boeing 737-800',
  livery: 'KLM',
  takenAt: new Date(2026, 11, 18, 7, 15, 30),
  start: { airport: 'EHAM', name: 'D7', latitude: 52.308613, longitude: 4.763889, heading: 87 },
  traced: true,
};

describe('crc32', () => {
  it('gives the checksum every zlib gives for "IEND"', () => {
    expect(crc32(new TextEncoder().encode('IEND'))).toBe(0xae426082);
  });
});

describe('addPngText', () => {
  it('adds text a reader finds again, and leaves the picture itself as it was', () => {
    const out = addPngText(ONE_PIXEL, { Title: 'B738, KLM', Position: 'Gate Ä 12', Airport: '' });
    expect(readPngText(out)).toEqual({ Title: 'B738, KLM', Position: 'Gate Ä 12' });
    // The header first, the rest after the added text, byte for byte.
    expect([...out.subarray(0, 33)]).toEqual([...ONE_PIXEL.subarray(0, 33)]);
    expect([...out.subarray(out.length - (ONE_PIXEL.length - 33))]).toEqual([
      ...ONE_PIXEL.subarray(33),
    ]);
  });

  it('gives back what is not a PNG untouched', () => {
    const notPng = Uint8Array.from([1, 2, 3]);
    expect(addPngText(notPng, { Title: 'x' })).toBe(notPng);
  });
});

describe('pictureFileName', () => {
  it('names the type, the livery and the second it was taken', () => {
    expect(pictureFileName(KLM)).toBe('B738_KLM_2026-12-18_071530.png');
  });

  it('keeps only what every file system takes, and falls back on the name', () => {
    expect(
      pictureFileName({
        ...KLM,
        aircraftCode: '',
        aircraftName: 'H145 / T2',
        livery: 'HB-ZQG: Rega?',
      })
    ).toBe('H145-T2_HB-ZQG-Rega_2026-12-18_071530.png');
  });
});

describe('pictureText', () => {
  it('says where the aircraft stood', () => {
    const text = pictureText(KLM);
    expect(text.Airport).toBe('EHAM');
    expect(text.Position).toBe('D7');
    expect(text.Latitude).toBe('52.308613');
    expect(text.Longitude).toBe('4.763889');
    expect(text.Render).toBe('ray traced');
  });

  it('leaves the place empty when no start is chosen', () => {
    expect(pictureText({ ...KLM, start: undefined }).Latitude).toBe('');
  });
});
