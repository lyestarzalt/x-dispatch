import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useUnits } from '@/hooks/useUnits';
import { RATING_TEXT_CLASS, formatDuration } from '@/lib/flightRecorder/format';
import { cn } from '@/lib/utils/helpers';
import type { FlightAirport, FlightSummary } from '@/types/flightRecorder';

interface FlightsTableProps {
  flights: FlightSummary[];
  selectedId: string | null;
  /** Narrow, beside an open flight: names and the secondary columns are left out. */
  compact: boolean;
  onSelect: (flightId: string | null) => void;
}

const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };

function ratingClass(flight: FlightSummary): string {
  return flight.landing ? RATING_TEXT_CLASS[flight.landing.rating] : 'text-muted-foreground';
}

const HEAD = 'bg-card sticky top-0 z-10 h-8 px-2.5 text-xs font-normal whitespace-nowrap';
const CELL = 'px-2.5 py-1.5 whitespace-nowrap';
const FOOT = 'bg-card sticky bottom-0 border-t px-2.5 py-2 whitespace-nowrap';
const FIRST = 'pl-5';
const NUMBER = 'text-right font-mono';

/** The logbook as a pilot's logbook reads: one line per flight, totals at the foot. */
export function FlightsTable({ flights, selectedId, compact, onSelect }: FlightsTableProps) {
  const { t, i18n } = useTranslation();
  const units = useUnits();
  const selectedRow = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    // Only the table scrolls: scrollIntoView would also move the dialog behind it.
    const row = selectedRow.current;
    const scroller = row?.closest('table')?.parentElement;
    if (!row || !scroller) return;
    scroller.scrollTop = row.offsetTop - (scroller.clientHeight - row.offsetHeight) / 2;
  }, [selectedId, compact]);

  const complete = flights.filter((f) => f.status === 'complete');
  const airTimeSec = complete.reduce((sum, f) => sum + f.airTimeSec, 0);
  const distanceNm = complete.reduce((sum, f) => sum + f.distanceNm, 0);
  const interrupted = flights.filter((f) => f.status === 'aborted').length;

  const place = (airport: FlightAirport | null) => (
    <>
      <span className="font-mono">{airport?.icao ?? '----'}</span>
      {!compact && airport?.name && (
        <span className="text-muted-foreground ml-2">{airport.name}</span>
      )}
    </>
  );

  return (
    <div className="h-full min-h-0 [&>div]:h-full">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={cn(HEAD, FIRST)}>{t('logbook.table.date')}</TableHead>
            <TableHead className={HEAD}>{t('logbook.edit.aircraftName')}</TableHead>
            <TableHead className={HEAD}>{t('logbook.edit.departure')}</TableHead>
            <TableHead className={HEAD}>{t('logbook.edit.arrival')}</TableHead>
            <TableHead className={cn(HEAD, 'text-right')}>{t('logbook.airTime')}</TableHead>
            {!compact && (
              <TableHead className={cn(HEAD, 'text-right')}>{t('logbook.distance')}</TableHead>
            )}
            {!compact && <TableHead className={HEAD}>{t('logbook.table.runway')}</TableHead>}
            <TableHead className={cn(HEAD, 'text-right')}>{t('landing.touchdownRate')}</TableHead>
            {!compact && <TableHead className={HEAD} />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {flights.map((flight) => {
            const landing = flight.landing;
            const selected = flight.id === selectedId;
            const rating = ratingClass(flight);
            return (
              <TableRow
                key={flight.id}
                ref={selected ? selectedRow : undefined}
                data-state={selected ? 'selected' : undefined}
                aria-selected={selected}
                onClick={() => onSelect(selected ? null : flight.id)}
                className="hover:bg-secondary data-[state=selected]:bg-accent cursor-pointer border-0"
              >
                <TableCell className={cn(CELL, FIRST, 'font-mono')}>
                  {new Date(flight.startedAt).toLocaleDateString(i18n.language, DAY)}
                </TableCell>
                <TableCell className={CELL}>
                  <span className="font-mono">{flight.aircraft.icao ?? ''}</span>
                  {!compact && (
                    <span className="text-muted-foreground ml-2">
                      {flight.aircraft.name ??
                        (flight.aircraft.icao ? '' : t('logbook.unknownAircraft'))}
                    </span>
                  )}
                </TableCell>
                <TableCell className={CELL}>{place(flight.departure)}</TableCell>
                <TableCell className={CELL}>{place(flight.arrival)}</TableCell>
                <TableCell className={cn(CELL, NUMBER)}>
                  {formatDuration(flight.airTimeSec)}
                </TableCell>
                {!compact && (
                  <TableCell className={cn(CELL, NUMBER)}>
                    {units.distance(flight.distanceNm, 0)}
                  </TableCell>
                )}
                {!compact && (
                  <TableCell className={cn(CELL, 'font-mono')}>
                    {landing?.runway?.runway ?? ''}
                  </TableCell>
                )}
                <TableCell className={cn(CELL, NUMBER, rating)}>
                  {landing ? units.verticalSpeed(landing.touchdownRateFpm) : ''}
                </TableCell>
                {!compact && (
                  <TableCell
                    className={cn(
                      CELL,
                      flight.status === 'complete' ? rating : 'text-muted-foreground'
                    )}
                  >
                    {flight.status === 'aborted'
                      ? t('logbook.aborted')
                      : flight.status === 'active'
                        ? t('logbook.active')
                        : landing
                          ? t(`landing.rating.${landing.rating}`)
                          : ''}
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
        <TableFooter className="bg-transparent font-normal">
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={4} className={cn(FOOT, FIRST, 'text-muted-foreground')}>
              {t('logbook.table.total', { count: complete.length })}
              {interrupted > 0 && `, ${t('logbook.table.interrupted', { count: interrupted })}`}
            </TableCell>
            <TableCell className={cn(FOOT, NUMBER)}>{formatDuration(airTimeSec)}</TableCell>
            {!compact && (
              <TableCell className={cn(FOOT, NUMBER)}>{units.distance(distanceNm, 0)}</TableCell>
            )}
            <TableCell colSpan={compact ? 1 : 3} className={FOOT} />
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}
