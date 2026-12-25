/**
 * The modal dialogs that float over the map. They live in their own component
 * so that opening or closing one updates only this subtree: the Map component
 * subscribes to dozens of store slices and renders every panel beneath it, so
 * a dialog flag read there used to re-render the whole map tree each toggle.
 */
import { Suspense, lazy } from 'react';
import { useAppStore } from '@/stores/appStore';

// Read after the map is on screen, not with it: together they are most of the window's code.
// Each is mounted as soon as it is read, open or not, so what it does while closed still runs.
const LaunchDialog = lazy(() => import('@/components/dialogs/LaunchDialog'));
const LogbookDialog = lazy(() => import('@/components/dialogs/LogbookDialog'));
const SettingsDialog = lazy(() => import('@/components/dialogs/SettingsDialog'));

export function MapDialogs() {
  const showSettings = useAppStore((s) => s.showSettings);
  const showLaunchDialog = useAppStore((s) => s.showLaunchDialog);
  const startPosition = useAppStore((s) => s.startPosition);
  const setShowSettings = useAppStore((s) => s.setShowSettings);
  const setShowLaunchDialog = useAppStore((s) => s.setShowLaunchDialog);

  return (
    <>
      <Suspense fallback={null}>
        <SettingsDialog open={showSettings} onClose={() => setShowSettings(false)} />
      </Suspense>
      <Suspense fallback={null}>
        <LaunchDialog
          open={showLaunchDialog}
          onClose={() => setShowLaunchDialog(false)}
          startPosition={startPosition}
        />
      </Suspense>
      <Suspense fallback={null}>
        <LogbookDialog />
      </Suspense>
    </>
  );
}
