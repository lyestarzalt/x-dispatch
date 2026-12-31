import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deleteLuaScript } from '../actions/delete';
import { toggleLuaScript } from '../actions/toggle';
import {
  describeScript,
  scanLuaScripts,
  scriptDescription,
  scriptProfileKey,
} from './luaScriptScanner';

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

describe('a Lua script in a folder of its own', () => {
  const put = (...parts: string[]) => {
    const file = path.join(lua, ...parts);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
  };
  const names = () => scanLuaScripts(xp).map((script) => script.fileName);

  it('is listed when it is named like its folder, and nothing else in there is', () => {
    put('Checklist', 'Checklist.lua');
    put('Checklist', 'helper.lua');
    put('Checklist', 'deeper', 'deeper.lua');
    put('zoom.lua');
    expect(scanLuaScripts(xp)).toEqual([
      { fileName: 'zoom.lua', displayName: 'zoom', enabled: true, kind: 'lua' },
      {
        fileName: 'Checklist/Checklist.lua',
        displayName: 'Checklist',
        enabled: true,
        kind: 'lua',
        folder: 'Checklist',
      },
    ]);
  });

  it('lists every script of a folder an updater looks after, with its version', () => {
    put('Tools', 'skunkcrafts_updater.cfg');
    fs.writeFileSync(path.join(lua, 'Tools', 'skunkcrafts_updater.cfg'), 'module|x\nversion|1.4\n');
    put('Tools', 'one.lua');
    put('Tools', 'two.xfml');
    expect(scanLuaScripts(xp)).toEqual([
      {
        fileName: 'Tools/one.lua',
        displayName: 'one',
        enabled: true,
        kind: 'lua',
        folder: 'Tools',
        version: '1.4',
      },
      {
        fileName: 'Tools/two.xfml',
        displayName: 'two',
        enabled: false,
        kind: 'lua',
        folder: 'Tools',
        version: '1.4',
      },
    ]);
  });

  it('is left out when a script of the same name runs from Scripts itself', () => {
    put('Checklist', 'Checklist.lua');
    put('Checklist.lua');
    expect(names()).toEqual(['Checklist.lua']);
    fs.renameSync(path.join(lua, 'Checklist.lua'), path.join(lua, 'Checklist.xfml'));
    expect(names()).toEqual(['Checklist.xfml', 'Checklist/Checklist.lua']);
  });

  it('is left out when FlyWithLua is told not to look in folders', () => {
    put('Checklist', 'Checklist.lua');
    fs.writeFileSync(path.join(lua, '..', 'fwl_prefs.ini'), ';note\nEnableScriptSubfolders = 0\n');
    expect(names()).toEqual([]);
    fs.writeFileSync(path.join(lua, '..', 'fwl_prefs.ini'), 'EnableScriptSubfolders = 1\n');
    expect(names()).toEqual(['Checklist/Checklist.lua']);
  });

  it('is switched off and on inside its folder', () => {
    put('Checklist', 'Checklist.lua');
    expect(toggleLuaScript(xp, 'Checklist/Checklist.lua')).toEqual({ ok: true, value: false });
    expect(fs.readdirSync(path.join(lua, 'Checklist'))).toEqual(['Checklist.xfml']);
    expect(toggleLuaScript(xp, 'Checklist/Checklist.xfml')).toEqual({ ok: true, value: true });
    expect(fs.readdirSync(path.join(lua, 'Checklist'))).toEqual(['Checklist.lua']);
  });

  it('is deleted with its folder, and the scripts beside the folder stay', () => {
    put('Checklist', 'Checklist.lua');
    put('Checklist', 'data', 'list.txt');
    put('zoom.lua');
    expect(deleteLuaScript(xp, 'Checklist/Checklist.lua').ok).toBe(true);
    expect(fs.readdirSync(lua)).toEqual(['zoom.lua']);
  });

  it('is kept in a profile under its folder, so two folders never share a name', () => {
    expect(scriptProfileKey({ displayName: 'zoom' })).toBe('zoom');
    expect(scriptProfileKey({ displayName: 'main', folder: 'Tools' })).toBe('Tools/main');
  });

  it('refuses a path that leaves the scripts folder or goes deeper than one folder', () => {
    put('zoom.lua');
    for (const bad of ['../zoom.lua', 'a/b/zoom.lua', '/zoom.lua', 'a\\zoom.lua']) {
      expect(toggleLuaScript(xp, bad)).toMatchObject({
        ok: false,
        error: { code: 'PATH_TRAVERSAL' },
      });
      expect(deleteLuaScript(xp, bad)).toMatchObject({
        ok: false,
        error: { code: 'PATH_TRAVERSAL' },
      });
    }
    expect(fs.readdirSync(lua)).toEqual(['zoom.lua']);
  });
});

