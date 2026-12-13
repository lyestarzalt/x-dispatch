import { DISCORD_INVITE, PROJECT_WEBSITE } from '@/config/links';
import { errorMessage } from '@/lib/utils/errors';
import type { Milliseconds } from '@/types/units';
import { PRESENCE_OFF, type PresenceRequest, samePresenceRequest } from './activity';

/** The "X-Dispatch" application on Discord; its name is what follows "Playing". Not a secret. */
export const DISCORD_CLIENT_ID = '1581659964215136378';

/** Read by other people on Discord, so they are not translated. */
const BUTTONS = [
  { label: 'Get X-Dispatch', url: PROJECT_WEBSITE },
  { label: 'Join the Discord', url: DISCORD_INVITE },
];

/** Discord not running is the normal case: look again this often, quietly. */
const RETRY_DELAY_MS: Milliseconds = 30_000;

/**
 * The activity as the Discord package takes it. No image is named: Discord then
 * shows the application's own icon, set on its page in the developer portal.
 */
export interface PresenceActivity {
  details?: string;
  state?: string;
  startTimestamp: Milliseconds;
  buttons: { label: string; url: string }[];
  instance: boolean;
}

/** One connection to the Discord desktop client; `discordConnection.ts` makes the real one. */
export interface PresenceConnection {
  /** Rejects when Discord is not running. */
  connect: () => Promise<void>;
  setActivity: (activity: PresenceActivity) => Promise<void>;
  clearActivity: () => Promise<void>;
  destroy: () => Promise<void>;
  /** Discord quit or dropped the connection. */
  onDisconnected: (callback: () => void) => void;
}

export interface PresenceLog {
  info: (message: string) => void;
  warn: (message: string) => void;
  debug: (message: string) => void;
}

export interface DiscordPresenceOptions {
  /** Start of the session; Discord counts the elapsed time from it. */
  startedAtMs: Milliseconds;
  createConnection: () => PresenceConnection;
  log: PresenceLog;
  retryDelayMs?: Milliseconds;
}

export function presenceActivity(
  request: PresenceRequest,
  startedAtMs: Milliseconds
): PresenceActivity {
  return {
    ...(request.details ? { details: request.details } : {}),
    ...(request.state ? { state: request.state } : {}),
    startTimestamp: startedAtMs,
    buttons: BUTTONS,
    instance: false,
  };
}

/**
 * Keeps the pilot's Discord profile showing the app while it runs. It talks
 * only to the Discord desktop client on this machine, which publishes the
 * activity itself. Without Discord running it looks again every 30 s; when
 * Discord quits it goes back to looking.
 */
export class DiscordPresence {
  private request: PresenceRequest = PRESENCE_OFF;
  private connection: PresenceConnection | null = null;
  private connecting = false;
  private retryTimer: NodeJS.Timeout | null = null;
  private disposed = false;
  /** A missing Discord is logged once, not on every retry. */
  private notFoundLogged = false;

  constructor(private readonly options: DiscordPresenceOptions) {}

  set(request: PresenceRequest): void {
    if (this.disposed || samePresenceRequest(request, this.request)) return;
    this.request = request;
    if (!request.enabled) {
      this.cancelRetry();
      this.notFoundLogged = false;
      const connection = this.connection;
      this.connection = null;
      if (connection) {
        void connection
          .clearActivity()
          .catch(() => undefined)
          .then(() => connection.destroy())
          .catch(() => undefined);
      }
      return;
    }
    if (this.connection) this.push(this.connection);
    else if (!this.connecting) void this.connect();
  }

  /** On quit: Discord drops the activity itself when the connection closes. */
  dispose(): void {
    this.disposed = true;
    this.cancelRetry();
    const connection = this.connection;
    this.connection = null;
    void connection?.destroy().catch(() => undefined);
  }

  private async connect(): Promise<void> {
    this.cancelRetry();
    this.connecting = true;
    const connection = this.options.createConnection();
    try {
      await connection.connect();
    } catch (error) {
      this.connecting = false;
      void connection.destroy().catch(() => undefined);
      if (!this.notFoundLogged) {
        this.options.log.debug(`Discord presence: Discord not found (${errorMessage(error)})`);
        this.notFoundLogged = true;
      }
      if (this.wanted()) this.scheduleRetry();
      return;
    }
    this.connecting = false;
    if (!this.wanted()) {
      void connection.destroy().catch(() => undefined);
      return;
    }
    this.connection = connection;
    this.notFoundLogged = false;
    this.options.log.info('Discord presence: connected');
    connection.onDisconnected(() => {
      if (this.connection !== connection) return;
      this.connection = null;
      this.options.log.info('Discord presence: Discord went away');
      if (this.wanted()) this.scheduleRetry();
    });
    this.push(connection);
  }

  private wanted(): boolean {
    return !this.disposed && this.request.enabled;
  }

  private push(connection: PresenceConnection): void {
    connection
      .setActivity(presenceActivity(this.request, this.options.startedAtMs))
      .catch((error: unknown) =>
        this.options.log.warn(`Discord presence: activity refused (${errorMessage(error)})`)
      );
  }

  private scheduleRetry(): void {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.wanted() && !this.connection && !this.connecting) void this.connect();
    }, this.options.retryDelayMs ?? RETRY_DELAY_MS);
    // Never keeps the app alive on quit.
    this.retryTimer.unref();
  }

  private cancelRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }
}
