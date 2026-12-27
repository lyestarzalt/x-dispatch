import { describe, expect, it } from 'vitest';
import {
  LINUX_FMS_MIME,
  WINDOWS_FMS_PROG_ID,
  findFmsFileInArgv,
  isFmsFileArg,
  linuxDesktopEntry,
  linuxMimePackage,
  macDocumentTypesInfo,
  windowsFmsRegistryCommands,
} from './fileAssociations';

describe('macDocumentTypesInfo', () => {
  it('declares the .fms type as an alternate handler with a matching UTI', () => {
    const info = macDocumentTypesInfo() as {
      CFBundleDocumentTypes: { LSHandlerRank: string; LSItemContentTypes: string[] }[];
      UTImportedTypeDeclarations: {
        UTTypeIdentifier: string;
        UTTypeTagSpecification: Record<string, string[]>;
      }[];
    };
    const [doc] = info.CFBundleDocumentTypes;
    const [uti] = info.UTImportedTypeDeclarations;
    expect(doc!.LSHandlerRank).toBe('Alternate');
    expect(doc!.LSItemContentTypes).toEqual([uti!.UTTypeIdentifier]);
    expect(uti!.UTTypeTagSpecification['public.filename-extension']).toEqual(['fms']);
  });
});

describe('windowsFmsRegistryCommands', () => {
  const exe = 'C:\\Users\\Pilot\\AppData\\Local\\XDispatch\\app-2.3.1\\x-dispatch.exe';
  const commands = windowsFmsRegistryCommands(exe);

  it('writes only under the current user', () => {
    for (const command of commands) {
      expect(command[0]).toMatch(/^HKCU\\Software\\Classes\\/);
      expect(command).toContain('/f');
    }
  });

  it('points the open command at the exe with the file argument quoted', () => {
    const open = commands.find((c) => c[0]!.endsWith('shell\\open\\command'))!;
    expect(open[open.indexOf('/d') + 1]).toBe(`"${exe}" "%1"`);
  });

  it('adds an Open With entry and never sets the .fms default', () => {
    const ext = commands.filter((c) => c[0]!.includes('\\.fms'));
    expect(ext).toHaveLength(1);
    expect(ext[0]![0]).toBe('HKCU\\Software\\Classes\\.fms\\OpenWithProgids');
    expect(ext[0]).toContain(WINDOWS_FMS_PROG_ID);
  });
});

describe('isFmsFileArg', () => {
  it('accepts absolute .fms paths on every platform', () => {
    expect(isFmsFileArg('/Users/pilot/Documents/DAAG-LFPG.fms')).toBe(true);
    expect(isFmsFileArg('C:\\Plans\\DAAG-LFPG.FMS')).toBe(true);
    expect(isFmsFileArg('\\\\nas\\plans\\a.fms')).toBe(true);
  });

  it('rejects switches, relative paths and other extensions', () => {
    expect(isFmsFileArg('--reset-cache')).toBe(false);
    expect(isFmsFileArg('plan.fms')).toBe(false);
    expect(isFmsFileArg('/Users/pilot/plan.fms.exe')).toBe(false);
    expect(isFmsFileArg('/Users/pilot/plan.txt')).toBe(false);
  });
});

describe('findFmsFileInArgv', () => {
  it('finds the file among launcher switches', () => {
    expect(findFmsFileInArgv(['x-dispatch', '--allow-file-access', '/tmp/a.fms'])).toBe(
      '/tmp/a.fms'
    );
    expect(findFmsFileInArgv(['x-dispatch', 'xdispatch://logs'])).toBeNull();
  });
});

describe('linuxDesktopEntry', () => {
  it('opens links and .fms files with the AppImage, and stays out of the app list', () => {
    const entry = linuxDesktopEntry('/home/pilot/Apps/X-Dispatch.AppImage', 'xdispatch');
    expect(entry).toContain('Exec="/home/pilot/Apps/X-Dispatch.AppImage" %U');
    expect(entry).toContain(`MimeType=x-scheme-handler/xdispatch;${LINUX_FMS_MIME};`);
    expect(entry).toContain('NoDisplay=true');
  });

  it('escapes what a quoted Exec path must not carry raw', () => {
    const entry = linuxDesktopEntry('/home/pilot/My "Sim" $apps/X.AppImage', 'xdispatch');
    expect(entry).toContain('Exec="/home/pilot/My \\"Sim\\" \\$apps/X.AppImage" %U');
  });
});

describe('linuxMimePackage', () => {
  it('gives .fms files the type the desktop entry asks for', () => {
    const xml = linuxMimePackage();
    expect(xml).toContain(`<mime-type type="${LINUX_FMS_MIME}">`);
    expect(xml).toContain('<glob pattern="*.fms"/>');
  });
});
