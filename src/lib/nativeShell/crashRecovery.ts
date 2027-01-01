/** A second crash inside this window means reloading is not fixing it. */
export const CRASH_LOOP_WINDOW_MS = 60_000;

export type CrashDecision = 'reload' | 'ask';

/** Reload a crashed renderer once; ask the user instead of looping when it keeps crashing. */
export function createCrashRecovery() {
  let lastCrashAt: number | null = null;
  return {
    onCrash(now: number): CrashDecision {
      const recent = lastCrashAt !== null && now - lastCrashAt < CRASH_LOOP_WINDOW_MS;
      lastCrashAt = now;
      return recent ? 'ask' : 'reload';
    },
  };
}

export type RendererGoneAction = 'ignore' | 'reopen' | 'report';

/**
 * What to do when the main window's renderer process ends. A reload the pilot asked for
 * from the "not responding" dialog ends it as "crashed" with exit code 2 on Windows and as
 * "killed" elsewhere, so the request counts whatever the reason (Sentry X-DISPATCH-5D).
 */
export function rendererGoneAction(gone: {
  reason: string;
  quitting: boolean;
  reloadRequested: boolean;
}): RendererGoneAction {
  if (gone.reason === 'clean-exit' || gone.quitting || gone.reloadRequested) return 'ignore';
  // The OS or the user ended it: open the window again, nothing of ours went wrong.
  return gone.reason === 'killed' ? 'reopen' : 'report';
}