describe('a Python plugin in a folder of its own', () => {
  const put = (...parts: string[]) => {
    const file = path.join(python, ...parts);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
  };

  it('is listed from a PI_ folder, whatever its PI_ file is called', () => {
    put('PI_fuel', 'PI_main.py');
    put('PI_fuel', 'helper.py');
    put('PI_fuel', 'skunkcrafts_updater.cfg');
    expect(scanLuaScripts(xp)).toEqual([
      {
        fileName: 'PI_fuel/PI_main.py',
        displayName: 'PI_main',
        enabled: true,
        kind: 'python',
        folder: 'PI_fuel',
      },
    ]);
  });

  it('is not looked for in a folder XPPython3 skips', () => {
    put('samples', 'PI_demo.py');
    put('PI_my-plugin', 'PI_main.py');
    put('PI_v1.2', 'PI_main.py');
    expect(scanLuaScripts(xp)).toEqual([]);
    expect(describeScript(xp, 'samples/PI_demo.py')).toBeNull();
  });

  it('is switched off inside its folder', () => {
    put('PI_fuel', 'PI_main.py');
    expect(toggleLuaScript(xp, 'PI_fuel/PI_main.py')).toEqual({ ok: true, value: false });
    expect(fs.readdirSync(path.join(python, 'PI_fuel'))).toEqual(['PI_main.xfmy']);
  });
});

describe('scriptDescription', () => {
  it("takes a Lua script's first comment line with words in it", () => {
    expect(
      scriptDescription('lua', '-- Turn on ATC Flow Logging in Log.txt file\n-- W. Good\n')
    ).toBe('Turn on ATC Flow Logging in Log.txt file');
    expect(
      scriptDescription(
        'lua',
        '-- -- -- -- -- --\n-- This is the welcome message of FlyWithLua.   --\n--      --\n'
      )
    ).toBe('This is the welcome message of FlyWithLua.');
  });

  it('takes the name after a Script: header, and reads a block comment', () => {
    expect(
      scriptDescription(
        'lua',
        '--------------\n-- Script:   3D head positioning     --\n-- Author: C\n'
      )
    ).toBe('3D head positioning');
    expect(scriptDescription('lua', '--[[\n-- Place Aircraft At ICAO test script\n-- \n]]\n')).toBe(
      'Place Aircraft At ICAO test script'
    );
  });

  it('gives nothing for a Lua script that opens with code', () => {
    expect(scriptDescription('lua', 'local now = os.clock()\n-- later comment\n')).toBeUndefined();
    expect(scriptDescription('lua', '')).toBeUndefined();
  });

  it('takes the description a Python plugin hands X-Plane, else its docstring', () => {
    expect(
      scriptDescription(
        'python',
        'class PythonInterface:\n  def XPluginStart(self):\n    self.Desc = "Shows fuel on board"\n'
      )
    ).toBe('Shows fuel on board');
    expect(
      scriptDescription('python', '# coding: utf-8\n"""Restart the scenery plugin.\nMore."""\n')
    ).toBe('Restart the scenery plugin.');
    expect(scriptDescription('python', 'import xp\n')).toBeUndefined();
  });

  it('is read from the file by the scan', () => {
    fs.writeFileSync(path.join(lua, 'zoom.lua'), '-- Zoom with the mouse wheel\nlocal a = 1\n');
    expect(scanLuaScripts(xp)[0]?.description).toBe('Zoom with the mouse wheel');
  });
});
