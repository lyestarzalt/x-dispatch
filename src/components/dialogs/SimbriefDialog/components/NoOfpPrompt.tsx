import { useTranslation } from 'react-i18next';
import { SimbriefLogo } from '@/components/ui/SimbriefLogo';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { describeSimbriefError } from '@/lib/simbrief/fetchError';

interface NoOfpPromptProps {
  /** A sign-in or a Pilot ID says whose latest OFP to read. */
  canFetch: boolean;
  pending: boolean;
  error: unknown;
  /** The sign-in lives on the PC; a tablet is not offered it. */
  canSignIn: boolean;
  onFetch: () => void;
  onOpenPlanner: () => void;
  onSignIn: () => void;
  onOpenSettings: () => void;
}

/**
 * What the SimBrief window shows with no OFP to read: why there is none and the one thing to
 * do about it (sign in, try again, or plan a flight in the planner).
 */
export function NoOfpPrompt({
  canFetch,
  pending,
  error,
  canSignIn,
  onFetch,
  onOpenPlanner,
  onSignIn,
  onOpenSettings,
}: NoOfpPromptProps) {
  const { t } = useTranslation();
  // "No plan on the account" is the ordinary empty case, not a failure to show in red.
  const noPlan = (error as { code?: unknown } | null)?.code === 'no_plan';
  const failed = !!error && !noPlan;

  return (
    <div className="flex flex-col items-center gap-5 px-2 py-4 text-center">
      <SimbriefLogo size="md" />
      {pending ? (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <Spinner />
          {t('simbrief.fetching')}
        </p>
      ) : (
        <>
          <div className="space-y-1.5">
            <p className={failed ? 'text-destructive text-sm' : 'text-sm'}>
              {failed
                ? describeSimbriefError(error, t)
                : canFetch
                  ? t('simbriefDialog.desk.latestNone')
                  : t('simbriefDialog.desk.latestNeedsAccount')}
            </p>
            <p className="text-muted-foreground text-sm">{t('simbriefDialog.desk.newWhere')}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {failed && (
              <Button variant="outline" size="sm" onClick={onFetch}>
                {t('simbrief.refetch')}
              </Button>
            )}
            {!canFetch && canSignIn && (
              <Button size="sm" onClick={onSignIn}>
                {t('settings.simbrief.account.signIn')}
              </Button>
            )}
            {!canFetch && (
              <Button variant="outline" size="sm" onClick={onOpenSettings}>
                {t('simbriefDialog.desk.settings')}
              </Button>
            )}
            <Button variant={canFetch ? 'default' : 'outline'} size="sm" onClick={onOpenPlanner}>
              {t('simbriefDialog.desk.openPlanner')}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
