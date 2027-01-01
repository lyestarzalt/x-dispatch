import { describe, expect, it } from 'vitest';
import { CRASH_LOOP_WINDOW_MS, createCrashRecovery, rendererGoneAction } from './crashRecovery';

describe('createCrashRecovery', () => {
  it('reloads silently on the first crash', () => {
    const recovery = createCrashRecovery();
    expect(recovery.onCrash(1_000)).toBe('reload');
  });

  it('asks the user when the renderer crashes again within the window', () => {
    const recovery = createCrashRecovery();
    recovery.onCrash(1_000);
    expect(recovery.onCrash(1_000 + CRASH_LOOP_WINDOW_MS - 1)).toBe('ask');
  });

  it('reloads silently again once the window has passed', () => {
    const recovery = createCrashRecovery();
    recovery.onCrash(1_000);
    expect(recovery.onCrash(1_000 + CRASH_LOOP_WINDOW_MS)).toBe('reload');
  });

  it('keeps asking while crashes keep coming close together', () => {
    const recovery = createCrashRecovery();
    recovery.onCrash(0);
    expect(recovery.onCrash(10_000)).toBe('ask');
    expect(recovery.onCrash(20_000)).toBe('ask');
  });
});

describe('rendererGoneAction', () => {
  const base = { quitting: false, reloadRequested: false };

  it('files nothing for the reload the pilot asked for, whatever reason the system gives', () => {
    expect(rendererGoneAction({ ...base, reason: 'crashed', reloadRequested: true })).toBe(
      'ignore'
    );
    expect(rendererGoneAction({ ...base, reason: 'killed', reloadRequested: true })).toBe('ignore');
  });

  it('ignores a clean exit and anything during a quit', () => {
    expect(rendererGoneAction({ ...base, reason: 'clean-exit' })).toBe('ignore');
    expect(rendererGoneAction({ ...base, reason: 'crashed', quitting: true })).toBe('ignore');
  });

  it('reopens the window after a kill and reports a real crash', () => {
    expect(rendererGoneAction({ ...base, reason: 'killed' })).toBe('reopen');
    expect(rendererGoneAction({ ...base, reason: 'crashed' })).toBe('report');
    expect(rendererGoneAction({ ...base, reason: 'oom' })).toBe('report');
  });
});
