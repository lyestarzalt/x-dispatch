import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ChevronLeft, ChevronRight, FileText, Route, X } from 'lucide-react';
import { IcaoLink } from '@/components/IcaoLink';
import { useSendWidgetsBack } from '@/components/Map/hooks/useFrontWidget';
import { StripToggle } from '@/components/layout/FlightPlanBar/StripToggle';
import { SimbriefLogo } from '@/components/ui/SimbriefLogo';
import { Button } from '@/components/ui/button';
import { IcaoCode } from '@/components/ui/icao-code';
import { useOfpUnits } from '@/hooks/useOfpUnits';
import { editOfpInPlanner } from '@/lib/flightplan/importOfp';
import { primaryAlternate } from '@/lib/simbrief/ofp';
import type { NauticalMiles } from '@/lib/utils/geomath';
import { cn } from '@/lib/utils/helpers';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { formatFlightTime } from '@/queries/useSimbriefQuery';
import { useAppStore } from '@/stores/appStore';
import { useFlightPlanStore } from '@/stores/flightPlanStore';

interface FlightInfoPanelProps {
  airports: Airport[];
}

/**
 * The imported SimBrief plan, in the corner of the map: the route, its alternate, four
 * figures, a button to edit the route in the planner and one to the full briefing.
 * Everything else lives in the briefing dialog, one click away, so this card never has to
 * repeat it.
 */
