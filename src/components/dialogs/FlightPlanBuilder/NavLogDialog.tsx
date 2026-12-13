import { useTranslation } from 'react-i18next';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useUnits } from '@/hooks/useUnits';
import { formatDuration } from '@/lib/flightRecorder/format';
import { formatLevel } from '@/lib/flightplan/builder/formatLevel';
import type { FuelPlan } from '@/lib/performance/fuelPlan';
import { formatClock } from '@/lib/utils/clock';
import { cn } from '@/lib/utils/helpers';
import type { Feet, Milliseconds, Minutes } from '@/types/units';

interface NavLogDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: FuelPlan;
  /** The airway or procedure each waypoint is reached by, by waypoint index. */
  vias: (string | undefined)[];
  title: string;
  /** When the plan takes off; each point then shows the time it is reached, UTC. */
  takeoffMs: Milliseconds;
}

const time = (minutes: Minutes) => formatDuration(minutes * 60);
/** The UTC clock, HH:MM, `minutes` after `fromMs`. */
const clockAfter = (fromMs: Milliseconds, minutes: Minutes) =>
  formatClock(fromMs + minutes * 60_000, 'zulu').slice(0, 5);
/** Levels at and above this read as flight levels; below, as altitudes. */
const FLIGHT_LEVEL_FROM_FT = 18000;

/** The plan leg by leg: distance, ground speed, wind, time and the fuel left at each point. */
export function NavLogDialog({
  open,
  onOpenChange,
  plan,
  vias,
  title,
  takeoffMs,
}: NavLogDialogProps) {
  const { t } = useTranslation();
  const units = useUnits();
  const level = (ft: Feet) =>
    ft >= FLIGHT_LEVEL_FROM_FT ? formatLevel(ft) : units.altitude(Math.round(ft) as Feet);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="xp-print-area max-h-[calc(100vh-3rem)] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('planBuilder.navLog.title')}</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('planBuilder.navLog.fix')}</TableHead>
                <TableHead>{t('planBuilder.navLog.via')}</TableHead>
                <TableHead className="text-right">{t('planBuilder.navLog.altitude')}</TableHead>
                <TableHead className="text-right">{t('planBuilder.navLog.leg')}</TableHead>
                <TableHead className="text-right">{t('planBuilder.navLog.total')}</TableHead>
                <TableHead className="text-right">{t('planBuilder.navLog.wind')}</TableHead>
                <TableHead className="text-right">{t('planBuilder.navLog.groundSpeed')}</TableHead>
                <TableHead className="text-right">{t('planBuilder.navLog.time')}</TableHead>
                <TableHead className="text-right">{t('planBuilder.navLog.elapsed')}</TableHead>
                <TableHead className="text-right">{t('planBuilder.navLog.eta')}</TableHead>
                <TableHead className="text-right">{t('planBuilder.navLog.fuelLeft')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plan.legs.map((leg, i) => {
                const marker = leg.isTopOfClimb || leg.isTopOfDescent || leg.isLevelOff;
                const first = i === 0;
                return (
                  <TableRow key={`${leg.ident}-${i}`} className={cn(marker && 'text-info')}>
                    <TableCell className="py-1.5 font-mono font-bold">{leg.ident}</TableCell>
                    <TableCell className="text-muted-foreground py-1.5 font-mono text-xs">
                      {leg.waypointIndex !== null ? (vias[leg.waypointIndex] ?? '') : ''}
                    </TableCell>
                    <TableCell className="py-1.5 text-right font-mono whitespace-nowrap">
                      {level(leg.altitudeFt)}
                    </TableCell>
                    <TableCell className="py-1.5 text-right font-mono whitespace-nowrap">
                      {first ? '' : units.distance(leg.distanceNm, 0)}
                    </TableCell>
                    <TableCell className="py-1.5 text-right font-mono whitespace-nowrap">
                      {units.distance(leg.totalNm, 0)}
                    </TableCell>
                    <TableCell className="py-1.5 text-right font-mono whitespace-nowrap">
                      {first || leg.tailwindKt === null
                        ? ''
                        : t('planBuilder.navLog.windValue', {
                            value: `${leg.tailwindKt >= 0 ? '+' : '−'}${Math.abs(Math.round(leg.tailwindKt))}`,
                          })}
                    </TableCell>
                    <TableCell className="py-1.5 text-right font-mono whitespace-nowrap">
                      {first ? '' : units.speed(leg.groundSpeedKt)}
                    </TableCell>
                    <TableCell className="py-1.5 text-right font-mono whitespace-nowrap">
                      {first ? '' : time(leg.minutes)}
                    </TableCell>
                    <TableCell className="py-1.5 text-right font-mono whitespace-nowrap">
                      {time(leg.elapsedMinutes)}
                    </TableCell>
                    <TableCell className="py-1.5 text-right font-mono whitespace-nowrap">
                      {clockAfter(takeoffMs, leg.elapsedMinutes)}
                    </TableCell>
                    <TableCell className="py-1.5 text-right font-mono whitespace-nowrap">
                      {units.weight(leg.fuelRemainingLbs)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        <div className="flex items-center justify-between gap-3 print:hidden">
          <p className="text-muted-foreground min-w-0 text-xs">
            {plan.averageTailwindKt === null
              ? t('planBuilder.navLog.stillAir')
              : t('planBuilder.navLog.windNote')}
          </p>
          <Button variant="outline" size="sm" className="shrink-0" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            {t('planBuilder.navLog.print')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
