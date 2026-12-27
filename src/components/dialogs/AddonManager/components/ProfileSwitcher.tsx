import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Save, Settings2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PROFILE_MODULES } from '@/lib/addonManager/profiles/types';
import { errorMessage } from '@/lib/utils/errors';
import { toastError } from '@/lib/utils/toastError';
import {
  useAddonProfiles,
  useProfileApply,
  useProfileRecapture,
  useProfileRestorePrevious,
} from '@/queries/useAddonManager';
import { usePendingAddonAction } from '../usePendingAddonAction';
import { ManageProfilesDialog } from './ManageProfilesDialog';
import { ProfileNameDialog, type ProfileNameRequest } from './ProfileNameDialog';
import { reportApplyOutcome } from './profileOutcome';

const NEW_PROFILE: ProfileNameRequest = { kind: 'profile' };

/**
 * The profile in use, in the add-on manager's sidebar. A profile is the state of every tab
 * (scenery, aircraft, plugins, scripts): picking one applies it, Save writes the state back
 * into it. Renaming, deleting and preferences sets are behind the manage button.
 */
export function ProfileSwitcher() {
  const { t } = useTranslation();
  const { data: state } = useAddonProfiles();
  const apply = useProfileApply();
  const recapture = useProfileRecapture();
  const restorePrevious = useProfileRestorePrevious();
  const [naming, setNaming] = useState(false);
  const [managing, setManaging] = useState(false);
  usePendingAddonAction(
    'profiles',
    useCallback(() => setManaging(true), [])
  );

  const profiles = state?.profiles ?? [];
  const active = profiles.find((profile) => profile.id === state?.activeProfileId) ?? null;
  const busy = apply.isPending || recapture.isPending || restorePrevious.isPending;

  const handlePick = async (id: string) => {
    const profile = profiles.find((item) => item.id === id);
    if (!profile || profile.id === active?.id) return;
    try {
      reportApplyOutcome(t, profile.name, await apply.mutateAsync({ target: id, remember: true }));
    } catch (e) {
      toastError('addon_manager', { action: 'profile_apply', cause: e }, errorMessage(e));
    }
  };

  const handleSave = async () => {
    if (!active) return;
    try {
      await recapture.mutateAsync({
        id: active.id,
        modules: PROFILE_MODULES.filter((module) => active[module] !== null),
      });
      toast.success(t('addonManager.profiles.updated', { name: active.name }));
    } catch (e) {
      toastError('addon_manager', { action: 'profile_save', cause: e }, errorMessage(e));
    }
  };

  const handleRestore = async () => {
    try {
      reportApplyOutcome(
        t,
        t('addonManager.profiles.previousName'),
        await restorePrevious.mutateAsync()
      );
    } catch (e) {
      toastError('addon_manager', { action: 'profile_apply', cause: e }, errorMessage(e));
    }
  };

  return (
    <div className="border-border space-y-2 border-t p-3">
      <p className="xp-section-heading">{t('addonManager.profiles.label')}</p>
      {profiles.length === 0 ? (
        <p className="text-muted-foreground text-xs">{t('addonManager.profiles.intro')}</p>
      ) : (
        <Select value={active?.id ?? ''} onValueChange={handlePick} disabled={busy}>
          <SelectTrigger
            className="h-8 w-full text-sm"
            aria-label={t('addonManager.profiles.label')}
          >
            <SelectValue placeholder={t('addonManager.profiles.noneActive')} />
          </SelectTrigger>
          <SelectContent>
            {profiles.map((profile) => (
              <SelectItem key={profile.id} value={profile.id}>
                {profile.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <div className="flex items-center gap-1">
        {active && (
          <Button
            variant="outline"
            size="xs"
            className="min-w-0 flex-1"
            disabled={busy}
            onClick={handleSave}
            tooltip={t('addonManager.profiles.saveHint', { name: active.name })}
          >
            <Save className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t('common.save')}</span>
          </Button>
        )}
        <Button
          variant="outline"
          size="xs"
          className="min-w-0 flex-1"
          onClick={() => setNaming(true)}
          tooltip={t('addonManager.profiles.newHint')}
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t('addonManager.profiles.new')}</span>
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          onClick={() => setManaging(true)}
          tooltip={t('addonManager.profiles.manage')}
          aria-label={t('addonManager.profiles.manage')}
        >
          <Settings2 className="h-3.5 w-3.5" />
        </Button>
      </div>
      {state?.hasPrevious && (
        <Button
          variant="ghost"
          size="xs"
          className="text-muted-foreground w-full justify-start"
          disabled={busy}
          onClick={handleRestore}
          tooltip={t('addonManager.profiles.previousKept')}
        >
          <Undo2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t('addonManager.profiles.putBackPrevious')}</span>
        </Button>
      )}

      {naming && (
        <ProfileNameDialog
          request={NEW_PROFILE}
          preferenceSets={state?.preferenceSets ?? []}
          onClose={() => setNaming(false)}
        />
      )}
      <ManageProfilesDialog open={managing} onClose={() => setManaging(false)} />
    </div>
  );
}
