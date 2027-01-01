/**
 * AI assistants: lifecycle of the local server, the Settings channels, and
 * the hand-off of each tool call to the window, where it runs in view of the
 * pilot.
 */
import { type BrowserWindow, app, shell } from 'electron';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { broadcast, handle } from '@/lib/remote/handlerRegistry';
import { withTimeout } from '@/lib/utils/async';
import logger from '@/lib/utils/logger';
import {
  getAssistantAccessConfig,
  setAssistantAccessConfig,
} from '@/lib/xplaneServices/dataService/config';
import { CLAUDE_BUNDLE_FILE, buildClaudeBundle } from './claudeBundle';
import { clientConfigLocation } from './clientConfig';
import {
  type AssistantAddKind,
  type AssistantClientKind,
  ClientActivity,
  clientKind,
  describeRequest,
} from './clients';
import {
  ASSISTANT_CLIENTS,
  ASSISTANT_CLIENT_IDS,
  type AssistantClientId,
  assistantOneClick,
} from './connect';
import { AssistantServer } from './server';
import type { AssistantCommand, AssistantTool, AssistantToolOutcome } from './tools';
import {
  ASSISTANT_HOST,
  ASSISTANT_PATH,
  type AssistantAccessStatus,
  type AssistantConnectResult,
} from './types';

/** Longest a tool waits for the window: a flight change in a running X-Plane takes a while. */
const COMMAND_TIMEOUT_MS = 150_000;
/** Widest screenshot handed to the assistant, in pixels. */
const SCREENSHOT_MAX_WIDTH = 1600;

export interface AssistantAccessDeps {
  appVersion: string;
  /** The main window, or null when it is closed (macOS keeps the app running). */
  getWindow: () => BrowserWindow | null;
  analytics: {
    track: (
      event: 'assistant_access_toggled' | 'assistant_connected' | 'assistant_app_added',
      props:
        | { enabled: boolean }
        | { client: AssistantClientKind }
        | { client: AssistantAddKind; result: AssistantConnectResult }
    ) => void;
    /** Totals since the app started; the session summary keeps the last ones. */
    recordAssistantUse: (toolCalls: number, clients: number) => void;
  };
}

/** The Settings page hears about activity at most this often. */
const STATUS_PUBLISH_MS = 2_000;

interface Pending {
  resolve: (outcome: AssistantToolOutcome) => void;
  webContentsId: number;
}

let server: AssistantServer | null = null;
let deps: AssistantAccessDeps | null = null;
let lastError: string | undefined;
let nextId = 1;
const pending = new Map<number, Pending>();
const activity = new ClientActivity();
let lastPublishedAt = 0;

export function getAssistantStatus(): AssistantAccessStatus {
  const config = getAssistantAccessConfig();
  const running = server?.isRunning() ?? false;
  return {
    enabled: config.enabled,
    running,
    port: config.port,
    token: config.token,
    url: running ? `http://${ASSISTANT_HOST}:${config.port}${ASSISTANT_PATH}` : '',
    clients: running ? activity.active() : [],
    error: lastError,
  };
}

function publishStatus(): void {
  broadcast('assistant:statusChanged', getAssistantStatus());
}

function onRequest(message: unknown, userAgent: string | undefined): void {
  const newClient = activity.record(describeRequest(message, userAgent));
  if (newClient) deps?.analytics.track('assistant_connected', { client: clientKind(newClient) });
  const totals = activity.totals();
  deps?.analytics.recordAssistantUse(totals.toolCalls, totals.clients);
  if (newClient || Date.now() - lastPublishedAt > STATUS_PUBLISH_MS) {
    lastPublishedAt = Date.now();
    publishStatus();
  }
}

function liveWindow(): BrowserWindow | null {
  const win = deps?.getWindow() ?? null;
  return win && !win.isDestroyed() ? win : null;
}

async function screenshot(): Promise<AssistantToolOutcome> {
  const win = liveWindow();
  if (!win) return { ok: false, error: 'X-Dispatch has no open window.' };
  const image = await win.webContents.capturePage();
  const { width } = image.getSize();
  const sized =
    width > SCREENSHOT_MAX_WIDTH ? image.resize({ width: SCREENSHOT_MAX_WIDTH }) : image;
  return {
    ok: true,
    image: { base64: sized.toJPEG(80).toString('base64'), mimeType: 'image/jpeg' },
  };
}

function runInWindow(command: AssistantCommand): Promise<AssistantToolOutcome> {
  const win = liveWindow();
  if (!win) return Promise.resolve({ ok: false, error: 'X-Dispatch has no open window.' });
  const id = nextId++;
  const answer = new Promise<AssistantToolOutcome>((resolve) => {
    pending.set(id, { resolve, webContentsId: win.webContents.id });
    win.webContents.send('assistant:command', { id, command });
  });
  return withTimeout(answer, COMMAND_TIMEOUT_MS, 'The window')
    .catch((): AssistantToolOutcome => ({ ok: false, error: 'X-Dispatch did not answer in time.' }))
    .finally(() => pending.delete(id));
}

async function callTool(
  tool: AssistantTool,
  args: Record<string, unknown>
): Promise<AssistantToolOutcome> {
  logger.main.info(`Assistant tool: ${tool.name}`);
  try {
    if (tool.runsIn === 'main') return await screenshot();
    return await runInWindow({ name: tool.name, args } as AssistantCommand);
  } catch (err) {
    logger.main.warn(`Assistant tool ${tool.name} failed: ${(err as Error).message}`);
    return { ok: false, error: 'X-Dispatch could not do that.' };
  }
}

