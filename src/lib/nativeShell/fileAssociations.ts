/**
 * Opening `.fms` flight plans from the OS: the macOS Info.plist entries, the
 * Windows per-user registry keys, and the argv check for a file argument.
 *
 * Both platforms list X-Dispatch as an "Open With" choice without taking
 * the default away from whatever the user already uses. Nothing here needs a
 * signed build or admin rights.
 */

export const FMS_EXTENSION = 'fms';
/** The ProgId Windows files the handler under; stable across versions. */
export const WINDOWS_FMS_PROG_ID = 'XDispatch.FlightPlan';
export const FMS_TYPE_NAME = 'X-Plane Flight Plan';
/** Imported UTI for .fms so Launch Services has a content type to match. */
export const MAC_FMS_UTI = 'app.x-dispatch.fms';

/** Extra Info.plist keys for Forge's `packagerConfig.extendInfo`. */
export function macDocumentTypesInfo(): Record<string, unknown> {
  return {
    CFBundleDocumentTypes: [
      {
        CFBundleTypeName: FMS_TYPE_NAME,
        CFBundleTypeRole: 'Viewer',
        // Alternate: listed under Open With, never stealing the default handler.
        LSHandlerRank: 'Alternate',
        LSItemContentTypes: [MAC_FMS_UTI],
      },
    ],
    UTImportedTypeDeclarations: [
      {
        UTTypeIdentifier: MAC_FMS_UTI,
        UTTypeDescription: FMS_TYPE_NAME,
        UTTypeConformsTo: ['public.plain-text', 'public.data'],
        UTTypeTagSpecification: { 'public.filename-extension': [FMS_EXTENSION] },
      },
    ],
  };
}

/**
 * `reg add` argument lists that register the handler for the current user.
 * Idempotent, so main runs them on every launch: the exe path changes with
 * each Squirrel update.
 */
export function windowsFmsRegistryCommands(exePath: string): string[][] {
  const classes = 'HKCU\\Software\\Classes';
  const progId = `${classes}\\${WINDOWS_FMS_PROG_ID}`;
  return [
    [`${progId}`, '/ve', '/t', 'REG_SZ', '/d', FMS_TYPE_NAME, '/f'],
    [`${progId}\\DefaultIcon`, '/ve', '/t', 'REG_SZ', '/d', `"${exePath}",0`, '/f'],
    [`${progId}\\shell\\open\\command`, '/ve', '/t', 'REG_SZ', '/d', `"${exePath}" "%1"`, '/f'],
    // Open With listing only; the default (the empty value of .fms) is left alone.
    [
      `${classes}\\.${FMS_EXTENSION}\\OpenWithProgids`,
      '/v',
      WINDOWS_FMS_PROG_ID,
      '/t',
      'REG_SZ',
      '/d',
      '',
      '/f',
    ],
  ];
}

/** The MIME type Linux knows .fms files by, declared by `linuxMimePackage`. */
export const LINUX_FMS_MIME = 'application/x-xplane-fms';
/** File names under ~/.local/share; stable so each launch rewrites its own files. */
export const LINUX_DESKTOP_FILE = 'x-dispatch-handler.desktop';
export const LINUX_MIME_FILE = 'x-dispatch-fms.xml';

/**
 * The desktop entry that tells Linux which program opens `scheme://` links and
 * .fms files. The AppImage carries none, and its path changes when the pilot
 * moves it, so main rewrites this on every launch. Hidden from the app list:
 * it is there to be found by type, not to be a second launcher.
 */
export function linuxDesktopEntry(appImagePath: string, scheme: string): string {
  // Desktop entry quoting: inside double quotes, escape `"`, backtick, `$` and `\`.
  const quoted = appImagePath.replace(/(["`$\\])/g, '\\$1');
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=X-Dispatch',
    `Exec="${quoted}" %U`,
    'Terminal=false',
    'NoDisplay=true',
    `MimeType=x-scheme-handler/${scheme};${LINUX_FMS_MIME};`,
    '',
  ].join('\n');
}

/** The shared-mime-info package that gives .fms files a type of their own. */
export function linuxMimePackage(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">',
    `  <mime-type type="${LINUX_FMS_MIME}">`,
    `    <comment>${FMS_TYPE_NAME}</comment>`,
    '    <sub-class-of type="text/plain"/>',
    `    <glob pattern="*.${FMS_EXTENSION}"/>`,
    '  </mime-type>',
    '</mime-info>',
    '',
  ].join('\n');
}

/** A command line token that is an absolute path to a .fms file. */
export function isFmsFileArg(arg: string): boolean {
  if (typeof arg !== 'string' || arg.startsWith('-') || arg.length > 4096) return false;
  if (!/\.fms$/i.test(arg)) return false;
  // Absolute on either platform: "/Users/…", "C:\…", "\\server\…"
  return /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(arg);
}

/** The .fms file a launch or second instance was asked to open, if any. */
export function findFmsFileInArgv(argv: readonly string[]): string | null {
  return argv.find((arg) => isFmsFileArg(arg)) ?? null;
}
