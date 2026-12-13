import type { Seconds } from '@/types/units';

type SuggestionPlatform = 'win32' | 'darwin' | 'linux';

export interface SuggestedCompanionApp {
  id: string;
  name: string;
  description: string;
  args: string;
  delayBeforeXPlaneSec: Seconds;
  pathHints: Record<SuggestionPlatform, string>;
}

/**
 * Where XPME's installers put it. Its product name is "XPlane Map Enhancement"
 * (the 4.9.2 .deb installs `/opt/XPlane Map Enhancement/xplane-map-enhancement`);
 * on Windows its electron-builder installer goes to Program Files or, per user,
 * to `%LOCALAPPDATA%\Programs` under the product name or the package name.
 * `{LOCALAPPDATA}` and `{HOME}` are filled from the environment.
 */
const XPME_INSTALL_PATHS: Record<SuggestionPlatform, string[]> = {
  win32: [
    'C:\\Program Files\\XPlane Map Enhancement\\XPlane Map Enhancement.exe',
    '{LOCALAPPDATA}\\Programs\\XPlane Map Enhancement\\XPlane Map Enhancement.exe',
    '{LOCALAPPDATA}\\Programs\\xplane-map-enhancement\\XPlane Map Enhancement.exe',
  ],
  darwin: [
    '/Applications/XPlane Map Enhancement.app',
    '{HOME}/Applications/XPlane Map Enhancement.app',
  ],
  linux: ['/opt/XPlane Map Enhancement/xplane-map-enhancement'],
};

/** What the suggestion said before 2.25; none of them is where XPME installs. */
const XPME_SUGGESTIONS_BEFORE_2_25: Record<SuggestionPlatform, string[]> = {
  win32: [
    'C:\\Program Files\\XPlaneMapEnhancement\\XplaneMapEnhancement.exe',
    'C:\\Program Files\\X-Plane Map Enhancement\\X-Plane Map Enhancement.exe',
  ],
  darwin: ['/Applications/X-Plane Map Enhancement.app'],
  linux: ['/opt/XPlaneMapEnhancement/xplane-map-enhancement'],
};

export const SUGGESTED_COMPANION_APPS: SuggestedCompanionApp[] = [
  {
    id: 'xpme',
    name: 'X-Plane Map Enhancement',
    description: 'Adds satellite imagery to X-Plane scenery (FUSE-based).',
    args: '--start-service',
    delayBeforeXPlaneSec: 10,
    pathHints: {
      win32: XPME_INSTALL_PATHS.win32[0]!,
      darwin: XPME_INSTALL_PATHS.darwin[0]!,
      linux: XPME_INSTALL_PATHS.linux[0]!,
    },
  },
];

/** The current suggestion for a path an older suggestion saved, or null for any other path. */
export function replacedSuggestion(exePath: string): string | null {
  for (const platform of ['win32', 'darwin', 'linux'] as const) {
    if (XPME_SUGGESTIONS_BEFORE_2_25[platform].includes(exePath)) {
      return SUGGESTED_COMPANION_APPS[0]!.pathHints[platform];
    }
  }
  return null;
}

export interface ResolveDeps {
  env: Partial<Record<'LOCALAPPDATA' | 'HOME', string>>;
  exists: (path: string) => boolean;
}

function fill(template: string, env: ResolveDeps['env']): string | null {
  let missing = false;
  const filled = template.replace(/\{(LOCALAPPDATA|HOME)\}/g, (_, key: 'LOCALAPPDATA' | 'HOME') => {
    const value = env[key];
    if (!value) missing = true;
    return value ?? '';
  });
  return missing ? null : filled;
}

/**
 * A saved path that came from a suggestion and is not on disk moves to where the
 * app is installed on this machine. A path the pilot chose, or one that exists,
 * stays as it is; so does a suggestion when the app is not installed at all.
 */
export function resolveSuggestedPath(exePath: string, platform: string, deps: ResolveDeps): string {
  if (!isSuggestedPath(exePath, platform, deps.env) || deps.exists(exePath)) return exePath;
  return (
    installPaths(platform as SuggestionPlatform, deps.env).find((p) => deps.exists(p)) ?? exePath
  );
}

/** Whether a saved path is one a suggestion gave, current or older. */
export function isSuggestedPath(
  exePath: string,
  platform: string,
  env: ResolveDeps['env']
): boolean {
  if (platform !== 'win32' && platform !== 'darwin' && platform !== 'linux') return false;
  return [...installPaths(platform, env), ...XPME_SUGGESTIONS_BEFORE_2_25[platform]].includes(
    exePath
  );
}

function installPaths(platform: SuggestionPlatform, env: ResolveDeps['env']): string[] {
  return XPME_INSTALL_PATHS[platform]
    .map((p) => fill(p, env))
    .filter((p): p is string => p !== null);
}

/** XPME's name in Apps & features and in its program's file name. */
export const XPME_PROGRAM_NAME = /map ?enhancement/i;
