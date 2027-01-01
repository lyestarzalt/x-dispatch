import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { CommandPalette } from './components/CommandPalette';
import { ErrorBoundary } from './components/ErrorBoundary';
import Map from './components/Map';
import { OfflineBanner } from './components/OfflineBanner';
import { SectionErrorBoundary } from './components/SectionErrorBoundary';
import { TitleBar } from './components/TitleBar';
import { UpdateAvailableToast } from './components/UpdateAvailableToast';
import { ZoomIndicator } from './components/ZoomIndicator';
import { AppActionConfirmDialog } from './components/dialogs/AppActionConfirmDialog';
import { FirstLaunchNotices } from './components/dialogs/FirstLaunchNotices';
import { KeyboardShortcutsDialog } from './components/dialogs/KeyboardShortcutsDialog';
import { RemoteConnectionBanner } from './components/remote/RemoteConnectionBanner';
import ErrorScreen from './components/screens/ErrorScreen';
import LoadingScreen from './components/screens/LoadingScreen';
import SetupScreen from './components/screens/SetupScreen';
import { Toaster } from './components/ui/sonner';
import { FullScreenSpinner } from './components/ui/spinner';
import { TooltipProvider } from './components/ui/tooltip';
import { useAddonRestorePrompt } from './hooks/useAddonRestorePrompt';
import { useAppActions } from './hooks/useAppActions';
import { useAssistantCommands } from './hooks/useAssistantCommands';
import { useDiscordPresenceSync } from './hooks/useDiscordPresenceSync';
import { useFlightStripWindowSync } from './hooks/useFlightStripWindowSync';
import { useIsRemoteClient } from './hooks/useIsRemoteClient';
import { useNativeShell } from './hooks/useNativeShell';
import { useSettingsStorageSync } from './hooks/useSettingsStorageSync';
import { useSharedPlanSync } from './hooks/useSharedPlanSync';
import { useTaxiGuidancePublisher } from './hooks/useTaxiGuidancePublisher';
import { useXPlanePortSync } from './hooks/useXPlanePortSync';
import './i18n';
import { startupBucket } from './lib/analytics/buckets';
import type { AnalyticsRescanKind } from './lib/analytics/events';
import { markStartup, startupSteps } from './lib/analytics/startupSteps';
import type { Airport } from './lib/xplaneServices/dataService';
import { QueryProvider, trackEvent } from './queries';
import { setAirportsList } from './queries/useAirportsListQuery';
import { useAppStore } from './stores/appStore';
import { initializeFontSize, useSettingsStore } from './stores/settingsStore';
import { initializeTheme } from './stores/themeStore';

type AppState = 'checking' | 'setup' | 'loading' | 'ready' | 'error';

initializeTheme();
initializeFontSize();