async function startServer(): Promise<void> {
  if (!deps || server) return;
  // Saving makes the token on first use.
  const config = setAssistantAccessConfig({});
  const instance = new AssistantServer({
    appVersion: deps.appVersion,
    callTool,
    getToken: () => getAssistantAccessConfig().token,
    onRequest,
    log: { info: (m) => logger.main.info(m), warn: (m) => logger.main.warn(m) },
  });
  try {
    await instance.start(config.port);
    server = instance;
    lastError = undefined;
  } catch (err) {
    lastError = (err as Error).message;
    logger.main.warn(`Assistant server failed to start: ${lastError}`);
  }
}

export async function stopAssistantAccess(): Promise<void> {
  const instance = server;
  server = null;
  for (const entry of pending.values()) {
    entry.resolve({ ok: false, error: 'AI assistant access was turned off.' });
  }
  pending.clear();
  activity.clear();
  await instance?.stop();
}

async function setEnabled(enabled: boolean): Promise<AssistantAccessStatus> {
  if (getAssistantAccessConfig().enabled !== enabled) {
    deps?.analytics.track('assistant_access_toggled', { enabled });
  }
  setAssistantAccessConfig({ enabled });
  if (enabled) await startServer();
  else {
    lastError = undefined;
    await stopAssistantAccess();
  }
  publishStatus();
  return getAssistantStatus();
}

/** The folder an assistant app keeps its settings in; null for one set up from the terminal. */
function clientConfigDir(id: AssistantClientId): string | null {
  const location = clientConfigLocation(id);
  if (!location) return null;
  const base = location.base === 'home' ? os.homedir() : app.getPath('appData');
  return path.join(base, ...location.folders);
}

/**
 * "Add to <app>": hands the app its own install link, or Claude Desktop an extension file.
 * Either way the app shows what is being added and the pilot confirms there.
 */
async function connectApp(id: AssistantClientId): Promise<AssistantConnectResult> {
  const status = getAssistantStatus();
  const how = assistantOneClick(id, process.platform);
  if (!how || !status.running) return 'failed';
  try {
    if (how === 'bundle') {
      const configDir = clientConfigDir(id);
      const installed = configDir && (await fs.promises.stat(configDir).catch(() => null));
      if (!installed) return 'not_installed';
      // The file holds the key, so it is kept to this user and written fresh each time.
      const dir = path.join(app.getPath('temp'), 'x-dispatch-assistant');
      await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
      const file = path.join(dir, CLAUDE_BUNDLE_FILE);
      await fs.promises.writeFile(file, buildClaudeBundle(status, app.getVersion()), {
        mode: 0o600,
      });
      const error = await shell.openPath(file);
      if (error) {
        logger.main.warn(`Assistant: could not open the Claude Desktop bundle: ${error}`);
        return 'failed';
      }
      return 'opened';
    }
    const link = ASSISTANT_CLIENTS.find((client) => client.id === id)?.installLink?.(status);
    if (!link) return 'failed';
    // Linux has no dependable answer to "which program opens this link", so it is tried.
    if (process.platform !== 'linux' && !app.getApplicationNameForProtocol(link)) {
      return 'not_installed';
    }
    await shell.openExternal(link);
    return 'opened';
  } catch (err) {
    logger.main.warn(`Assistant: adding to ${id} failed: ${(err as Error).message}`);
    return 'failed';
  }
}

export function initAssistantAccess(d: AssistantAccessDeps): void {
  deps = d;
  handle('assistant:getStatus', () => getAssistantStatus());
  handle('assistant:setEnabled', (_e, enabled: boolean) => setEnabled(enabled === true));
  handle('assistant:resetToken', () => {
    // 32 random bytes; every assistant has to be connected again.
    setAssistantAccessConfig({ token: '' });
    publishStatus();
    return getAssistantStatus();
  });
  // The window names an app, never a path: the folder is worked out here.
  handle('assistant:openConfigFolder', async (_e, id: unknown) => {
    if (!ASSISTANT_CLIENT_IDS.includes(id as AssistantClientId)) return false;
    const dir = clientConfigDir(id as AssistantClientId);
    if (!dir) return false;
    const stat = await fs.promises.stat(dir).catch(() => null);
    if (!stat?.isDirectory()) return false;
    return (await shell.openPath(dir)) === '';
  });
  // The window names an app, never a link or a file: both are made here.
  handle('assistant:connectApp', async (_e, id: unknown): Promise<AssistantConnectResult> => {
    if (!ASSISTANT_CLIENT_IDS.includes(id as AssistantClientId)) return 'failed';
    const result = await connectApp(id as AssistantClientId);
    const kind = clientKind(id as string);
    if (kind !== 'claude_code' && kind !== 'other') {
      deps?.analytics.track('assistant_app_added', { client: kind, result });
    }
    return result;
  });
  handle('assistant:result', (event, id: number, outcome: AssistantToolOutcome) => {
    const entry = pending.get(id);
    // Only the window the command went to may answer it.
    if (!entry || entry.webContentsId !== event.sender.id) return;
    pending.delete(id);
    entry.resolve(outcome);
  });
  if (getAssistantAccessConfig().enabled) void startServer();
}
