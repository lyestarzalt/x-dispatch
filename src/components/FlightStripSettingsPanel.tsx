import { Suspense, lazy } from 'react';
import { Spinner } from '@/components/ui/spinner';

// Loaded on the first open: the strip window starts without the settings page and
// the drag-to-reorder list it brings.
const FlightStripSection = lazy(
  () => import('@/components/dialogs/SettingsDialog/sections/FlightStripSection')
);
/** The section's layout for the strip's width; a prop value, not text. */
const PANEL_LAYOUT = 'panel';

/**
 * The Flight Strip settings, shown under the strip in its own window so they can be
 * changed from the cockpit with the strip in view (GitHub #471). The same page as
 * Settings → Flight Strip, laid out for the strip's width.
 */
export function FlightStripSettingsPanel() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      }
    >
      <FlightStripSection layout={PANEL_LAYOUT} />
    </Suspense>
  );
}
