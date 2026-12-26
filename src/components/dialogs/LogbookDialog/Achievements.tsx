import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { useUnits } from '@/hooks/useUnits';
import { METAL_KEYS } from '@/lib/achievements/levels';
import { metalIndex } from '@/lib/achievements/medalArt';
import { formatDuration } from '@/lib/flightRecorder/format';
import { cn } from '@/lib/utils/helpers';
import { useAchievementsQuery } from '@/queries/useFlightsQuery';
import type {
  AchievementGroup,
  AchievementId,
  AchievementMeasure,
  AchievementState,
} from '@/types/achievements';
import type { FlightSummary } from '@/types/flightRecorder';
import { Medal } from './Medal';

interface AchievementsProps {
  open: boolean;
  flights: FlightSummary[];
  onShowFlight: (flightId: string) => void;
}

const GROUP_ORDER: readonly AchievementGroup[] = ['milestones', 'skill', 'places', 'feats'];

/** The level's record with the latest date, to pick what is shown first. */
function lastEarnedAt(a: AchievementState): number {
  return a.earned.reduce((latest, e) => Math.max(latest, e.at), 0);
}

export function Achievements({ open, flights, onShowFlight }: AchievementsProps) {
  const { t, i18n } = useTranslation();
  const units = useUnits();
  const { data, isPending, isError } = useAchievementsQuery(open);
  const [picked, setPicked] = useState<AchievementId | null>(null);

  if (isError) {
    return (
      <div className="text-muted-foreground flex flex-1 items-center justify-center text-sm">
        {t('logbook.achievements.loadFailed')}
      </div>
    );
  }
  if (isPending || !data) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  const list = GROUP_ORDER.flatMap((group) => data.achievements.filter((a) => a.group === group));
  // The stripe pattern follows the place within the group.
  const variantOf = (a: AchievementState) =>
    list.filter((x) => x.group === a.group).findIndex((x) => x.id === a.id);
  const earnedCount = list.filter((a) => a.level > 0).length;
  const newest = [...list]
    .filter((a) => a.level > 0)
    .sort((a, b) => lastEarnedAt(b) - lastEarnedAt(a))[0];
  const shown = list.find((a) => a.id === picked) ?? newest ?? list[0];

  const figure = (measure: AchievementMeasure, value: number): string => {
    switch (measure) {
      case 'airTime':
      case 'duration':
        return formatDuration(value);
      case 'distance':
        return units.distance(value, 0);
      case 'elevation':
        return units.altitude(value);
      case 'count':
        return Math.round(value).toLocaleString(i18n.language);
    }
  };
  const metalName = (a: AchievementState, level: number) =>
    t(`logbook.achievements.metal.${METAL_KEYS[metalIndex(level, a.levels.length)]}`);

  return (
    <div className="flex min-h-0 flex-1">
      <ScrollArea className="min-w-0 flex-1">
        <div className="p-6">
          <p className="text-muted-foreground mb-4 text-xs">
            {t('logbook.achievements.progress', {
              earned: earnedCount,
              total: list.length + data.hiddenLeft,
            })}
          </p>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-x-2 gap-y-4">
            {list.map((a) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={a.id === shown?.id}
                onClick={() => setPicked(a.id)}
                className={cn(
                  'hover:bg-secondary flex min-w-0 flex-col items-center gap-1.5 rounded-sm px-1 pt-2 pb-1.5',
                  a.id === shown?.id && 'bg-accent hover:bg-accent'
                )}
              >
                <Medal
                  id={a.id}
                  group={a.group}
                  level={a.level}
                  levelCount={a.levels.length}
                  variant={variantOf(a)}
                />
                <span
                  className={cn(
                    'line-clamp-2 min-h-8 text-center text-xs leading-4',
                    a.level === 0 && 'text-muted-foreground'
                  )}
                >
                  {t(`logbook.achievements.names.${a.id}`)}
                </span>
              </button>
            ))}
            {Array.from({ length: data.hiddenLeft }, (_, i) => (
              <div key={i} className="flex min-w-0 flex-col items-center gap-1.5 px-1 pt-2 pb-1.5">
                <Medal id={null} group={GROUP_ORDER[0]!} level={0} levelCount={1} variant={i} />
                <span className="text-muted-foreground min-h-8 truncate text-xs leading-4">
                  {t('logbook.achievements.hidden')}
                </span>
              </div>
            ))}
          </div>
        </div>
      </ScrollArea>

      {shown && (
        <AchievementDetail
          key={shown.id}
          achievement={shown}
          variant={variantOf(shown)}
          figure={figure}
          metalName={metalName}
          flightExists={(id) => flights.some((f) => f.id === id)}
          onShowFlight={onShowFlight}
        />
      )}
    </div>
  );
}

interface AchievementDetailProps {
  achievement: AchievementState;
  variant: number;
  figure: (measure: AchievementMeasure, value: number) => string;
  metalName: (a: AchievementState, level: number) => string;
  flightExists: (flightId: string) => boolean;
  onShowFlight: (flightId: string) => void;
}

function AchievementDetail({
  achievement: a,
  variant,
  figure,
  metalName,
  flightExists,
  onShowFlight,
}: AchievementDetailProps) {
  const { t, i18n } = useTranslation();
  const held = a.earned.find((e) => e.level === a.level) ?? null;
  const nextTarget = a.levels[a.level];
  const single = a.levels.length === 1;
  const date =
    held && held.at > 0
      ? new Date(held.at).toLocaleDateString(i18n.language, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : null;

  let earnedLine: string;
  if (a.level === 0) earnedLine = t('logbook.achievements.notEarned');
  else if (single) {
    earnedLine = date ? t('logbook.achievements.earned', { date }) : '';
  } else {
    const metal = metalName(a, a.level);
    earnedLine = date ? t('logbook.achievements.earnedMetal', { metal, date }) : metal;
  }

  return (
    <div className="border-border/50 flex w-[340px] shrink-0 flex-col items-center gap-4 border-l p-6 text-center">
      <Medal
        id={a.id}
        group={a.group}
        level={a.level}
        levelCount={a.levels.length}
        variant={variant}
        width={132}
      />
      <div className="min-w-0 space-y-1">
        <h2 className="text-lg font-medium">{t(`logbook.achievements.names.${a.id}`)}</h2>
        <p className="text-muted-foreground text-sm">{t(`logbook.achievements.rules.${a.id}`)}</p>
      </div>
      {!single && <p className="font-mono text-2xl">{figure(a.measure, a.value)}</p>}
      <div className="space-y-1 text-sm">
        {earnedLine && <p>{earnedLine}</p>}
        {nextTarget !== undefined && !single && (
          <p className="text-muted-foreground">
            {t('logbook.achievements.next', {
              metal: metalName(a, a.level + 1),
              target: figure(a.measure, nextTarget),
            })}
          </p>
        )}
      </div>
      {held?.flightId && flightExists(held.flightId) && (
        <Button variant="outline" size="sm" onClick={() => onShowFlight(held.flightId!)}>
          {t('logbook.achievements.showFlight')}
        </Button>
      )}
    </div>
  );
}
