import * as Sentry from '@sentry/electron/main';
import { exec, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { getCliFlags } from '@/lib/cli';
import { errorMessage } from '@/lib/utils/errors';
import { isElevated } from '@/lib/utils/isElevated';
import logger from '@/lib/utils/logger';
import type { FlightInit } from '@/lib/xplaneServices/client/generated/xplaneApi';
import type { Aircraft, WeatherPreset } from '@/types/aircraft';
import type { Milliseconds } from '@/types/units';
import { XPLANE_WEB_API_PORT } from '../client/port';
import { type PortHolder, findPortHolder } from '../client/portHolder';
import { isXPlaneProcessRunning } from '../client/processCheck';
import { getXPlaneService } from '../client/service';
import { isSteamInstallation } from '../steamInstall';
import { scanAircraftDirectory } from './acfParser';
import { RESERVED_XP_ARG, filterReservedXpArgs } from './cliArgs';
import { validateNewFlight } from './flightInit/schema';
import { getXPlaneExecutable } from './freeflightGenerator';
import { buildLaunchEnv } from './launchEnv';
import { WEATHER_PRESETS } from './types';

/**
 * Stable reasons a launch can fail, in place of raw Node errnos. The renderer
 * maps these to messages, so keep in sync with the i18n keys under `launcher.*`.
 * Mirrors `SpawnErrorCode` in `@/lib/companionApps/spawn`.
 */
export type LaunchErrorCode =
  | 'ALREADY_RUNNING'
  | 'PATH_NOT_CONFIGURED'
  | 'INVALID_CONFIG'
  | 'EXE_NOT_FOUND'
  | 'NEEDS_ADMIN'
  | 'ACCESS_BLOCKED'
  | 'SPAWN_FAILED'
  | 'STEAM_UNREACHABLE';

export interface LaunchFailure {
  success: false;
  error: string;
  code: LaunchErrorCode;
  /** With `ALREADY_RUNNING`: whoever holds the web API port now, when anyone does. */
  portHolder?: PortHolder;
}

/** A failed launch always says why: `code` is required, never guessed by the caller. */
export type LaunchResult =
  | {
      success: true;
      /**
       * How X-Plane was started. Through Steam the app only asks Steam to start it
       * and never learns whether it did, so that success is weaker than a spawn.
       */
      method: 'steam_url' | 'direct';
    }
  | LaunchFailure;

/**
 * Decide what a spawn-time errno actually means.
 *
 * Windows `CreateProcess` cannot elevate. An executable manifested
 * `requireAdministrator` fails with `ERROR_ELEVATION_REQUIRED` (740), and libuv
 * maps 740 to `EACCES` — but `ERROR_ACCESS_DENIED` (5) maps to `EACCES` as well,
 * so the errno alone cannot separate "needs admin" from "antivirus, ACLs or
 * Controlled Folder Access refused it". Our own elevation state breaks the tie:
 * if we are already elevated, elevation cannot be what Windows objected to.
 *
 * On POSIX there is no UAC — `EACCES` there means the executable bit or a path
 * component denies us, which no amount of elevation prompting would fix.
 */
export function classifySpawnError(
  errno: string | undefined,
  ctx: { platform: NodeJS.Platform; elevated: boolean }
): LaunchErrorCode {
  if (errno === 'ENOENT') return 'EXE_NOT_FOUND';
  if (errno === 'EACCES' || errno === 'EPERM') {
    if (ctx.platform !== 'win32') return 'ACCESS_BLOCKED';
    return ctx.elevated ? 'ACCESS_BLOCKED' : 'NEEDS_ADMIN';
  }
  return 'SPAWN_FAILED';
}

/** Best-effort facts about the target, for the Sentry breadcrumb only. */
function describeExecutable(executable: string): { exists: boolean; isFile: boolean } {
  try {
    return { exists: true, isFile: fs.statSync(executable).isFile() };
  } catch {
    return { exists: false, isFile: false };
  }
}

// Steam App IDs
const STEAM_APP_IDS = {
  'X-Plane 12': '2014780',
  'X-Plane 11': '269950',
} as const;

/** The command that hands a `steam://` URL to the Steam client, per platform that needs it. */
const STEAM_URL_OPENERS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'open',
  linux: 'xdg-open',
};

