import { useEffect } from 'react';
import type { AddonManagerAction } from '@/lib/addonManager/managerActions';
import { useAppStore } from '@/stores/appStore';

/** Runs `run` once when the add-on manager was opened for `action`, then forgets the request. */
export function usePendingAddonAction(action: AddonManagerAction, run: () => void): void {
  const pending = useAppStore((s) => s.pendingAddonAction);
  useEffect(() => {
    if (pending !== action) return;
    useAppStore.getState().clearPendingAddonAction();
    run();
  }, [pending, action, run]);
}
