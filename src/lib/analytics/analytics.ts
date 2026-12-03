import type { Seconds } from '@/types/units';
import { sanitizeEvent } from './events';

type PropertyValue = string | number | boolean | null;
type Properties = Record<string, PropertyValue>;

export interface AnalyticsClient {
  capture(message: {
    distinctId: string;
    event: string;
    properties: Properties;
    timestamp?: Date;
  }): void;
  shutdown(timeoutMs?: number): Promise<void>;
}

/** A finished session, stored at quit and reported on the next launch. */
export interface PendingSession {
  durationSeconds: Seconds;
  endedAt: string;
  appVersion: string;
  /** Most tablets connected at once during the session; absent when none. */
  tabletClientsPeak?: number;
  /** Tool calls AI assistants made during the session; absent when none. */
  assistantToolCalls?: number;
  /** Different AI assistants that connected during the session; absent when none. */
  assistantClients?: number;
}

/** An event tracked while the app was quitting, stored and sent on the next launch. */
export interface PendingEvent {
  event: string;
  properties: Properties;
  timestamp: string;
}

export interface TrackOptions {
  /** The event was sent by the UI running on another device (tablet access). */
  remote?: boolean;
}

export interface AnalyticsDeps {
  /** False in dev and E2E builds: nothing is ever sent. */
  enabled: boolean;
  /** Anonymous install ID, or null when consent is not granted. */
  getInstallId: () => string | null;
  createClient: () => AnalyticsClient;
  baseProperties: () => Properties;
  /** Returns and clears the session saved by the previous run. */
  takePendingSession: () => PendingSession | null;
  /** Synchronously persists the session that just ended. */
  savePendingSession: (session: PendingSession) => void;
  /** Returns and clears the events held back by the previous quit. */
  takePendingEvents: () => PendingEvent[];
  /** Synchronously persists the events held back while quitting. */
  savePendingEvents: (events: PendingEvent[]) => void;
  appVersion: () => string;
  now?: () => number;
}

const SHUTDOWN_TIMEOUT_MS = 1_000;
/** Bounds the config file; a quit reports a handful of events at most. */
const MAX_PENDING_EVENTS = 20;

/**
 * Usage analytics core. Every capture re-checks consent, so withdrawing it in
 * Settings takes effect immediately without restarting. Nothing here ever
 * blocks app quit: the session length is saved to disk and sent next launch,
 * and so is anything tracked once the quit has begun (the renderer reports what
 * it had open while it unloads, after `before-quit` has stopped the client).
 */
export function createAnalytics(deps: AnalyticsDeps) {
  const now = deps.now ?? Date.now;
  let client: AnalyticsClient | null = null;
  let sessionStartedAt: number | null = null;
  let tabletClientsPeak = 0;
  let assistantToolCalls = 0;
  let assistantClients = 0;
  let quitting = false;
  let heldAtQuit: PendingEvent[] = [];

  function capture(event: string, properties: Properties = {}, timestamp?: Date): void {
    if (!deps.enabled) return;
    const distinctId = deps.getInstallId();
    if (!distinctId) return;
    const merged: Properties = {
      ...deps.baseProperties(),
      ...properties,
      // Anonymous events: no person profile is created for the install ID.
      $process_person_profile: false,
    };
    if (quitting) {
      // The process may exit before a request completes; the next launch sends it.
      heldAtQuit = [
        ...heldAtQuit,
        { event, properties: merged, timestamp: (timestamp ?? new Date(now())).toISOString() },
      ].slice(-MAX_PENDING_EVENTS);
      deps.savePendingEvents(heldAtQuit);
      return;
    }
    client ??= deps.createClient();
    client.capture({ distinctId, event, properties: merged, ...(timestamp && { timestamp }) });
  }

  function startSession(): void {
    if (sessionStartedAt !== null) return;
    if (!deps.enabled || !deps.getInstallId()) return;
    quitting = false;
    heldAtQuit = [];
    sessionStartedAt = now();
    capture('app_started');
    const previous = deps.takePendingSession();
    // Works for every update path: the Windows auto-updater and manual installs alike.
    if (previous && previous.appVersion !== deps.appVersion()) {
      capture('app_updated', { from_version: previous.appVersion });
    }
    if (previous) {
      capture(
        'session_ended',
        {
          duration_seconds: previous.durationSeconds,
          $app_version: previous.appVersion,
          tablet_clients: previous.tabletClientsPeak ?? 0,
          assistant_tool_calls: previous.assistantToolCalls ?? 0,
          assistant_clients: previous.assistantClients ?? 0,
        },
        new Date(previous.endedAt)
      );
    }
    for (const held of deps.takePendingEvents()) {
      capture(held.event, held.properties, new Date(held.timestamp));
    }
  }

  function stopClient(): void {
    const stopping = client;
    client = null;
    void stopping?.shutdown(SHUTDOWN_TIMEOUT_MS).catch(() => {});
  }

  return {
    startSession,

    /** Validates against the allowlist; anything unknown or malformed is dropped. */
    track(event: unknown, properties?: unknown, options: TrackOptions = {}): void {
      const sanitized = sanitizeEvent(event, properties);
      if (sanitized) {
        capture(sanitized.event, { ...sanitized.properties, remote: options.remote === true });
      }
    },

    /** Current number of connected tablets; the session summary keeps the peak. */
    recordTabletClients(count: number): void {
      tabletClientsPeak = Math.max(tabletClientsPeak, count);
    },

    /** Totals of AI assistant use since the app started; the session summary carries them. */
    recordAssistantUse(toolCalls: number, clients: number): void {
      assistantToolCalls = toolCalls;
      assistantClients = clients;
    },

    /** Called after the stored consent changes. */
    onConsentChanged(granted: boolean): void {
      if (granted) {
        startSession();
        return;
      }
      sessionStartedAt = null;
      stopClient();
    },

    /** Synchronous; safe to call from `before-quit`. */
    endSession(): void {
      if (sessionStartedAt !== null && deps.getInstallId()) {
        deps.savePendingSession({
          durationSeconds: Math.round((now() - sessionStartedAt) / 1000),
          endedAt: new Date(now()).toISOString(),
          appVersion: deps.appVersion(),
          ...(tabletClientsPeak > 0 && { tabletClientsPeak }),
          ...(assistantToolCalls > 0 && { assistantToolCalls }),
          ...(assistantClients > 0 && { assistantClients }),
        });
      }
      sessionStartedAt = null;
      tabletClientsPeak = 0;
      assistantToolCalls = 0;
      assistantClients = 0;
      quitting = true;
      // Best effort for queued events; the process may exit before it finishes.
      stopClient();
    },
  };
}

export type Analytics = ReturnType<typeof createAnalytics>;