/**
 * How long the opener gets to refuse a `steam://` URL. `open` and `xdg-open` end as soon
 * as they have handed the link over; one still running after this is taken as having done so.
 */
const STEAM_OPENER_GRACE_MS: Milliseconds = 3000;

/** Runs the opener on a Steam URL. Gives the error it ended with, or null when it took the link. */
function openSteamUrl(command: string): Promise<Error | null> {
  return new Promise((resolve) => {
    const grace = setTimeout(() => resolve(null), STEAM_OPENER_GRACE_MS);
    exec(command, (error) => {
      clearTimeout(grace);
      resolve(error ?? null);
    });
  });
}

/**
 * Steam's own commands on Linux, tried in turn when the desktop has nothing registered for
 * `steam://` links: the client on the PATH (a package or a Snap), then the Flatpak.
 */
const STEAM_COMMANDS: readonly { command: string; args: readonly string[] }[] = [
  { command: 'steam', args: [] },
  { command: 'flatpak', args: ['run', 'com.valvesoftware.Steam'] },
];

/**
 * Hands a Steam URL to one of Steam's own commands. True when the command took it: it ended
 * cleanly (a running Steam was told), or is still running after the grace time (it became the
 * client). False when it could not start or ended with an error, as `flatpak run` does for an
 * app that is not installed.
 */
function steamCommandTakes(
  command: string,
  args: readonly string[],
  steamUrl: string
): Promise<boolean> {
  return new Promise((resolve) => {
    const steam = spawn(command, [...args, steamUrl], { detached: true, stdio: 'ignore' });
    let settled = false;
    const settle = (took: boolean, why?: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(grace);
      if (why) logger.launcher.warn(`${command} did not take the Steam URL: ${why}`);
      resolve(took);
    };
    const grace = setTimeout(() => settle(true), STEAM_OPENER_GRACE_MS);
    // With no Steam running this process becomes the client, so it must outlive the app.
    steam.once('spawn', () => steam.unref());
    steam.once('error', (err) => settle(false, errorMessage(err)));
    steam.once('exit', (code) => settle(code === 0, code === 0 ? undefined : `exit code ${code}`));
  });
}

// TODO: Check for a better way to detect if Steam version
/**
 * Get Steam App ID based on X-Plane version in path
 */
function getSteamAppId(xplanePath: string): string {
  if (xplanePath.includes('X-Plane 11')) {
    return STEAM_APP_IDS['X-Plane 11'];
  }
  // Default to X-Plane 12
  return STEAM_APP_IDS['X-Plane 12'];
}

export { WEATHER_PRESETS };

class XPlaneLauncher {
  private xplanePath: string;
  private aircraftCache: Aircraft[] | null = null;

  constructor(xplanePath: string) {
    this.xplanePath = xplanePath;
  }

  async scanAircraft(): Promise<Aircraft[]> {
    this.aircraftCache = await scanAircraftDirectory(this.xplanePath);
    logger.launcher.info(`Scanned ${this.aircraftCache.length} aircraft`);
    return this.aircraftCache;
  }

  async getAircraft(): Promise<Aircraft[]> {
    if (this.aircraftCache === null) {
      return this.scanAircraft();
    }
    return this.aircraftCache;
  }

  /**
   * Clear aircraft cache (forces rescan on next getAircraft call)
   */
  clearCache(): void {
    this.aircraftCache = null;
  }

  getWeatherPresets(): WeatherPreset[] {
    return WEATHER_PRESETS;
  }

