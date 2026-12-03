import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en.json';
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

  it('has a notice text for every tool that changes something', () => {
    const actions: Record<string, string> = en.assistant.actions;
    for (const tool of ASSISTANT_TOOLS.filter((t) => !t.readOnly)) {
      expect(actions[tool.name], tool.name).toBeTruthy();
    }
  });

  it('keeps a start anywhere on Earth and inside what the pin options allow', () => {
    const at = { latitude: 36.1, longitude: -5.35 };
    expect(parse('start_anywhere', at).success).toBe(true);
    expect(parse('start_anywhere', { ...at, latitude: 91 }).success).toBe(false);
    expect(parse('start_anywhere', { ...at, mode: 'air', altitude_ft: 60000 }).success).toBe(false);
    expect(parse('start_anywhere', { ...at, mode: 'submarine' }).success).toBe(false);
    expect(
      parse('start_anywhere', { ...at, mode: 'carrier', deck_position: 'catapult_5' }).success
    ).toBe(false);
  });

  it('takes a logbook ID and an FMS target by name only', () => {
    expect(parse('get_flight', { id: '3f2a-91_bc' }).success).toBe(true);
    expect(parse('get_flight', { id: '../flights/1' }).success).toBe(false);
    const sent = parse('send_simbrief_to_fms', { target: 'Zibo', folder: '/tmp' });
    expect(sent.success && sent.data).toEqual({ target: 'Zibo' });
  });

  it('switches only the layers it names', () => {
    const parsed = parse('set_map_layers', { vatsim: true, city_lights: false });
    expect(parsed.success && parsed.data).toEqual({ vatsim: true });
    expect(parse('move_map', { to: 'moon' }).success).toBe(false);
  });
});
