import { describe, expect, it } from 'vitest';
import { ASSISTANT_TOOLS, findTool } from './tools';

const parse = (name: string, args: unknown) => findTool(name)!.schema.safeParse(args);

describe('assistant tools', () => {
  it('offers no tool that deletes, reads files, changes settings or runs sim commands', () => {
    const names = ASSISTANT_TOOLS.map((t) => t.name);
    for (const name of names) {
      expect(name).not.toMatch(/delete|remove|install|file|path|command|dataref|setting|fetch|url/);
    }
  });

  it('takes no path, URL or free-form field in any tool', () => {
    for (const tool of ASSISTANT_TOOLS) {
      for (const key of Object.keys(tool.schema.shape)) {
        expect(key).not.toMatch(/path|url|file|dir|command|script|dataref/i);
      }
    }
  });

  it('drops fields a tool does not declare', () => {
    const parsed = parse('open_airport', { icao: 'KJFK', path: '/etc/passwd' });
    expect(parsed.success && parsed.data).toEqual({ icao: 'KJFK' });
  });

  it('accepts airport IDs and nothing shaped like a path', () => {
    expect(parse('open_airport', { icao: 'kjfk' }).success).toBe(true);
    expect(parse('open_airport', { icao: 'XA0001' }).success).toBe(true);
    expect(parse('open_airport', { icao: '../x' }).success).toBe(false);
    expect(parse('open_airport', { icao: 'K' }).success).toBe(false);
  });

  it('accepts a filed route and refuses markup or control characters', () => {
    expect(parse('set_route', { route: 'SUGOL UL620 KEKIX 5230N02000W DCT' }).success).toBe(true);
    expect(parse('set_route', { route: '<script>' }).success).toBe(false);
    expect(parse('choose_aircraft', { name: 'Cessna\u0000172' }).success).toBe(false);
  });

  it('keeps numbers inside their ranges', () => {
    expect(parse('set_fuel', { percent: 101 }).success).toBe(false);
    expect(parse('set_time', { hour: 25 }).success).toBe(false);
    expect(parse('set_route', { cruise_altitude_ft: 70000 }).success).toBe(false);
    expect(parse('set_weather', { preset: 'hurricane' }).success).toBe(false);
  });
});