  /**
   * Launch X-Plane with FlightInit payload (same schema as REST API, no { data } wrapper).
   * Writes raw payload to a temp JSON file and hands it to X-Plane on launch.
   */
  async launch(
    payload: FlightInit,
    extraArgs?: string[],
    env: Record<string, string> = {}
  ): Promise<LaunchResult> {
    try {
      payload = validateNewFlight(payload);
    } catch (error) {
      return { success: false, error: (error as Error).message, code: 'INVALID_CONFIG' };
    }
    try {
      const webApiPort = getXPlaneService().getPort();
      const isRunning = await isXPlaneProcessRunning();
      if (isRunning) {
        const portHolder = await findPortHolder(webApiPort);
        const holder = portHolder ? `${portHolder.name} (${portHolder.pid})` : 'nobody';
        logger.launcher.warn(
          `X-Plane process is running but the renderer saw no web API; port ${webApiPort} held by ${holder}`
        );
        return {
          success: false,
          error: `X-Plane is running but its web API is not reachable on port ${webApiPort}. Restart X-Plane.`,
          code: 'ALREADY_RUNNING',
          ...(portHolder ? { portHolder } : {}),
        };
      }

      // Same FlightInit schema as REST API, but NO { data: ... } wrapper for CLI
      const flightJson = payload;
      // A Steam X-Plane installed as a Flatpak or Snap on Linux runs in a sandbox that
      // cannot see the host temp folder, so the file goes next to the sim there.
      const simOutput = path.join(this.xplanePath, 'Output');
      const jsonDir =
        process.platform === 'linux' && fs.existsSync(simOutput) ? simOutput : os.tmpdir();
      const jsonPath = path.join(jsonDir, 'x-dispatch-flight.json');
      fs.writeFileSync(jsonPath, JSON.stringify(flightJson, null, 2), 'utf-8');
      logger.launcher.info(`Flight JSON written to: ${jsonPath}`);
      logger.launcher.info(`Flight JSON: ${JSON.stringify(flightJson)}`);

      const xplaneArgs = [`${RESERVED_XP_ARG}=${jsonPath}`];
      if (webApiPort !== XPLANE_WEB_API_PORT) {
        xplaneArgs.push(`--web_server_port=${webApiPort}`);
      }

      if (extraArgs?.length) {
        xplaneArgs.push(...filterReservedXpArgs(extraArgs));
      }

      const cliXpArgs = filterReservedXpArgs(getCliFlags().xpArgs);
      if (cliXpArgs.length) {
        xplaneArgs.push(...cliXpArgs);
        logger.launcher.info(`Appending ${cliXpArgs.length} CLI session args`);
      }

      // A Steam copy on macOS or Linux starts through Steam's URL handler. Run directly,
      // the binary is outside Steam's client runtime and X-Plane stops with a DRM notice
      // (reported on Linux, 2026-12-06). Windows does not need it.
      const steamOpener = STEAM_URL_OPENERS[process.platform];
      if (steamOpener && isSteamInstallation(this.xplanePath)) {
        const appId = getSteamAppId(this.xplanePath);

        // Format: steam://rungameid/<appid>//<args>/
        // Args separated by %20, entire args section URL-encoded
        const argsEncoded = xplaneArgs.map((arg) => encodeURIComponent(arg)).join('%20');
        const steamUrl = `steam://rungameid/${appId}//${argsEncoded}/`;
        const execCmd = `${steamOpener} "${steamUrl}"`;

        logger.launcher.info(`Launch method: Steam URL (${process.platform})`);
        if (Object.keys(env).length > 0) {
          // Steam starts the process, so our environment never reaches it.
          logger.launcher.warn('Launch environment variables are not applied through Steam');
        }
        logger.launcher.info(`Steam App ID: ${appId}`);
        logger.launcher.info(`Steam URL: ${steamUrl}`);
        logger.launcher.info(`Exec command: ${execCmd}`);

        const refusal = await openSteamUrl(execCmd);
        if (!refusal) return { success: true, method: 'steam_url' };

        // The opener has nothing registered for steam:// links (X-DISPATCH-AX: "gio:
        // Operation not supported" on Ubuntu). A state of the pilot's machine, so a warning.
        logger.launcher.warn(`${steamOpener} refused the Steam URL: ${errorMessage(refusal)}`);
        if (process.platform === 'linux') {
          for (const { command, args } of STEAM_COMMANDS) {
            if (await steamCommandTakes(command, args, steamUrl)) {
              logger.launcher.info(`Steam URL handed to the ${command} command instead`);
              return { success: true, method: 'steam_url' };
            }
          }
        }
        return {
          success: false,
          error: 'Steam did not take the launch',
          code: 'STEAM_UNREACHABLE',
        };
      }

      // Direct launch for non-Steam copies and for Windows
      const executable = getXPlaneExecutable(this.xplanePath);
      if (!executable) {
        logger.launcher.warn(`X-Plane executable not found in: ${this.xplanePath}`);
        return { success: false, error: 'X-Plane executable not found', code: 'EXE_NOT_FOUND' };
      }

      const spawnOptions: Parameters<typeof spawn>[2] = {
        detached: true,
        stdio: 'ignore',
        ...(Object.keys(env).length > 0 ? { env: buildLaunchEnv(process.env, env) } : {}),
      };
      if (Object.keys(env).length > 0) {
        logger.launcher.info(`Environment: ${Object.keys(env).join(', ')}`);
      }

      logger.launcher.info(`Launch method: Direct spawn`);
      logger.launcher.info(`Platform: ${process.platform}`);
      logger.launcher.info(`Executable: ${executable}`);
      logger.launcher.info(`Arguments: ${xplaneArgs.join(' ')}`);
      logger.launcher.info(`Spawn options: ${JSON.stringify(spawnOptions)}`);

      // Wait for the OS to confirm one of:
      //   - 'spawn'  → the process has been started, we can detach and report success
      //   - 'error'  → the OS refused (ENOENT for a missing exe, EACCES when UAC
      //                blocks a Windows launch without admin, etc.)
      // The two events are mutually exclusive per Node's docs, so a single
      // resolve+cleanup covers both outcomes without races or timeouts.
      // We only catch spawn-time errors here; once 'spawn' fires X-Plane is
      // on its own — internal crashes/exits later aren't surfaced.
      return await new Promise<LaunchResult>((resolve) => {
        const xp = spawn(executable, xplaneArgs, spawnOptions);
        let settled = false;
        const settle = (result: LaunchResult): void => {
          if (settled) return;
          settled = true;
          resolve(result);
        };

        xp.once('spawn', () => {
          // Process is running; detach so it outlives the app.
          xp.unref();
          logger.launcher.info(`Spawn completed, process unref'd`);
          settle({ success: true, method: 'direct' });
        });

        xp.once('error', (err: NodeJS.ErrnoException) => {
          const elevated = isElevated();
          const code = classifySpawnError(err.code, { platform: process.platform, elevated });

          // The errno on its own has never been enough to triage these — attach
          // what actually separates the causes, so the issue stream can tell us
          // which one dominates instead of us guessing from the message.
          Sentry.withScope((scope) => {
            scope.setContext('launch', {
              errno: err.code ?? null,
              classified: code,
              platform: process.platform,
              elevated,
              isSteam: isSteamInstallation(this.xplanePath),
              ...describeExecutable(executable),
            });
            // Needing administrator rights is the user's Windows setup, and the
            // launch dialog already says so (Sentry X-DISPATCH-T).
            if (code === 'NEEDS_ADMIN') logger.launcher.warn(`Spawn error: ${err.message}`);
            else logger.launcher.error(`Spawn error: ${err.message}`, err);
          });

          settle({ success: false, error: err.message, code });
        });
      });
    } catch (err) {
      logger.launcher.error('Launch failed', err);
      return { success: false, error: (err as Error).message, code: 'SPAWN_FAILED' };
    }
  }
}

// Singleton instance
let launcherInstance: XPlaneLauncher | null = null;

/**
 * Get the launcher instance
 */
export function getLauncher(xplanePath: string): XPlaneLauncher {
  if (!launcherInstance || launcherInstance['xplanePath'] !== xplanePath) {
    launcherInstance = new XPlaneLauncher(xplanePath);
  }
  return launcherInstance;
}
