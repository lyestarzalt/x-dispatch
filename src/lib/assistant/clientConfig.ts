import type { AssistantClientId } from './connect';

/** Where an assistant app keeps the config file its snippet goes into. */
export interface ClientConfigLocation {
  /** The user's home folder, or the per-user application data folder. */
  base: 'home' | 'appData';
  folders: string[];
  file: string;
}

const LOCATIONS: Record<AssistantClientId, ClientConfigLocation | null> = {
  // Added with a terminal command; there is no file to edit.
  'claude-code': null,
  'claude-desktop': { base: 'appData', folders: ['Claude'], file: 'claude_desktop_config.json' },
  cursor: { base: 'home', folders: ['.cursor'], file: 'mcp.json' },
  vscode: { base: 'appData', folders: ['Code', 'User'], file: 'mcp.json' },
  'lm-studio': { base: 'home', folders: ['.lmstudio'], file: 'mcp.json' },
};

export function clientConfigLocation(id: AssistantClientId): ClientConfigLocation | null {
  return LOCATIONS[id];
}

/** The config file's path as this operating system writes it: "~/.cursor/mcp.json". */
export function clientConfigDisplayPath(
  id: AssistantClientId,
  platform: NodeJS.Platform
): string | null {
  const location = LOCATIONS[id];
  if (!location) return null;
  const windows = platform === 'win32';
  const base =
    location.base === 'home'
      ? windows
        ? '%USERPROFILE%'
        : '~'
      : windows
        ? '%APPDATA%'
        : platform === 'darwin'
          ? '~/Library/Application Support'
          : '~/.config';
  return [base, ...location.folders, location.file].join(windows ? '\\' : '/');
}
