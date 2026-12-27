import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MoreHorizontal, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  type AddonProfile,
  PROFILE_MODULES,
  type PreferenceSet,
  setupCounts,
} from '@/lib/addonManager/profiles/types';
import type { AnalyticsErrorAction } from '@/lib/analytics/events';
import { errorMessage } from '@/lib/utils/errors';
import { formatDate } from '@/lib/utils/format';
import { toastError } from '@/lib/utils/toastError';
import {
  useAddonProfiles,
  usePreferenceSetApply,
  usePreferenceSetDelete,
  useProfileDelete,
  useProfileForgetPrevious,
  useProfileUpdate,
} from '@/queries/useAddonManager';
import { NO_PREFERENCES, ProfileNameDialog, type ProfileNameRequest } from './ProfileNameDialog';

type DeleteTarget = { kind: 'profile' | 'preferences'; id: string; name: string };

interface ManageProfilesDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Everything about profiles beyond picking one: rename, delete, the preferences set a
 * profile brings with it, and the preferences sets themselves.
 */
export function ManageProfilesDialog({ open, onClose }: ManageProfilesDialogProps) {
  const { t } = useTranslation();
  const { data: state } = useAddonProfiles(open);
  const update = useProfileUpdate();
  const removeProfile = useProfileDelete();
  const forgetPrevious = useProfileForgetPrevious();
  const applyPreferences = usePreferenceSetApply();
  const deletePreferences = usePreferenceSetDelete();
  const [naming, setNaming] = useState<ProfileNameRequest | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

  const profiles = state?.profiles ?? [];
  const preferenceSets = state?.preferenceSets ?? [];

  const fail = (action: AnalyticsErrorAction, cause: unknown) =>
    toastError('addon_manager', { action, cause }, errorMessage(cause));

  /** What a profile switches off, per kind of add-on, on one line. */
  const summary = (profile: AddonProfile): string => {
    const counts = setupCounts(profile);
    return PROFILE_MODULES.filter((module) => counts[module] !== undefined)
      .map((module) => t(`addonManager.profiles.off.${module}`, { count: counts[module] }))
      .join(', ');
  };

  const handleSetPreferences = async (profile: AddonProfile, value: string) => {
    try {
      await update.mutateAsync({
        id: profile.id,
        patch: { preferenceSetId: value === NO_PREFERENCES ? null : value },
      });
    } catch (e) {
      fail('profile_save', e);
    }
  };

  const handleApplyPreferences = async (set: PreferenceSet) => {
    try {
      await applyPreferences.mutateAsync(set.id);
      toast.success(t('addonManager.profiles.preferencesApplied', { name: set.name }));
    } catch (e) {
      fail('preferences_apply', e);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      if (deleteTarget.kind === 'profile') await removeProfile.mutateAsync(deleteTarget.id);
      else await deletePreferences.mutateAsync(deleteTarget.id);
    } catch (e) {
      fail('profile_delete', e);
    }
    setDeleteTarget(null);
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="flex max-h-[calc(100vh-3rem)] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle>{t('addonManager.profiles.manage')}</DialogTitle>
          <DialogDescription>{t('addonManager.profiles.description')}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto pr-1">
          <section className="space-y-3">
            <h4 className="xp-section-heading">{t('addonManager.profiles.heading')}</h4>
            {profiles.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t('addonManager.profiles.empty')}</p>
            ) : (
              <ul className="space-y-2">
                {profiles.map((profile) => (
                  <li key={profile.id} className="flex items-center gap-3 rounded-lg border p-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium" title={profile.name}>
                        {profile.name}
                      </p>
                      <p className="text-muted-foreground truncate text-xs">{summary(profile)}</p>
                    </div>
                    {preferenceSets.length > 0 && (
                      <Select
                        value={profile.preferenceSetId ?? NO_PREFERENCES}
                        onValueChange={(value) => handleSetPreferences(profile, value)}
                      >
                        <SelectTrigger
                          className="h-8 w-48 shrink-0 text-sm"
                          aria-label={t('addonManager.profiles.preferences')}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_PREFERENCES}>
                            {t('addonManager.profiles.keepPreferences')}
                          </SelectItem>
                          {preferenceSets.map((set) => (
                            <SelectItem key={set.id} value={set.id}>
                              {set.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="shrink-0"
                          aria-label={t('addonManager.profiles.more')}
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setNaming({ kind: 'rename', profile })}>
                          {t('addonManager.profiles.rename')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onSelect={() =>
                            setDeleteTarget({ kind: 'profile', id: profile.id, name: profile.name })
                          }
                        >
                          {t('common.delete')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </li>
                ))}
              </ul>
            )}
            {state?.hasPrevious && (
              <div className="flex items-center gap-3">
                <p className="text-muted-foreground min-w-0 flex-1 text-xs">
                  {t('addonManager.profiles.previousKept')}
                </p>
                <Button
                  variant="ghost"
                  size="xs"
                  className="shrink-0"
                  onClick={() => forgetPrevious.mutate()}
                >
                  {t('addonManager.profiles.forget')}
                </Button>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div>
              <h4 className="xp-section-heading">
                {t('addonManager.profiles.preferencesHeading')}
              </h4>
              <p className="text-muted-foreground mt-1 text-sm">
                {t('addonManager.profiles.preferencesDescription')}
              </p>
            </div>
            {preferenceSets.length > 0 && (
              <ul className="space-y-2">
                {preferenceSets.map((set) => (
                  <li key={set.id} className="flex items-center gap-3 rounded-lg border p-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium" title={set.name}>
                        {set.name}
                      </p>
                      <p className="text-muted-foreground truncate text-xs">
                        {t('addonManager.profiles.preferencesMeta', {
                          date: formatDate(new Date(set.createdAt)),
                          count: set.fileCount,
                        })}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      disabled={applyPreferences.isPending}
                      onClick={() => handleApplyPreferences(set)}
                    >
                      {t('addonManager.profiles.apply')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive shrink-0"
                      onClick={() =>
                        setDeleteTarget({ kind: 'preferences', id: set.id, name: set.name })
                      }
                    >
                      {t('common.delete')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => setNaming({ kind: 'preferences' })}
            >
              <Plus className="h-3.5 w-3.5" />
              {t('addonManager.profiles.savePreferences')}
            </Button>
            <p className="text-muted-foreground text-xs">
              {t('addonManager.profiles.backupsNote')}
            </p>
          </section>
        </div>

        {naming && (
          <ProfileNameDialog
            request={naming}
            preferenceSets={preferenceSets}
            onClose={() => setNaming(null)}
          />
        )}

        {/* Delete confirmation */}
        <Dialog
          open={deleteTarget !== null}
          onOpenChange={(isOpen) => !isOpen && setDeleteTarget(null)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('addonManager.profiles.deleteTitle')}</DialogTitle>
              <DialogDescription>
                {t('addonManager.profiles.deleteDescription', { name: deleteTarget?.name })}
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)}>
                {t('common.cancel')}
              </Button>
              <Button variant="destructive" size="sm" onClick={handleDelete}>
                {t('common.delete')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
