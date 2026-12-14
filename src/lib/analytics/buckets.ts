import {
  ANALYTICS_FMS_FORMATS,
  type AnalyticsDialogTimeBucket,
  type AnalyticsFmsFormat,
  type AnalyticsFrameTimeBucket,
  type AnalyticsPixelBucket,
  type AnalyticsScaleBucket,
  type AnalyticsStartupBucket,
  type AnalyticsStepBucket,
  type AnalyticsWidthBucket,
} from './events';

/** Time from window load to the map being ready. */
export function startupBucket(ms: number): AnalyticsStartupBucket {
  if (ms < 2_000) return 'under_2s';
  if (ms < 5_000) return '2_5s';
  if (ms < 10_000) return '5_10s';
  if (ms < 30_000) return '10_30s';
  if (ms < 60_000) return '30_60s';
  return 'over_60s';
}

/** How long one step of a start took. */
export function stepBucket(ms: number): AnalyticsStepBucket {
  if (ms < 500) return 'under_500ms';
  if (ms < 2_000) return '500ms_2s';
  if (ms < 5_000) return '2_5s';
  if (ms < 10_000) return '5_10s';
  if (ms < 30_000) return '10_30s';
  return 'over_30s';
}

/** The 3D preview's middle frame time; null when it was never turned. */
export function frameTimeBucket(ms: number | null): AnalyticsFrameTimeBucket {
  if (ms === null) return 'none';
  if (ms < 20) return 'under_20ms';
  if (ms < 35) return '20_35ms';
  if (ms < 50) return '35_50ms';
  return 'over_50ms';
}

/** The pixels the 3D preview draws each frame. */
export function pixelBucket(pixels: number): AnalyticsPixelBucket {
  if (pixels < 1e6) return 'under_1mp';
  if (pixels < 2e6) return '1_2mp';
  if (pixels < 4e6) return '2_4mp';
  return 'over_4mp';
}

/** Window width in DIPs (CSS pixels). */
export function widthBucket(width: number): AnalyticsWidthBucket {
  if (width < 1280) return 'under_1280';
  if (width < 1600) return '1280_1599';
  if (width < 1920) return '1600_1919';
  if (width < 2560) return '1920_2559';
  return '2560_plus';
}

const SCALE_STEPS: readonly AnalyticsScaleBucket[] = ['1', '1.25', '1.5', '1.75', '2'];

/** Display scaling factor, e.g. 1.5 for Windows 150%. */
export function scaleBucket(factor: number): AnalyticsScaleBucket {
  const step = SCALE_STEPS.find((s) => Math.abs(Number(s) - factor) < 0.01);
  return step ?? 'other';
}

/** How long a dialog stayed open. */
export function dialogTimeBucket(ms: number): AnalyticsDialogTimeBucket {
  if (ms < 10_000) return 'under_10s';
  if (ms < 60_000) return '10_60s';
  if (ms < 300_000) return '1_5m';
  return 'over_5m';
}

/** A SimBrief download key as reported; keys outside the known list become "other". */
export function analyticsFmsFormat(key: string): AnalyticsFmsFormat {
  return (ANALYTICS_FMS_FORMATS as readonly string[]).includes(key)
    ? (key as AnalyticsFmsFormat)
    : 'other';
}
