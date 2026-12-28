import { useTranslation } from 'react-i18next';
import { type RunwaySlope, formatSlopePercent } from '@/lib/airports/runwaySlope';
import { KvRow } from './KvRow';

/** The facts of one runway end as label and value rows: its course, and its slope when known. */
export function RunwayFacts({
  courseDisplay,
  slope,
}: {
  /** The end's course, already in the pilot's course setting. */
  courseDisplay: string;
  /** Null when the navigation data does not give this runway's slope. */
  slope: RunwaySlope | null;
}) {
  const { t } = useTranslation();
  return (
    <div className="pl-1 text-sm">
      <KvRow label={t('airportInfo.runwayCourse')} value={courseDisplay} />
      {slope && (
        <KvRow
          label={t('airportInfo.runwaySlope.label')}
          value={
            <span
              title={
                slope.published
                  ? t('airportInfo.runwaySlope.published')
                  : t('airportInfo.runwaySlope.computed')
              }
            >
              {t('airportInfo.runwaySlope.value', { value: formatSlopePercent(slope.percent) })}
            </span>
          }
        />
      )}
    </div>
  );
}
