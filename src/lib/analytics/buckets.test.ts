import { describe, expect, it } from 'vitest';
import { FMS_FORMATS } from '@/lib/simbrief/fmsFormats';
import {
  analyticsFmsFormat,
  dialogTimeBucket,
  frameTimeBucket,
  scaleBucket,
  startupBucket,
  widthBucket,
} from './buckets';
import { sanitizeEvent } from './events';

describe('analytics buckets', () => {
  it('buckets startup time', () => {
    expect(startupBucket(1_200)).toBe('under_2s');
    expect(startupBucket(2_000)).toBe('2_5s');
    expect(startupBucket(7_500)).toBe('5_10s');
    // Past 10 s the wait is split further, so a 12 s start and a 60 s one stay apart.
    expect(startupBucket(12_000)).toBe('10_30s');
    expect(startupBucket(42_000)).toBe('30_60s');
    expect(startupBucket(95_000)).toBe('over_60s');
  });

  it('buckets window width', () => {
    expect(widthBucket(1024)).toBe('under_1280');
    expect(widthBucket(1440)).toBe('1280_1599');
    expect(widthBucket(1680)).toBe('1600_1919');
    expect(widthBucket(1920)).toBe('1920_2559');
    expect(widthBucket(3840)).toBe('2560_plus');
  });

  it('snaps display scaling to the common Windows and macOS steps', () => {
    expect(scaleBucket(1)).toBe('1');
    expect(scaleBucket(1.25)).toBe('1.25');
    expect(scaleBucket(1.5)).toBe('1.5');
    expect(scaleBucket(2)).toBe('2');
    expect(scaleBucket(1.1)).toBe('other');
  });

  it('buckets how long a dialog stayed open', () => {
    expect(dialogTimeBucket(4_000)).toBe('under_10s');
    expect(dialogTimeBucket(10_000)).toBe('10_60s');
    expect(dialogTimeBucket(90_000)).toBe('1_5m');
    expect(dialogTimeBucket(600_000)).toBe('over_5m');
  });

  it('produces values the event allowlist accepts', () => {
    expect(
      sanitizeEvent('app_ready', { startup: startupBucket(3_000), from_cache: true })
    ).not.toBeNull();
    expect(
      sanitizeEvent('app_ready', { startup: startupBucket(95_000), from_cache: true })
    ).not.toBeNull();
    expect(
      sanitizeEvent('display', {
        window_width: widthBucket(1920),
        scale: scaleBucket(1.5),
        maximized: true,
        fullscreen: false,
      })
    ).not.toBeNull();
    expect(sanitizeEvent('shortcut_used', { shortcut: 'focus_search' })).not.toBeNull();
    expect(
      sanitizeEvent('deep_link_opened', { action: 'airport', source: 'website' })
    ).not.toBeNull();
    expect(sanitizeEvent('deep_link_opened', { action: 'install', source: 'none' })).toBeNull();
    expect(
      sanitizeEvent('error_shown', { area: 'fms_export', action: 'export_fms', code: null })
    ).not.toBeNull();
    expect(
      sanitizeEvent('error_shown', { area: 'Could not save file', action: 'export_fms' })
    ).toBeNull();
    // An error with no action is not accepted: every error says what was being done.
    expect(sanitizeEvent('error_shown', { area: 'fms_export' })).toBeNull();
    expect(
      sanitizeEvent('error_shown', { area: 'fms_export', action: 'export_fms', code: 'C:\\x' })
    ).toBeNull();
    expect(
      sanitizeEvent('launch_abandoned', {
        aircraft_selected: true,
        launch_failed: false,
        time_open: dialogTimeBucket(45_000),
      })
    ).not.toBeNull();
  });

  it('reports every known FMS format by key and anything else as other', () => {
    for (const { key } of FMS_FORMATS) {
      expect(analyticsFmsFormat(key)).toBe(key);
      expect(sanitizeEvent('fms_exported', { format: analyticsFmsFormat(key) })).not.toBeNull();
    }
    expect(analyticsFmsFormat('my-custom')).toBe('other');
  });

  it('buckets the 3D preview frame time, and none when it was never turned', () => {
    expect(frameTimeBucket(null)).toBe('none');
    expect(frameTimeBucket(16.7)).toBe('under_20ms');
    expect(frameTimeBucket(20)).toBe('20_35ms');
    expect(frameTimeBucket(49.9)).toBe('35_50ms');
    expect(frameTimeBucket(50)).toBe('over_50ms');
  });
});
