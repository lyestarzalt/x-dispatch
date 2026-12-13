import type { LoadingProgress } from '@/types/xplane';
import { stepBucket } from './buckets';
import type { AnalyticsRescanKind, AnalyticsStepBucket } from './events';

/** Moments of a start, on the window's own clock (`performance.now()`, ms since page load). */
export type StartupPoint = 'loading_started' | 'status_known' | 'data_ready' | 'airports_listed';

export type StartupSteps = Partial<
  Record<'boot' | 'check' | 'load' | 'airports', AnalyticsStepBucket>
>;

const points: Partial<Record<StartupPoint, number>> = {};

/** Records a moment of this start. The first call for a point is the one kept. */
export function markStartup(point: StartupPoint, atMs: number = performance.now()): void {
  points[point] ??= atMs;
}

/**
 * How long each step of a start took, for `app_ready`: the page up to the
 * loading screen asking for data (`boot`), the wait for the cache check
 * (`check`), reading whatever had changed (`load`) and fetching the airport
 * list (`airports`). A step whose two ends were not both recorded is left out.
 */
export function startupSteps(at: Partial<Record<StartupPoint, number>> = points): StartupSteps {
  const steps: StartupSteps = {};
  const between = (from: number | undefined, to: number | undefined) =>
    from === undefined || to === undefined ? undefined : stepBucket(Math.max(0, to - from));
  const boot = at.loading_started === undefined ? undefined : stepBucket(at.loading_started);
  const check = between(at.loading_started, at.status_known);
  const load = between(at.status_known, at.data_ready);
  const airports = between(at.data_ready, at.airports_listed);
  if (boot) steps.boot = boot;
  if (check) steps.check = check;
  if (load) steps.load = load;
  if (airports) steps.airports = airports;
  return steps;
}

/**
 * What a start is reading again, from the loading screen's progress: every
 * airport once the global file is read, only the scenery packs otherwise.
 * `previous` is what earlier progress said; a full read is never downgraded.
 */
export function rescanKindOf(
  progress: Pick<LoadingProgress, 'step' | 'messageKey'>,
  previous: AnalyticsRescanKind | null
): AnalyticsRescanKind | null {
  if (progress.step !== 'airports' || previous === 'airports_full') return previous;
  if (progress.messageKey === 'loading.messages.globalAirports') return 'airports_full';
  if (progress.messageKey === 'loading.messages.customScenery') return 'scenery_only';
  return previous;
}