function AppContent() {
  useFlightStripWindowSync();
  // The flight strip window saves settings too, from its own panel; follow them.
  useSettingsStorageSync();
  useXPlanePortSync();
  useDiscordPresenceSync();
  useTaxiGuidancePublisher();
  useSharedPlanSync();
  useNativeShell();
  const queryClient = useQueryClient();
  const [appState, setAppState] = useState<AppState>('checking');
  useAppActions(appState === 'ready');
  useAssistantCommands(appState === 'ready');
  const isRemoteClient = useIsRemoteClient();
  useAddonRestorePrompt(appState === 'ready' && !isRemoteClient);
  const [airports, setAirports] = useState<Airport[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Startup time is only meaningful when no setup screen waited on the user.
  const setupShownRef = useRef(false);
  const startupReportedRef = useRef(false);

  useEffect(() => {
    async function checkSetup() {
      try {
        const isComplete = await window.appAPI.isSetupComplete();
        if (isComplete) {
          setAppState('loading');
        } else {
          setupShownRef.current = true;
          setAppState('setup');
        }
      } catch {
        setupShownRef.current = true;
        setAppState('setup');
      }
    }
    checkSetup();
  }, []);

  const handleSetupComplete = useCallback(() => {
    setAppState('loading');
  }, []);

  const handleLoadingComplete = useCallback(
    async (fromCache: boolean, rescan: AnalyticsRescanKind | null) => {
      try {
        const data = await window.airportAPI.getAirports();
        markStartup('airports_listed');
        useSettingsStore.getState().adoptShownAirportCodes(data);
        setAirports(data);
        setAirportsList(queryClient, data);
        setAppState('ready');
        if (!setupShownRef.current && !startupReportedRef.current) {
          startupReportedRef.current = true;
          trackEvent('app_ready', {
            startup: startupBucket(performance.now()),
            from_cache: fromCache,
            ...startupSteps(),
            ...(fromCache ? {} : { rescan: rescan ?? 'other' }),
          });
        }
      } catch (err) {
        window.appAPI.log.error('Failed to fetch airports after loading', err);
        setLoadError((err as Error).message);
        setAppState('error');
      }
    },
    [queryClient]
  );

  const handleConfigurePath = useCallback(() => {
    setupShownRef.current = true;
    setAppState('setup');
  }, []);

  // Refresh airports when custom scenery changes (via addon manager rescan)
  useEffect(() => {
    return window.appAPI.onAirportsUpdated(async () => {
      try {
        const data = await window.airportAPI.getAirports();
        useSettingsStore.getState().adoptShownAirportCodes(data);
        setAirports(data);
        setAirportsList(queryClient, data);
      } catch (err) {
        window.appAPI.log.error('Failed to refresh airports after resync', err);
      }
    });
  }, [queryClient]);

  // Auto-navigate to the user's home airport on first reach of 'ready'.
  // Reads settings imperatively (not as a reactive selector) so toggling
  // the setting later in the same session doesn't re-fire the nav. The
  // pendingAirportSelectionIcao pipeline silently no-ops if the ICAO
  // isn't in the cached airport list, so stale homes are safe.
  const didAutoNavigateRef = useRef(false);
  useEffect(() => {
    if (appState !== 'ready' || didAutoNavigateRef.current) return;
    const { homeIcao, autoNavigateHomeOnStart } = useSettingsStore.getState().airports;
    if (autoNavigateHomeOnStart && homeIcao) {
      useAppStore.getState().requestSelectAirport(homeIcao);
    }
    didAutoNavigateRef.current = true;
  }, [appState]);

  let content: ReactNode;
  if (appState === 'checking') {
    content = <FullScreenSpinner />;
  } else if (appState === 'setup') {
    content = <SetupScreen onComplete={handleSetupComplete} />;
  } else if (appState === 'loading') {
    content = (
      <LoadingScreen onComplete={handleLoadingComplete} onConfigurePath={handleConfigurePath} />
    );
  } else if (appState === 'error') {
    content = (
      <ErrorScreen
        message={loadError || undefined}
        onConfigure={handleConfigurePath}
        onRetry={() => window.location.reload()}
      />
    );
  } else {
    content = (
      <SectionErrorBoundary name="Map">
        <Map airports={airports} />
        <FirstLaunchNotices />
        <AppActionConfirmDialog />
        <CommandPalette airports={airports} />
      </SectionErrorBoundary>
    );
  }

  return (
    <div className="bg-background flex h-screen w-screen flex-col overflow-hidden">
      <TitleBar />
      <OfflineBanner />
      <ZoomIndicator />
      <KeyboardShortcutsDialog />
      <div className="min-h-0 flex-1">{content}</div>
    </div>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <QueryProvider>
        <MotionConfig reducedMotion="user">
          {/* Native tooltip cadence: a beat before the first one, instant between neighbors */}
          <TooltipProvider delayDuration={500} skipDelayDuration={300}>
            <AppContent />
            <UpdateAvailableToast />
            <Toaster position="bottom-center" />
            <RemoteConnectionBanner />
          </TooltipProvider>
        </MotionConfig>
      </QueryProvider>
    </ErrorBoundary>
  );
}

export default App;
