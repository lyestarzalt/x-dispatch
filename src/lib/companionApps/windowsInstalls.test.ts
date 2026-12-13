import { describe, expect, it, vi } from 'vitest';
import { installedProgram, parseUninstallEntries } from './windowsInstalls';

vi.mock('@/lib/utils/logger', () => ({
  default: { main: { warn: vi.fn(), info: vi.fn() } },
}));

// `reg query <Uninstall key> /s` as Windows prints it: a key line, then indented
// "name    type    value" lines. XPME's Inno Setup installer writes an `_is1` entry.
const REG_OUTPUT = [
  '',
  'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{7A1C}_is1',
  '    Inno Setup: Setup Version    REG_SZ    6.4.2',
  '    DisplayName    REG_SZ    XPlane Map Enhancement version 4.9.2',
  '    InstallLocation    REG_SZ    C:\\Users\\pilot\\AppData\\Local\\Programs\\XPME\\',
  '    UninstallString    REG_SZ    "C:\\Users\\pilot\\AppData\\Local\\Programs\\XPME\\unins000.exe"',
  '',
  'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Other',
  '    DisplayName    REG_SZ    Some Tool',
  '    InstallLocation    REG_SZ    C:\\Tools\\Some',
  '',
].join('\r\n');

describe('parseUninstallEntries', () => {
  it('reads each entry with its name and folder', () => {
    expect(parseUninstallEntries(REG_OUTPUT)).toEqual([
      {
        displayName: 'XPlane Map Enhancement version 4.9.2',
        installLocation: 'C:\\Users\\pilot\\AppData\\Local\\Programs\\XPME\\',
      },
      { displayName: 'Some Tool', installLocation: 'C:\\Tools\\Some' },
    ]);
  });
});

describe('installedProgram', () => {
  const entries = parseUninstallEntries(REG_OUTPUT);

  it('finds the program in the folder of the matching entry, not its uninstaller', () => {
    const files = ['unins000.exe', 'XPlane Map Enhancement.exe', 'ffmpeg.dll'];
    expect(installedProgram(entries, /map enhancement/i, () => files)).toBe(
      'C:\\Users\\pilot\\AppData\\Local\\Programs\\XPME\\XPlane Map Enhancement.exe'
    );
  });

  it('picks the program named like the app when the folder holds several', () => {
    const files = ['unins000.exe', 'crashpad_handler.exe', 'XplaneMapEnhancement.exe'];
    expect(installedProgram(entries, /map ?enhancement/i, () => files)).toBe(
      'C:\\Users\\pilot\\AppData\\Local\\Programs\\XPME\\XplaneMapEnhancement.exe'
    );
  });

  it('gives null when no entry matches', () => {
    expect(installedProgram(entries, /little navmap/i, () => ['a.exe'])).toBeNull();
  });

  it('gives null when the folder cannot be read', () => {
    expect(
      installedProgram(entries, /map enhancement/i, () => {
        throw new Error('ENOENT');
      })
    ).toBeNull();
  });
});
