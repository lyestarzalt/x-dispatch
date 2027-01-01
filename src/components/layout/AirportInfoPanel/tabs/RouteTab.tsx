import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { proceduresForRunway } from '@/lib/flightplan/builder/procedures';
import { formatApproachName } from '@/lib/parsers/nav/approachName';
import { chartTitleTags, findApproachChart } from '@/lib/parsers/nav/faaChartIndex';
import { cn } from '@/lib/utils/helpers';
import { trackEvent, useAirportProcedures, useFaaAirportCharts } from '@/queries';
import { useAppStore } from '@/stores/appStore';
import type { ResolvedProcedure as Procedure } from '@/types/navigation';
import { ChartControls } from './info/ChartControls';
import {
  branchVariants,
  groupProcedures,
  needsRadarVectors,
  variantSpread,
} from './route/procedureGroups';

const APPROACH_CHART_GROUP = 'approaches';

type ProcedureType = 'SID' | 'STAR' | 'APP';

/**
 * The approach identifier spelled out; SIDs and STARs as they are. The raw code sits beside
 * the name except on a row that also carries a variant count, where it would not fit.
 */
function ProcedureName({
  proc,
  type,
  withCode = true,
}: {
  proc: Procedure;
  type: ProcedureType;
  withCode?: boolean;
}) {
  const { t } = useTranslation();
  if (type !== 'APP') {
    const tags = chartTitleTags(proc);
    if (tags.length === 0) return <span className="font-mono text-sm">{proc.name}</span>;
    return (
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="font-mono text-sm">{proc.name}</span>
        <span className="text-muted-foreground/50 text-2xs truncate">
          {tags.map((tag) => t(`procedures.${tag}`)).join(' ')}
        </span>
      </span>
    );
  }
  const name = formatApproachName(
    proc.name,
    proc.approachType,
    proc.approachQualifier2,
    proc.orLocalizer,
    proc.helicopter
  );
  if (name === proc.name) return <span className="font-mono text-sm">{proc.name}</span>;
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="truncate text-sm" title={name}>
        {name}
      </span>
      {withCode && <span className="text-muted-foreground/50 text-2xs font-mono">{proc.name}</span>}
    </span>
  );
}

/** One runway and transition pairing of a procedure, picked with a click. */
function VariantRow({
  label,
  aside,
  selected,
  onClick,
}: {
  label: string;
  aside?: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      onClick={onClick}
      className={cn(
        'h-auto w-full justify-between px-3 py-2 text-left',
        selected ? 'bg-primary/10 text-primary' : 'text-foreground/70 hover:bg-muted/50'
      )}
    >
      <span className="truncate text-sm">{label}</span>
      {aside && <span className="text-muted-foreground/50 shrink-0 text-xs">{aside}</span>}
    </Button>
  );
}

