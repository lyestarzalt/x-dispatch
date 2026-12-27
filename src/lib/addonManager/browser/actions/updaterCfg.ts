/**
 * The SkunkCrafts updater and a switched-off add-on. The updater restores the files of
 * every add-on it manages, which would switch a disabled aircraft back on at its next run,
 * so disabling an add-on also sets `disabled|true` in its `skunkcrafts_updater.cfg`, and
 * enabling it again puts the line back. An add-on the pilot paused in the updater
 * themselves is left paused.
 */
import * as fs from 'fs';
import * as path from 'path';

const CFG_FILE = 'skunkcrafts_updater.cfg';
const STATE_FILE = 'addon_updater_paused.json';
const DISABLED_LINE = /^disabled\|(.*)$/im;

/** The config with its `disabled|` line set, added at the end when it has none. */
export function withDisabledFlag(content: string, disabled: boolean): string {
  const line = `disabled|${disabled ? 'true' : 'false'}`;
  if (DISABLED_LINE.test(content)) return content.replace(DISABLED_LINE, line);
  const newline = content.includes('\r\n') ? '\r\n' : '\n';
  return content.endsWith('\n')
    ? `${content}${line}${newline}`
    : `${content}${newline}${line}${newline}`;
}

/** Whether the config pauses updates now; false for a config without the line. */
export function readDisabledFlag(content: string): boolean {
  return DISABLED_LINE.exec(content)?.[1]?.trim().toLowerCase() === 'true';
}

/** Add-on folders whose updater this app paused, as absolute paths. */
function loadPaused(appDataPath: string): string[] {
  try {
    const data: unknown = JSON.parse(fs.readFileSync(path.join(appDataPath, STATE_FILE), 'utf-8'));
    return Array.isArray(data)
      ? data.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function savePaused(appDataPath: string, paused: string[]): void {
  try {
    fs.writeFileSync(path.join(appDataPath, STATE_FILE), JSON.stringify(paused, null, 2), 'utf-8');
  } catch {
    // The flag in the config is what matters; losing the note only leaves it paused.
  }
}

/**
 * Follow an add-on's new state in its updater config. Never fails the toggle: an add-on
 * without the updater, or a config that cannot be written, is left as it is.
 */
export function syncUpdaterCfg(appDataPath: string, addonFolder: string, enabled: boolean): void {
  const cfgPath = path.join(addonFolder, CFG_FILE);
  let content: string;
  try {
    content = fs.readFileSync(cfgPath, 'utf-8');
  } catch {
    return;
  }
  const paused = loadPaused(appDataPath);
  const index = paused.indexOf(addonFolder);
  try {
    if (!enabled) {
      // Already paused by the pilot: theirs to undo, so it is not noted as ours.
      if (readDisabledFlag(content)) return;
      fs.writeFileSync(cfgPath, withDisabledFlag(content, true), 'utf-8');
      if (index === -1) savePaused(appDataPath, [...paused, addonFolder]);
    } else if (index !== -1) {
      fs.writeFileSync(cfgPath, withDisabledFlag(content, false), 'utf-8');
      savePaused(
        appDataPath,
        paused.filter((folder) => folder !== addonFolder)
      );
    }
  } catch {
    // Read-only config: the add-on is still switched, the updater may undo it.
  }
}
