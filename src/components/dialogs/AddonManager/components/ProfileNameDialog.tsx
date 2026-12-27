import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import {
  type AddonProfile,
  PROFILE_MODULES,
  PROFILE_NAME_MAX,
  type PreferenceSet,
  type ProfileModule,
} from '@/lib/addonManager/profiles/types';
import { errorMessage } from '@/lib/utils/errors';
import { toastError } from '@/lib/utils/toastError';
import {
  usePreferenceSetSave,
  useProfileCreate,
  useProfileUpdate,
} from '@/queries/useAddonManager';

/** The preferences choice of a profile that leaves X-Plane's settings alone. */
export const NO_PREFERENCES = 'none';

/** What is being named: a new profile, a profile to rename, or a new preferences set. */
export type ProfileNameRequest =
  { kind: 'profile' } | { kind: 'rename'; profile: AddonProfile } | { kind: 'preferences' };

interface ProfileNameDialogProps {
  request: ProfileNameRequest;
  preferenceSets: PreferenceSet[];
  onClose: () => void;
}

/** Mounted per request, so its fields start from that request. */
export function ProfileNameDialog({ request, preferenceSets, onClose }: ProfileNameDialogProps) {
  const { t } = useTranslation();
  const create = useProfileCreate();
  const update = useProfileUpdate();
  const savePreferences = usePreferenceSetSave();
  const [name, setName] = useState(request.kind === 'rename' ? request.profile.name : '');
  const [modules, setModules] = useState<ProfileModule[]>([...PROFILE_MODULES]);
  const [preferenceSetId, setPreferenceSetId] = useState(NO_PREFERENCES);
  const saving = create.isPending || update.isPending || savePreferences.isPending;

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    try {
      if (request.kind === 'profile') {
        await create.mutateAsync({
          name: trimmed,
          modules,
          preferenceSetId: preferenceSetId === NO_PREFERENCES ? null : preferenceSetId,
        });
      } else if (request.kind === 'rename') {
        await update.mutateAsync({ id: request.profile.id, patch: { name: trimmed } });
      } else {
        await savePreferences.mutateAsync(trimmed);
      }
      onClose();
    } catch (e) {
      toastError(
        'addon_manager',
        { action: request.kind === 'preferences' ? 'preferences_save' : 'profile_save', cause: e },
        errorMessage(e)
      );
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(`addonManager.profiles.dialog.${request.kind}.title`)}</DialogTitle>
          <DialogDescription>
            {t(`addonManager.profiles.dialog.${request.kind}.description`)}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="addon-profile-name">{t('addonManager.profiles.name')}</Label>
            <Input
              id="addon-profile-name"
              value={name}
              maxLength={PROFILE_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSave();
              }}
              autoFocus
            />
          </div>
          {request.kind === 'profile' && (
            <>
              <fieldset className="space-y-2">
                <legend className="xp-label">{t('addonManager.profiles.covers')}</legend>
                {PROFILE_MODULES.map((module) => (
                  <label key={module} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={modules.includes(module)}
                      onCheckedChange={(checked) =>
                        setModules((current) =>
                          checked === true
                            ? [...current, module]
                            : current.filter((item) => item !== module)
                        )
                      }
                    />
                    {t(`addonManager.profiles.module.${module}`)}
                  </label>
                ))}
              </fieldset>
              {preferenceSets.length > 0 && (
                <div className="space-y-1.5">
                  <Label>{t('addonManager.profiles.preferences')}</Label>
                  <Select value={preferenceSetId} onValueChange={setPreferenceSetId}>
                    <SelectTrigger>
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
                </div>
              )}
            </>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={
              !name.trim() || (request.kind === 'profile' && modules.length === 0) || saving
            }
          >
            {saving ? <Spinner /> : t('common.save')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