function FlightInfoPanel({ airports }: FlightInfoPanelProps) {
  const { t } = useTranslation();
  const sendWidgetsBack = useSendWidgetsBack();
  const simbriefData = useFlightPlanStore((s) => s.simbriefData);
  const clearFlightPlan = useFlightPlanStore((s) => s.clearFlightPlan);
  const openSimbriefDialog = useFlightPlanStore((s) => s.openSimbriefDialog);
  const units = useOfpUnits(simbriefData?.params.units ?? 'lbs');

  const [isCollapsed, setIsCollapsed] = useState(false);

  if (!simbriefData) {
    return null;
  }

  const { origin, destination, general, aircraft, atc, times, fuel, weights } = simbriefData;
  const alternate = primaryAlternate(simbriefData);
  const flightNumber = general.icao_airline
    ? `${general.icao_airline}${general.flight_number}`
    : atc.callsign;
  const cruise = Math.round((parseInt(general.initial_altitude, 10) || 0) / 100);
  const goToAirport = (icao: string) => useAppStore.getState().requestSelectAirport(icao);

  const figures: { label: string; value: string }[] = [
    { label: t('simbriefDialog.stats.ete'), value: formatFlightTime(times.est_time_enroute) },
    {
      label: t('simbriefDialog.stats.cruise'),
      value: t('simbriefDialog.performance.flightLevel', { value: cruise }),
    },
    { label: t('simbriefDialog.stats.blockFuel'), value: units.ofpWeight(fuel.plan_ramp) },
    { label: t('simbriefDialog.stats.takeoffWeight'), value: units.ofpWeight(weights.est_tow) },
  ];

  return (
    <div
      data-map-dock="left"
      onPointerDownCapture={sendWidgetsBack}
      className={cn(
        'absolute left-12 z-30 transition-all duration-300 ease-out',
        isCollapsed ? 'top-28 w-12' : 'top-28 w-80'
      )}
    >
      <div
        className={cn(
          'border-border/40 bg-card/95 relative flex flex-col overflow-hidden rounded-lg border backdrop-blur-sm transition-all duration-300',
          isCollapsed && 'h-72'
        )}
      >
        {/* Collapsed rail */}
        <div
          className={cn(
            'bg-card/95 absolute inset-0 z-20 flex flex-col items-center py-5 transition-opacity duration-200',
            isCollapsed ? 'opacity-100' : 'pointer-events-none opacity-0'
          )}
        >
          <Button
            variant="ghost"
            size="icon"
            className="mb-4 h-8 w-8"
            onClick={() => setIsCollapsed(false)}
            aria-label={t('flightInfoPanel.expand')}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          {/* What a pilot wants at a glance with the card folded: who, where, how high */}
          <div className="flex min-h-0 flex-1 flex-col items-center gap-3">
            <span
              className="text-foreground font-mono text-sm font-bold tracking-wider"
              style={{ writingMode: 'vertical-rl' }}
            >
              {flightNumber}
            </span>
            <span
              className="text-muted-foreground flex items-center gap-1 font-mono text-xs"
              style={{ writingMode: 'vertical-rl' }}
            >
              <IcaoCode>{origin.icao_code}</IcaoCode>
              <ArrowRight className="h-3 w-3 rotate-90" />
              <IcaoCode>{destination.icao_code}</IcaoCode>
            </span>
            <span
              className="text-muted-foreground font-mono text-xs"
              style={{ writingMode: 'vertical-rl' }}
            >
              {t('simbriefDialog.performance.flightLevel', { value: cruise })}
            </span>
          </div>
        </div>

        {/* Title row: who the plan is from, and the controls */}
        <div
          className={cn(
            'border-border/30 flex items-center justify-between border-b px-3 py-2',
            isCollapsed && 'opacity-0'
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <SimbriefLogo size="sm" className="opacity-90" />
            <span className="truncate font-mono text-sm font-semibold">{flightNumber}</span>
          </div>
          <div className="flex items-center">
            <StripToggle />
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground/40 hover:text-foreground"
              onClick={() => setIsCollapsed(true)}
              aria-label={t('flightInfoPanel.collapse')}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground/40 hover:bg-destructive/10 hover:text-destructive"
              onClick={clearFlightPlan}
              aria-label={t('flightInfoPanel.clear')}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className={cn('space-y-3 px-4 py-3', isCollapsed && 'opacity-0')}>
          {/* The route */}
          <div>
            <div className="flex items-center gap-2">
              <IcaoLink
                className="text-xl"
                icao={origin.icao_code}
                onClick={() => goToAirport(origin.icao_code)}
              />
              <ArrowRight className="text-muted-foreground h-4 w-4" />
              <IcaoLink
                className="text-xl"
                icao={destination.icao_code}
                onClick={() => goToAirport(destination.icao_code)}
              />
            </div>
            <p className="text-muted-foreground mt-0.5 truncate text-xs">
              <span className="font-mono">{origin.plan_rwy}</span>
              <ArrowRight className="mx-1.5 inline h-3 w-3 align-[-2px]" />
              <span className="font-mono">{destination.plan_rwy}</span>
              <span className="mx-1.5 opacity-50">|</span>
              <span className="font-mono">
                {units.distance(parseFloat(general.route_distance) as NauticalMiles)}
              </span>
              <span className="mx-1.5 opacity-50">|</span>
              <span>{aircraft.icao_code}</span>
            </p>
            {alternate && (
              <p className="text-muted-foreground mt-0.5 truncate text-xs">
                {t('simbriefDialog.header.alternate')}{' '}
                <Button
                  variant="link"
                  onClick={() => goToAirport(alternate.icao_code)}
                  className="text-foreground/80 h-auto p-0 font-mono text-xs font-semibold"
                  aria-label={t('simbriefDialog.header.goToAirportLayoutAria', {
                    icao: alternate.icao_code,
                  })}
                >
                  {alternate.icao_code}
                </Button>
              </p>
            )}
          </div>

          {/* Four figures */}
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
            {figures.map((figure) => (
              <div key={figure.label} className="min-w-0">
                <dt className="text-muted-foreground truncate text-xs">{figure.label}</dt>
                <dd className="xp-value truncate font-medium">{figure.value}</dd>
              </div>
            ))}
          </dl>

          <div className="flex flex-col gap-2">
            {/* The planner draws its own plan in place of this one once the route resolves.
                The OFP always has the airport positions the map plan is drawn from. */}
            <Button
              variant="secondary"
              size="sm"
              className="w-full gap-2"
              onClick={() => editOfpInPlanner(simbriefData, airports)}
            >
              <Route className="h-4 w-4" />
              <span className="truncate">{t('flightInfoPanel.editInPlanner')}</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="w-full gap-2"
              onClick={() => openSimbriefDialog()}
            >
              <FileText className="h-4 w-4" />
              <span className="truncate">{t('simbrief.openFullBriefing')}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default memo(FlightInfoPanel);
