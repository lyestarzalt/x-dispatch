import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, CheckCircle2, X } from 'lucide-react';
import { NavigraphSignInDialog } from '@/components/dialogs/NavigraphSignInDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useIsRemoteClient } from '@/hooks/useIsRemoteClient';
import { describeSimbriefError } from '@/lib/simbrief/fetchError';
import { isSimbriefUser } from '@/lib/simbrief/ofp';
import { cn } from '@/lib/utils/helpers';
import { useNavigraphSignOut, useNavigraphStatus } from '@/queries/useNavigraphQuery';
import { useSimbriefFetch, useSimbriefFlightplans } from '@/queries/useSimbriefQuery';
import { useSettingsStore } from '@/stores/settingsStore';
import {
  SettingsHeader,
  SettingsLinkRow,
  SettingsNote,
  SettingsRow,
  SettingsSectionBlock,
} from '../primitives';
import type { SettingsSectionProps } from '../types';
import { FmsExportTargets } from './SimbriefSection/FmsExportTargets';

const SIMBRIEF_URL = 'https://www.simbrief.com';

export default function SimbriefSection({ className }: SettingsSectionProps) {
  const { t } = useTranslation();
  const { simbrief, updateSimbriefSettings } = useSettingsStore();
  const [localPilotId, setLocalPilotId] = useState(simbrief.pilotId);
  const fetchMutation = useSimbriefFetch({ track: false });
  const isRemoteClient = useIsRemoteClient();
  const navigraph = useNavigraphStatus();
  const signOut = useNavigraphSignOut();
  const [signInOpen, setSignInOpen] = useState(false);
  // Navigraph's token names no account, so the profile is the Pilot ID on the pilot's own plans.
  const { data: recent = [] } = useSimbriefFlightplans(navigraph.signedIn);
  const accountPilotId = recent.find((flight) => flight.pilotId)?.pilotId;

  const trimmed = localPilotId.trim();
  const hasChanges = trimmed !== simbrief.pilotId;
  const isValid = trimmed === '' || isSimbriefUser(trimmed);

  const handleSave = () => {
    updateSimbriefSettings({ pilotId: trimmed });
  };

  const handleTest = () => {
    if (trimmed) {
      fetchMutation.mutate(trimmed);
    }
  };

  return (
    <div className={cn('space-y-6', className)}>
      <SettingsHeader tab="simbrief" description={t('settings.simbrief.description')} />

      {/* Navigraph account: the sign-in lives on the PC, so a tablet does not show it. */}
      {!isRemoteClient && (
        <SettingsSectionBlock
          title={t('settings.simbrief.account.heading')}
          description={
            navigraph.signedIn
              ? t('settings.simbrief.account.usedFor')
              : t('settings.simbrief.account.description')
          }
        >
          {navigraph.signedIn ? (
            <SettingsRow
              title={
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="text-success h-4 w-4 shrink-0" />
                  {navigraph.username
                    ? t('settings.simbrief.account.signedInAs', { name: navigraph.username })
                    : t('settings.simbrief.account.signedIn')}
                </span>
              }
              description={
                accountPilotId
                  ? t('settings.simbrief.account.pilotId', { id: accountPilotId })
                  : undefined
              }
            >
              <Button
                variant="outline"
                size="sm"
                onClick={() => signOut.mutate()}
                disabled={signOut.isPending}
              >
                {t('settings.simbrief.account.signOut')}
              </Button>
            </SettingsRow>
          ) : (
            <SettingsRow title={t('settings.simbrief.account.signedOut')}>
              <Button size="sm" onClick={() => setSignInOpen(true)}>
                {t('settings.simbrief.account.signIn')}
              </Button>
            </SettingsRow>
          )}
          <NavigraphSignInDialog open={signInOpen} onOpenChange={setSignInOpen} />
        </SettingsSectionBlock>
      )}

      {/* Pilot ID: only what is used without a sign-in, so a signed-in pilot is not asked. */}
      {!navigraph.signedIn && (
        <SettingsSectionBlock
          title={t('settings.simbrief.pilotId')}
          description={
            isRemoteClient
              ? t('settings.simbrief.pilotIdHelp')
              : t('settings.simbrief.pilotIdWithoutSignIn')
          }
        >
          <div className="flex gap-2">
            <Input
              value={localPilotId}
              onChange={(e) => setLocalPilotId(e.target.value)}
              placeholder={t('settings.simbrief.pilotIdPlaceholder')}
              className="font-mono"
              maxLength={64}
              aria-invalid={!isValid}
            />
            <Button variant="outline" onClick={handleSave} disabled={!hasChanges || !isValid}>
              {t('common.save')}
            </Button>
            <Button
              variant="secondary"
              onClick={handleTest}
              disabled={!trimmed || !isValid || fetchMutation.isPending}
            >
              {fetchMutation.isPending && <Spinner className="" />}
              {fetchMutation.isSuccess && <Check className="text-success h-4 w-4" />}
              {fetchMutation.isError && <X className="text-destructive h-4 w-4" />}
              {t('common.test')}
            </Button>
          </div>

          {fetchMutation.isSuccess && (
            <div className="bg-success/10 text-success rounded-md p-3 text-sm">
              {t('settings.simbrief.testSuccessFull', {
                message: t('settings.simbrief.testSuccess'),
                origin: fetchMutation.data.origin.icao_code,
                destination: fetchMutation.data.destination.icao_code,
                aircraft: fetchMutation.data.aircraft.icao_code,
              })}
            </div>
          )}

          {fetchMutation.isError && (
            <div className="bg-destructive/10 text-destructive rounded-md p-3 text-sm">
              {describeSimbriefError(fetchMutation.error, t)}
            </div>
          )}

          <SettingsNote>{t('settings.simbrief.pilotIdNote')}</SettingsNote>
        </SettingsSectionBlock>
      )}

      {/* Where to get an account: no use to a pilot who is signed in to one. */}
      {!navigraph.signedIn && (
        <SettingsSectionBlock
          title={t('settings.simbrief.needAccount')}
          description={t('settings.simbrief.freeService')}
        >
          <SettingsLinkRow label={t('settings.simbrief.linkLabel')} href={SIMBRIEF_URL} />
        </SettingsSectionBlock>
      )}

      <FmsExportTargets />
    </div>
  );
}
