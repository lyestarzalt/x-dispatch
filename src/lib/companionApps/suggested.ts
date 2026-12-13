import type { Seconds } from '@/types/units';

export interface SuggestedCompanionApp {
  id: string;
  name: string;
  description: string;
  args: string;
  delayBeforeXPlaneSec: Seconds;
  pathHints: {
    win32: string;
    darwin: string;
    linux: string;
  };
}

/** Where XPME installs on Windows (its installer's default). */
export const XPME_WINDOWS_PATH =
  'C:\\Program Files\\X-Plane Map Enhancement\\X-Plane Map Enhancement.exe';

/** The Windows suggestion up to 2.24, a folder XPME never installs to. */
export const XPME_WINDOWS_PATH_BEFORE_2_25 =
  'C:\\Program Files\\XPlaneMapEnhancement\\XplaneMapEnhancement.exe';

export const SUGGESTED_COMPANION_APPS: SuggestedCompanionApp[] = [
  {
    id: 'xpme',
    name: 'X-Plane Map Enhancement',
    description: 'Adds satellite imagery to X-Plane scenery (FUSE-based).',
    args: '--start-service',
    delayBeforeXPlaneSec: 10,
    pathHints: {
      win32: XPME_WINDOWS_PATH,
      darwin: '/Applications/X-Plane Map Enhancement.app',
      linux: '/opt/XPlaneMapEnhancement/xplane-map-enhancement',
    },
  },
];
