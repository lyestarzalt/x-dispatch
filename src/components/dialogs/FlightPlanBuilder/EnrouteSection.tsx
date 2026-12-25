import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, Copy, Eraser, Waypoints } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { summarizeRouteTokens } from '@/lib/flightplan/builder/routeSummary';
import { routeForClipboard } from '@/lib/flightplan/builder/routeTokens';
import type { StepStatus } from '@/lib/flightplan/builder/stepClimbs';
import type { NatDirection } from '@/lib/flightplan/builder/trackChoice';
import type { AirwayPreference, NatFeed } from '@/lib/flightplan/builder/types';
import { routerOwnsRoute, usePlanBuilderStore } from '@/stores/planBuilderStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { Knots } from '@/types/units';
import { RouteProblem } from './RouteProblem';
import { Section } from './Section';
import { StepClimbs } from './StepClimbs';
import { TrackPicker } from './TrackPicker';
import type { MarkVisit } from './hooks/usePlanVisit';

interface EnrouteSectionProps {
  markVisit: MarkVisit;
  /** The cycle of the nav data in use, "2611"; null while it loads or when unknown. */
  navCycle: string | null;
  crossing: NatDirection | null;
  natFeed: NatFeed | undefined;
  selectedTrack: string | null;
  onAutoRoute: () => Promise<void>;
  onPickTrack: (track: string | null) => Promise<void>;
  /** What became of each step climb filed in the route, in route order. */
  stepStatuses: StepStatus[];
  /** The profile's cruise speed, filed with a new step; null without a profile. */
  cruiseSpeedKt: Knots | null;
}

const AIRWAY_CHOICES: { value: AirwayPreference; labelKey: string }[] = [
  { value: 'cruise', labelKey: 'settings.planner.airwaysCruise' },
  { value: 'high', labelKey: 'settings.planner.airwaysHigh' },
  { value: 'low', labelKey: 'settings.planner.airwaysLow' },
];

