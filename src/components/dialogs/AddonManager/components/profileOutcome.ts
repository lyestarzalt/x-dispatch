import type { TFunction } from 'i18next';
import { toast } from 'sonner';
import type { ApplyOutcome } from '@/lib/addonManager/profiles/types';

/** Says what an applied setup did, and what it could not do. */
export function reportApplyOutcome(t: TFunction, label: string, outcome: ApplyOutcome): void {
  const switched = Object.values(outcome.changed).reduce((sum, count) => sum + count, 0);
  toast.success(t('addonManager.profiles.applied', { name: label, count: switched }));
  if (outcome.locked.length > 0) {
    toast.warning(t('addonManager.profiles.lockedLeft', { count: outcome.locked.length }));
  }
  if (outcome.failed.length > 0) {
    toast.error(
      t('addonManager.profiles.failedSome', {
        count: outcome.failed.length,
        names: outcome.failed.slice(0, 3).join(', '),
      })
    );
  }
  if (outcome.preferences === 'sim_running') {
    toast.warning(t('addonManager.profiles.preferencesSimRunning'));
  } else if (outcome.preferences === 'missing') {
    toast.warning(t('addonManager.profiles.preferencesMissing'));
  }
  if (outcome.simRunning) toast.info(t('addonManager.profiles.simRunning'));
}
