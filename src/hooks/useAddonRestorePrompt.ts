import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { shouldOfferRestore } from '@/lib/addonManager/profiles/launchChoice';
import { errorMessage } from '@/lib/utils/errors';
import { toastError } from '@/lib/utils/toastError';
import { useXPlaneStatus } from '@/queries';
import { useAddonProfiles, useProfileRestorePrevious } from '@/queries/useAddonManager';

/**
 * After a flight flown with a profile or with only its own scenery, offers to put the
 * add-ons back as they were, once X-Plane has closed. Asked, never done unasked: the pilot
 * may be about to fly the next leg with the same setup.
 */
export function useAddonRestorePrompt(enabled: boolean): void {
  const { t } = useTranslation();
  const { data: state } = useAddonProfiles(enabled);
  const hasPrevious = state?.hasPrevious ?? false;
  // Watching X-Plane only matters while there is something to put back.
  const { data: isRunning = false } = useXPlaneStatus({ enabled: enabled && hasPrevious });
  const { mutateAsync: restore } = useProfileRestorePrevious();
  const wasRunning = useRef(false);

  useEffect(() => {
    const offer = shouldOfferRestore(wasRunning.current, isRunning, hasPrevious);
    wasRunning.current = isRunning;
    if (!offer) return;
    toast(t('addonManager.profiles.restorePrompt'), {
      duration: 30_000,
      action: {
        label: t('addonManager.profiles.putBack'),
        onClick: () => {
          restore()
            .then(() => toast.success(t('addonManager.profiles.restored')))
            .catch((e: unknown) =>
              toastError('addon_manager', { action: 'profile_apply', cause: e }, errorMessage(e))
            );
        },
      },
    });
  }, [isRunning, hasPrevious, restore, t]);
}
