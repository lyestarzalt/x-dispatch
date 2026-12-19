import { useTranslation } from 'react-i18next';
import { CheckCircle2 } from 'lucide-react';
import { FmsExportMenu } from '@/components/dialogs/SimbriefDialog/components/FmsExportMenu';
import { Button } from '@/components/ui/button';
import { IcaoCode } from '@/components/ui/icao-code';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useOfpUnits } from '@/hooks/useOfpUnits';
import { formatLevel } from '@/lib/flightplan/builder/formatLevel';
import { formatFlightTime } from '@/queries/useSimbriefQuery';
import type { SimBriefOFP } from '@/types/simbrief';

/** The FMS menu opens Settings itself; the pane has no dialog to close first. */
const NOTHING_TO_CLOSE = () => undefined;

interface SimbriefPaneResultProps {
  ofp: SimBriefOFP;
  onOpenBriefing: () => void;
  onBack: () => void;
}

/** The OFP SimBrief just made, already drawn on the map: its figures and where to go next. */
export function SimbriefPaneResult({ ofp, onOpenBriefing, onBack }: SimbriefPaneResultProps) {
  const { t } = useTranslation();
  const units = useOfpUnits(ofp.params.units);
  const distanceNm = parseFloat(ofp.general.route_distance);

  return (
    <>
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-5 p-4">
          <p className="text-success flex min-w-0 items-center gap-2 text-sm">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="min-w-0 truncate">{t('planBuilder.simbrief.onMap')}</span>
          </p>
          <div className="flex items-baseline gap-3">
            <IcaoCode className="text-2xl">{ofp.origin.icao_code}</IcaoCode>
            <span className="text-muted-foreground font-mono text-sm">{ofp.origin.plan_rwy}</span>
            <IcaoCode className="ml-auto text-2xl">{ofp.destination.icao_code}</IcaoCode>
            <span className="text-muted-foreground font-mono text-sm">
              {ofp.destination.plan_rwy}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
            <Figure
              label={t('simbriefDialog.desk.time')}
              value={formatFlightTime(ofp.times.est_time_enroute)}
            />
            <Figure
              label={t('planBuilder.distance')}
              value={Number.isFinite(distanceNm) ? units.distance(distanceNm, 0) : '—'}
            />
            <Figure
              label={t('simbriefDialog.desk.level')}
              value={formatLevel(parseInt(ofp.general.initial_altitude, 10) || null)}
            />
            <Figure
              label={t('simbriefDialog.desk.passengers')}
              value={ofp.weights.pax_count || '—'}
            />
            <Figure
              label={t('simbriefDialog.stats.blockFuel')}
              value={units.ofpWeight(ofp.fuel.plan_ramp)}
            />
            <Figure
              label={t('simbriefDialog.fuelTab.trip')}
              value={units.ofpWeight(ofp.fuel.enroute_burn)}
            />
            <Figure
              label={t('simbriefDialog.weights.zfw')}
              value={units.ofpWeight(ofp.weights.est_zfw)}
            />
            <Figure
              label={t('simbriefDialog.stats.takeoffWeight')}
              value={units.ofpWeight(ofp.weights.est_tow)}
            />
          </dl>
          <p className="text-muted-foreground font-mono text-xs break-words">{ofp.general.route}</p>
        </div>
      </ScrollArea>
      <footer className="border-border/30 flex shrink-0 items-center gap-2 border-t px-4 py-3">
        <Button variant="ghost" size="sm" onClick={onBack} className="min-w-0">
          <span className="truncate">{t('planBuilder.simbrief.back')}</span>
        </Button>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <FmsExportMenu data={ofp} onOpenSettings={NOTHING_TO_CLOSE} />
          <Button size="sm" onClick={onOpenBriefing}>
            {t('simbriefDialog.desk.openBriefing')}
          </Button>
        </div>
      </footer>
    </>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-muted-foreground truncate text-xs">{label}</dt>
      <dd className="xp-value truncate">{value}</dd>
    </div>
  );
}
