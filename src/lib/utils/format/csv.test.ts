import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

describe('toCsv', () => {
  it('writes one line per row', () => {
    expect(
      toCsv([
        ['Name', 'On', 'Airports'],
        ['LFMN Nice', true, 1],
      ])
    ).toBe('Name,On,Airports\r\nLFMN Nice,true,1\r\n');
  });

  it('quotes a field with a comma, a quote or a line break', () => {
    expect(toCsv([['Berlin, Frankfurt', 'the "old" pack', 'two\nlines']])).toBe(
      '"Berlin, Frankfurt","the ""old"" pack","two\nlines"\r\n'
    );
  });
});
