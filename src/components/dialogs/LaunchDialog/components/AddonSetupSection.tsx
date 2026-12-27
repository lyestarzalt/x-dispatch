import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Package } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useFlightScenery } from '@/hooks/useFlightScenery';
import {
  ADDON_SETUP_FLIGHT,
  ADDON_SETUP_NONE,
  launchSetupTarget,
  sceneryUnderSetup,
} from '@/lib/addonManager/profiles/launchChoice';
import { airportSceneryWarnings } from '@/lib/addonManager/scenery/airportCheck';
import type { AddonManagerTab } from '@/lib/nativeShell/appUrl';
import { useAddonProfiles, useSceneryList } from '@/queries/useAddonManager';
import { useAppStore } from '@/stores/appStore';
import { useLaunchStore } from '@/stores/launchStore';

/** The add-on manager tab these checks send the pilot to. */
const SCENERY_TAB: AddonManagerTab = 'scenery';

interface AddonSetupSectionProps {
  /** The airport the flight starts at, for the scenery checks. */
  icao: string | null;
  isXPlaneRunning: boolean;
}

/**
 * Which add-ons X-Plane starts with: a saved profile or only the scenery the flight needs,
 * applied just before the sim is started. Below it, what the scenery list means for the
 * departure airport as it will stand after that.
 */
export function AddonSetupSection({ icao, isXPlaneRunning }: AddonSetupSectionProps) {
  const { t } = useTranslation();
  const choice = useLaunchStore((s) => s.addonSetup);
  const setChoice = useLaunchStore((s) => s.setAddonSetup);
  const openAddonManager = useAppStore((s) => s.openAddonManager);
  const { data: state } = useAddonProfiles();
  const { data: entries } = useSceneryList();
  const flight = useFlightScenery(entries);
  const profiles = useMemo(() => state?.profiles ?? [], [state]);

  const target = launchSetupTarget(choice, profiles, flight?.setup ?? null);
  // A profile deleted since, or "this flight" with no plan loaded, reads as no choice.
  const shown = target === null ? ADDON_SETUP_NONE : choice;
  const warnings = useMemo(
    () =>
      icao && entries
        ? airportSceneryWarnings(
            sceneryUnderSetup(entries, isXPlaneRunning ? null : target, profiles),
            icao
          )
        : [],
    [icao, entries, target, profiles, isXPlaneRunning]
  );

  return (
    <section className="space-y-2">
      <span className="xp-label flex min-w-0 items-center gap-2">
        <Package className="h-4 w-4 shrink-0" />
        <span className="truncate">{t('launcher.addons.title')}</span>
      </span>
      <Select value={shown} onValueChange={setChoice} disabled={isXPlaneRunning}>
        <SelectTrigger className="w-full" aria-label={t('launcher.addons.title')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ADDON_SETUP_NONE}>{t('launcher.addons.none')}</SelectItem>
          <SelectItem value={ADDON_SETUP_FLIGHT} disabled={!flight}>
            {t('launcher.addons.flight')}
          </SelectItem>
          {profiles.length > 0 && <SelectSeparator />}
          {profiles.map((profile) => (
            <SelectItem key={profile.id} value={profile.id}>
              {profile.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {isXPlaneRunning ? (
        <p className="text-muted-foreground text-xs">{t('launcher.addons.running')}</p>
      ) : shown === ADDON_SETUP_FLIGHT && flight ? (
        <p className="text-muted-foreground text-xs">
          {t('launcher.addons.flightSummary', {
            on: flight.selection.enable.length,
            off: flight.selection.disable.length,
          })}
        </p>
      ) : null}
      {warnings.map((warning) => (
        <div
          key={warning.kind}
          className="border-warning/40 bg-warning/5 flex items-start gap-2 rounded-lg border p-2"
        >
          <AlertTriangle className="text-warning mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p className="min-w-0 flex-1 text-xs">
            {warning.kind === 'ALL_OFF' &&
              t('launcher.addons.warnAllOff', { icao, pack: warning.packs[0] })}
            {warning.kind === 'MISSING_LIBRARIES' &&
              t('launcher.addons.warnMissingLibraries', {
                pack: warning.pack,
                count: warning.libraries.length,
              })}
            {warning.kind === 'OVERRIDDEN' &&
              t('launcher.addons.warnOverridden', {
                icao,
                winner: warning.winner,
                count: warning.others.length,
              })}
          </p>
          <Button
            variant="ghost"
            size="xs"
            className="shrink-0"
            onClick={() => openAddonManager(SCENERY_TAB)}
          >
            {t('launcher.addons.review')}
          </Button>
        </div>
      ))}
    </section>
  );
}