export default function RouteTab() {
  const { t } = useTranslation();

  const icao = useAppStore((s) => s.selectedICAO);
  const selectedProcedure = useAppStore((s) => s.selectedProcedure);
  const selectProcedure = useAppStore((s) => s.selectProcedure);
  const startPosition = useAppStore((s) => s.startPosition);

  const { data: procedures, isLoading } = useAirportProcedures(icao);
  const [activeType, setActiveType] = useState<ProcedureType>('SID');
  const { data: chartList } = useFaaAirportCharts(activeType === 'APP' ? icao : null);
  const [expandedProcedure, setExpandedProcedure] = useState<string | null>(null);
  const [expandedBranch, setExpandedBranch] = useState<string | null>(null);
  const [onlyStartRunway, setOnlyStartRunway] = useState(true);

  // A runway picked as the start position narrows the list to procedures published for it.
  const startRunway =
    startPosition?.type === 'runway' && !startPosition.isHelipad && startPosition.airport === icao
      ? startPosition.name
      : undefined;
  const filterRunway = onlyStartRunway ? startRunway : undefined;

  const lists = useMemo(() => {
    const keep = (list: Procedure[]) => proceduresForRunway(list, filterRunway);
    return {
      SID: keep(procedures?.sids ?? []),
      STAR: keep(procedures?.stars ?? []),
      APP: keep(procedures?.approaches ?? []),
    };
  }, [procedures, filterRunway]);

  // Procedures, not their runway and transition pairings.
  const counts = {
    SID: groupProcedures(lists.SID).length,
    STAR: groupProcedures(lists.STAR).length,
    APP: groupProcedures(lists.APP).length,
  };

  const grouped = useMemo(() => groupProcedures(lists[activeType]), [lists, activeType]);

  const handleSelect = (proc: Procedure) => {
    const isAlreadySelected =
      selectedProcedure?.name === proc.name &&
      selectedProcedure?.transition === proc.transition &&
      selectedProcedure?.runway === proc.runway;
    selectProcedure(isAlreadySelected ? null : proc);
    if (!isAlreadySelected) {
      trackEvent('procedure_selected', {
        type: activeType === 'SID' ? 'sid' : activeType === 'STAR' ? 'star' : 'app',
        source: 'manual',
      });
    }
  };

  const isSelectedVariant = (proc: Procedure) =>
    selectedProcedure?.name === proc.name &&
    selectedProcedure?.transition === proc.transition &&
    selectedProcedure?.runway === proc.runway;
  const runwayLabel = (rwy: string) => t('simbriefDialog.header.runway', { rwy });
  /** A variant by its transition, else its runway. */
  const variantLabelOf = (proc: Procedure) =>
    proc.transition ||
    (proc.runway ? runwayLabel(proc.runway) : t('airportInfo.routeTab.allVariants'));
  // SIDs open by runway, STARs by transition; an approach has transitions only.
  const nestBy = activeType === 'SID' ? 'runway' : activeType === 'STAR' ? 'transition' : null;

  const handleTypeChange = (value: string) => {
    setActiveType(value as ProcedureType);
    setExpandedProcedure(null);
    setExpandedBranch(null);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Spinner className="text-primary size-5" />
      </div>
    );
  }

  const hasAny =
    (procedures?.sids.length ?? 0) +
      (procedures?.stars.length ?? 0) +
      (procedures?.approaches.length ?? 0) >
    0;
  if (!procedures || !hasAny) {
    return (
      <p className="text-muted-foreground/60 py-12 text-center text-sm">{t('procedures.noData')}</p>
    );
  }

  return (
    <div>
      {/* Type toggle: stays in view while the list scrolls under it (GitHub #460). */}
      <div className="bg-card sticky top-0 z-10 -mx-4 -mt-4 mb-4 px-4 pt-4">
        <Tabs value={activeType} onValueChange={handleTypeChange}>
          <TabsList variant="line" className="border-border/30 gap-4">
            {(['SID', 'STAR', 'APP'] as ProcedureType[]).map((type) => (
              <TabsTrigger key={type} value={type} className="px-0 text-sm">
                {type === 'APP' ? t('airportInfo.routeTab.tabApproach') : type}
                <span className="text-muted-foreground/50 ml-2">{counts[type]}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        {startRunway && (
          <label className="text-muted-foreground flex items-center gap-2 py-2 text-xs">
            <Switch
              checked={onlyStartRunway}
              onCheckedChange={setOnlyStartRunway}
              className="scale-75"
              aria-label={t('airportInfo.routeTab.onlyRunway', { rwy: startRunway })}
            />
            {t('airportInfo.routeTab.onlyRunway', { rwy: startRunway })}
          </label>
        )}
      </div>

      {/* Procedure list */}
      {grouped.length === 0 ? (
        <p className="text-muted-foreground/60 py-8 text-center text-sm">
          {activeType === 'APP'
            ? t('airportInfo.routeTab.noneApproaches')
            : t('airportInfo.routeTab.noneAvailable', { type: `${activeType}s` })}
        </p>
      ) : (
        <div className="space-y-1">
          {grouped.map((group) => {
            const isExpanded = expandedProcedure === group.name;
            const hasMultipleVariants = group.variants.length > 1;
            const isAnyVariantSelected = group.variants.some(
              (v) =>
                selectedProcedure?.name === v.name &&
                selectedProcedure?.transition === v.transition &&
                selectedProcedure?.runway === v.runway
            );

            const first = group.variants[0];
            if (!first) return null;
            const chart =
              activeType === 'APP' &&
              chartList &&
              findApproachChart(
                chartList.charts,
                first.name,
                formatApproachName(
                  first.name,
                  first.approachType,
                  first.approachQualifier2,
                  first.orLocalizer,
                  first.helicopter
                )
              );
            const actions =
              chart && icao ? (
                <ChartControls chart={chart} icao={icao} group={APPROACH_CHART_GROUP} />
              ) : null;

            // One look for every row, with or without a chart: the procedure's own name.
            const name = (
              <ProcedureName proc={first} type={activeType} withCode={!hasMultipleVariants} />
            );

            // Single variant - direct selection
            if (!hasMultipleVariants) {
              const proc = first;
              const isSelected =
                selectedProcedure?.name === proc.name &&
                selectedProcedure?.transition === proc.transition &&
                selectedProcedure?.runway === proc.runway;

              // Show transition or runway as subtitle
              const subtitle = proc.transition
                ? proc.transition
                : proc.runway
                  ? t('simbriefDialog.header.runway', { rwy: proc.runway })
                  : null;
              // No fix to navigate to: say so where the IAF would be named (GitHub #457).
              const radar = needsRadarVectors(group.variants);

              return (
                <div key={group.name} className="flex items-center">
                  <Button
                    variant="ghost"
                    onClick={() => handleSelect(proc)}
                    className={cn(
                      'h-auto min-w-0 flex-1 justify-between px-2 py-2.5 text-left',
                      isSelected
                        ? 'bg-primary/10 text-primary'
                        : 'text-foreground/80 hover:bg-muted/50'
                    )}
                  >
                    {name}
                    {radar ? (
                      <span
                        className="text-warning shrink-0 text-xs font-medium uppercase"
                        title={t('airportInfo.routeTab.radarHint')}
                      >
                        {t('airportInfo.routeTab.radar')}
                      </span>
                    ) : (
                      subtitle && (
                        <span className="text-muted-foreground/50 shrink-0 text-xs">
                          {subtitle}
                        </span>
                      )
                    )}
                  </Button>
                  {actions}
                </div>
              );
            }

            // Multiple variants - expandable
            // Determine variant type based on what's actually in the data
            // - Approaches: transitions
            // - STARs: transitions (enroute entry points) or runways
            // - SIDs: runways or transitions (enroute exit points)
            // A procedure with both is one variant per pairing: count its transitions, and name
            // the runway on each row when there is more than one.
            const spread = variantSpread(group.variants);
            const showRunway = spread.transitions > 0 && spread.runways > 1;

            let variantLabel: string;
            if (spread.transitions > 0) {
              variantLabel = String(spread.transitions);
            } else if (spread.runways > 0) {
              variantLabel = t('airportInfo.routeTab.runwayVariantCount', {
                count: spread.runways,
              });
            } else {
              variantLabel = t('airportInfo.routeTab.variantCount', {
                count: group.variants.length,
              });
            }

            return (
              <div key={group.name}>
                <div className="flex items-center">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      if (isExpanded && isAnyVariantSelected) selectProcedure(null);
                      setExpandedProcedure(isExpanded ? null : group.name);
                    }}
                    className={cn(
                      'h-auto min-w-0 flex-1 justify-between px-2 py-2.5 text-left',
                      isAnyVariantSelected
                        ? 'bg-primary/10 text-primary'
                        : 'text-foreground/80 hover:bg-muted/50'
                    )}
                  >
                    {name}
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        title={
                          spread.transitions
                            ? t('airportInfo.routeTab.transitionCount', {
                                count: spread.transitions,
                              })
                            : undefined
                        }
                        className="text-muted-foreground/50 text-xs"
                      >
                        {variantLabel}
                      </span>
                      <ChevronRight
                        className={cn(
                          'text-muted-foreground h-4 w-4 transition-transform',
                          isExpanded && 'rotate-90'
                        )}
                      />
                    </div>
                  </Button>
                  {actions}
                </div>

                {/* Variants: transitions for approaches; a SID by runway then transition, a
                    STAR by transition then runway, when it has both (GitHub #528). */}
                {isExpanded && (
                  <div className="border-border/30 mt-1 ml-4 space-y-1 border-l pl-3">
                    {(nestBy && showRunway
                      ? branchVariants(group.variants, nestBy)
                      : group.variants.map((v) => ({ key: null, variants: [v] }))
                    ).map((branch, idx) => {
                      const only = branch.variants[0];
                      if (!only) return null;
                      if (branch.key === null || branch.variants.length === 1) {
                        return (
                          <VariantRow
                            key={`${only.runway}-${only.transition}-${idx}`}
                            label={variantLabelOf(only)}
                            aside={
                              showRunway && only.transition && only.runway
                                ? runwayLabel(only.runway)
                                : undefined
                            }
                            selected={isSelectedVariant(only)}
                            onClick={() => handleSelect(only)}
                          />
                        );
                      }
                      const branchId = `${group.name}/${branch.key}`;
                      const isBranchOpen = expandedBranch === branchId;
                      const holdsSelection = branch.variants.some(isSelectedVariant);
                      return (
                        <div key={branchId}>
                          <Button
                            variant="ghost"
                            onClick={() => {
                              if (isBranchOpen && holdsSelection) selectProcedure(null);
                              setExpandedBranch(isBranchOpen ? null : branchId);
                            }}
                            className={cn(
                              'h-auto w-full justify-between px-3 py-2 text-left',
                              holdsSelection
                                ? 'bg-primary/10 text-primary'
                                : 'text-foreground/70 hover:bg-muted/50'
                            )}
                          >
                            <span className="truncate text-sm">
                              {nestBy === 'runway' ? runwayLabel(branch.key) : branch.key}
                            </span>
                            <span className="flex shrink-0 items-center gap-2">
                              <span className="text-muted-foreground/50 text-xs">
                                {nestBy === 'runway'
                                  ? t('airportInfo.routeTab.transitionCount', {
                                      count: branch.variants.length,
                                    })
                                  : t('airportInfo.routeTab.runwayVariantCount', {
                                      count: branch.variants.length,
                                    })}
                              </span>
                              <ChevronRight
                                className={cn(
                                  'text-muted-foreground h-4 w-4 transition-transform',
                                  isBranchOpen && 'rotate-90'
                                )}
                              />
                            </span>
                          </Button>
                          {isBranchOpen && (
                            <div className="border-border/30 mt-1 ml-4 space-y-1 border-l pl-3">
                              {branch.variants.map((proc, i) => (
                                <VariantRow
                                  key={`${proc.runway}-${proc.transition}-${i}`}
                                  label={
                                    nestBy === 'runway'
                                      ? (proc.transition ?? t('airportInfo.routeTab.allVariants'))
                                      : proc.runway
                                        ? runwayLabel(proc.runway)
                                        : t('airportInfo.routeTab.allVariants')
                                  }
                                  selected={isSelectedVariant(proc)}
                                  onClick={() => handleSelect(proc)}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