/** The route text, its status and what the planner did to it, and the North Atlantic tracks. */
export function EnrouteSection({
  markVisit,
  navCycle,
  crossing,
  natFeed,
  selectedTrack,
  onAutoRoute,
  onPickTrack,
  stepStatuses,
  cruiseSpeedKt,
}: EnrouteSectionProps) {
  const { t } = useTranslation();
  const airways = useSettingsStore((s) => s.planner.airways);
  const updatePlannerSettings = useSettingsStore((s) => s.updatePlannerSettings);
  const departure = usePlanBuilderStore((s) => s.departure);
  const arrival = usePlanBuilderStore((s) => s.arrival);
  const routeText = usePlanBuilderStore((s) => s.routeText);
  const setRouteText = usePlanBuilderStore((s) => s.setRouteText);
  const removeRouteToken = usePlanBuilderStore((s) => s.removeRouteToken);
  const routeNotes = usePlanBuilderStore((s) => s.routeNotes);
  const routeSource = usePlanBuilderStore((s) => s.routeSource);
  const linkAirac = usePlanBuilderStore((s) => s.linkAirac);
  const cruiseAltitudeFt = usePlanBuilderStore((s) => s.cruiseAltitudeFt);
  const status = usePlanBuilderStore((s) => s.status);
  const result = usePlanBuilderStore((s) => s.result);
  const autoRouting = usePlanBuilderStore((s) => s.autoRouting);

  const tokens = useMemo(() => result?.tokens ?? [], [result]);
  const { problems, routeIssues, checks, trimmed, fixCount, airwayCount } = useMemo(
    () => summarizeRouteTokens(tokens),
    [tokens]
  );
  // One line on what the planner did to the filed text: where it came from, what it dropped
  // and what it moved into the pickers.
  const adjustedSummary = [
    routeSource ? t('planBuilder.routeFromPilot') : null,
    trimmed.length > 0 ? t('planBuilder.adjustments.speedLevel', { count: trimmed.length }) : null,
    ...routeNotes.map((note) => t(`planBuilder.adjustments.${note.kind}`, { name: note.text })),
  ]
    .filter(Boolean)
    .join(', ');
  const hasEndpoints = !!departure && !!arrival;
  const resolving = hasEndpoints && (status === 'resolving' || !result);

  // Chart apps and EFBs take the route pasted in, in the shape of SimBrief's "Copy for Charts".
  const clipboardRoute = routeForClipboard(
    routeText,
    departure && {
      icao: departure.icao,
      runway: departure.runway,
      procedure: departure.sid?.name,
    },
    arrival && { icao: arrival.icao, runway: arrival.runway, procedure: arrival.star?.name }
  );
  const handleCopyRoute = async () => {
    const route = clipboardRoute;
    if (!route) return;
    await window.appAPI.clipboardWrite(route);
    toast.success(t('common.copiedToClipboard'));
  };

  const handleRouteTyped = (text: string) => {
    setRouteText(text);
    markVisit({ route: 'typed' });
  };

  const handleClearRoute = () => {
    const previous = routeText;
    setRouteText('');
    toast(t('planBuilder.routeCleared'), {
      action: { label: t('common.undo'), onClick: () => setRouteText(previous) },
    });
  };

  const routeStatus = !hasEndpoints ? (
    <span className="text-muted-foreground">{t('planBuilder.pickEndpoints')}</span>
  ) : resolving ? (
    <span className="text-muted-foreground inline-flex items-center gap-1.5">
      <Spinner className="size-4" />
      {t('planBuilder.resolving')}
    </span>
  ) : tokens.length === 0 ? (
    <span className="text-muted-foreground inline-flex items-center gap-1.5">
      <CheckCircle2 className="text-success h-4 w-4" />
      {t('planBuilder.directRoute')}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5">
      {problems.length > 0 ? (
        <AlertTriangle className="text-warning h-4 w-4" />
      ) : (
        <CheckCircle2 className="text-success h-4 w-4" />
      )}
      <span>{t('planBuilder.routeSummary', { fixes: fixCount, airways: airwayCount })}</span>
    </span>
  );

  // The airway network the router follows, the same choice as in Settings. A route the router
  // built is built again on the new network; one the pilot typed stays as typed.
  const handleAirways = (value: string) => {
    updatePlannerSettings({ airways: value as AirwayPreference });
    if (hasEndpoints && routerOwnsRoute(usePlanBuilderStore.getState())) void onAutoRoute();
  };
  const airwaysChoice = (
    <Select value={airways} onValueChange={handleAirways}>
      <SelectTrigger
        aria-label={t('settings.planner.airways')}
        className="text-muted-foreground hover:text-foreground h-6 w-auto max-w-[60%] shrink-0 gap-1 border-0 bg-transparent px-1 text-xs"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {AIRWAY_CHOICES.map((choice) => (
          <SelectItem key={choice.value} value={choice.value} className="text-xs">
            {t(choice.labelKey)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <Section title={t('planBuilder.sections.enroute')} action={airwaysChoice}>
      <Textarea
        value={routeText}
        onChange={(e) => handleRouteTyped(e.target.value)}
        placeholder={t('planBuilder.routePlaceholder')}
        className="[field-sizing:content] max-h-36 min-h-[3.25rem] resize-none overflow-y-auto font-mono text-sm leading-6 tracking-wide uppercase"
        spellCheck={false}
      />
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0 truncate">{routeStatus}</div>
        <div className="flex shrink-0 gap-1">
          <Button
            variant="ghost"
            size="xs"
            onClick={handleCopyRoute}
            disabled={clipboardRoute.length === 0}
          >
            <Copy className="h-3.5 w-3.5" />
            {t('planBuilder.copy')}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={handleClearRoute}
            disabled={routeText.length === 0}
          >
            <Eraser className="h-3.5 w-3.5" />
            {t('planBuilder.clear')}
          </Button>
          <Button
            variant="default"
            size="xs"
            onClick={onAutoRoute}
            disabled={!hasEndpoints || autoRouting}
          >
            {autoRouting ? <Spinner className="size-3.5" /> : <Waypoints className="h-3.5 w-3.5" />}
            {autoRouting ? t('planBuilder.autoRouting') : t('planBuilder.autoRoute')}
          </Button>
        </div>
      </div>
      {hasEndpoints && <StepClimbs statuses={stepStatuses} cruiseSpeedKt={cruiseSpeedKt} />}
      {crossing && natFeed && (
        <TrackPicker
          feed={natFeed}
          direction={crossing}
          selected={selectedTrack}
          cruiseAltitudeFt={cruiseAltitudeFt}
          issues={routeIssues}
          disabled={autoRouting}
          onPick={(track) => void onPickTrack(track)}
        />
      )}
      {problems.length > 0 && (
        <div className="space-y-1.5">
          <span className="xp-label">{t('planBuilder.notUsed')}</span>
          <ul className="space-y-1">
            {problems.map(({ token, index }) => (
              <RouteProblem
                key={`${token.text}-${index}`}
                token={token}
                onRemove={() => removeRouteToken(index)}
              />
            ))}
          </ul>
        </div>
      )}
      {linkAirac && navCycle && linkAirac !== navCycle && (
        <p className="text-warning flex min-w-0 items-start gap-1.5 text-xs">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0">
            {t('planBuilder.linkAirac', { link: linkAirac, yours: navCycle })}
          </span>
        </p>
      )}
      {(routeSource || routeNotes.length > 0 || trimmed.length > 0) && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {routeSource && (
            <Badge
              variant={routeSource === 'vatsim' ? 'success' : 'cat-blue'}
              className="text-2xs shrink-0 px-1.5 py-0 font-mono uppercase"
            >
              {routeSource}
            </Badge>
          )}
          {(routeNotes.length > 0 || trimmed.length > 0) && (
            <Badge variant="secondary" className="text-2xs shrink-0 px-1.5 py-0">
              {t('planBuilder.adjusted')}
            </Badge>
          )}
          <span className="text-muted-foreground min-w-0 flex-1">{adjustedSummary}</span>
        </div>
      )}
      {checks.length > 0 && (
        <div className="space-y-1.5">
          <span className="xp-label">{t('planBuilder.check')}</span>
          <ul className="space-y-1">
            {checks.map(({ token, index }) => (
              <RouteProblem
                key={`${token.text}-${index}`}
                token={token}
                onRemove={() => removeRouteToken(index)}
              />
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}
