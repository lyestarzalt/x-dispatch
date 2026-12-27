import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deleteLuaScript } from '../actions/delete';
import { toggleLuaScript } from '../actions/toggle';
import { describeScript, scanLuaScripts } from './luaScriptScanner';

let xp: string;
let lua: string;
let python: string;

beforeEach(() => {
  xp = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-scripts-'));
  lua = path.join(xp, 'Resources', 'plugins', 'FlyWithLua', 'Scripts');
  python = path.join(xp, 'Resources', 'plugins', 'PythonPlugins');
  fs.mkdirSync(lua, { recursive: true });
  fs.mkdirSync(python, { recursive: true });
});
afterEach(() => fs.rmSync(xp, { recursive: true, force: true }));

describe('scanLuaScripts', () => {
  it('lists Lua scripts and XPPython3 plugins, on and off', () => {
    fs.writeFileSync(path.join(lua, 'zoom.lua'), '');
    fs.writeFileSync(path.join(lua, 'old.xfml'), '');
    fs.writeFileSync(path.join(python, 'PI_fuel.py'), '');
    fs.writeFileSync(path.join(python, 'PI_off.xfmy'), '');
    expect(scanLuaScripts(xp)).toEqual([
      { fileName: 'old.xfml', displayName: 'old', enabled: false, kind: 'lua' },
      { fileName: 'PI_fuel.py', displayName: 'PI_fuel', enabled: true, kind: 'python' },
      { fileName: 'PI_off.xfmy', displayName: 'PI_off', enabled: false, kind: 'python' },
      { fileName: 'zoom.lua', displayName: 'zoom', enabled: true, kind: 'lua' },
    ]);
  });

  it('leaves out Python files XPPython3 does not load as plugins', () => {
    fs.writeFileSync(path.join(python, 'helper.py'), '');
    fs.writeFileSync(path.join(python, 'PI_fuel.txt'), '');
    fs.writeFileSync(path.join(lua, 'PI_notes.py'), '');
    expect(scanLuaScripts(xp)).toEqual([]);
  });

  it('is empty when neither plugin is installed', () => {
    fs.rmSync(path.join(xp, 'Resources'), { recursive: true });
    expect(scanLuaScripts(xp)).toEqual([]);
  });
});

describe('a Python plugin', () => {
  it('is switched off and on again by its extension', () => {
    fs.writeFileSync(path.join(python, 'PI_fuel.py'), 'x');
    expect(toggleLuaScript(xp, 'PI_fuel.py')).toEqual({ ok: true, value: false });
    expect(fs.readdirSync(python)).toEqual(['PI_fuel.xfmy']);
    expect(toggleLuaScript(xp, 'PI_fuel.xfmy')).toEqual({ ok: true, value: true });
    expect(fs.readdirSync(python)).toEqual(['PI_fuel.py']);
  });

  it('is deleted from PythonPlugins, never from the Lua folder', () => {
    fs.writeFileSync(path.join(python, 'PI_fuel.py'), 'x');
    fs.writeFileSync(path.join(lua, 'PI_fuel.lua'), 'x');
    expect(deleteLuaScript(xp, 'PI_fuel.py').ok).toBe(true);
    expect(fs.readdirSync(python)).toEqual([]);
    expect(fs.readdirSync(lua)).toEqual(['PI_fuel.lua']);
  });
});

describe('describeScript', () => {
  it('refuses a file that is not a script of either plugin', () => {
    expect(describeScript(xp, 'helper.py')).toBeNull();
    expect(describeScript(xp, 'notes.txt')).toBeNull();
    expect(toggleLuaScript(xp, 'helper.py')).toEqual({
      ok: false,
      error: { code: 'INVALID_INPUT', field: 'fileName' },
    });
  });
});
