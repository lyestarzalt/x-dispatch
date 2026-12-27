import { useEffect } from 'react';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import i18n from 'i18next';
import { toast } from 'sonner';
import { importFmsFile } from '@/lib/flightplan/importFms';
import { createAirportHistory } from '@/lib/nativeShell/airportHistory';
import type { MenuChecks, MenuCommand, MenuLayerCommand } from '@/lib/nativeShell/appMenu';
import type { DesktopPrefs } from '@/lib/nativeShell/desktopPrefs';
import type { NativeLabels } from '@/lib/nativeShell/labels';
import { createWheelZoom, isUndoKey, undoTarget } from '@/lib/nativeShell/pageKeys';
import { toastError } from '@/lib/utils/toastError';
import { airportsListQuery } from '@/queries/useAirportsListQuery';
import { trackEvent } from '@/queries/useAnalytics';
import { type NavLayerSwitch, useAppStore } from '@/stores/appStore';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { useMapStore } from '@/stores/mapStore';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { ZOOM_LEVEL_RANGE, useSettingsStore } from '@/stores/settingsStore';
import { useTaxiRouteStore } from '@/stores/taxiRouteStore';
import type { NavLayerVisibility } from '@/types/layers';

/** The airports opened this session, for Previous and Next Airport. */
const airportHistory = createAirportHistory();

/** The Map menu's switches and the layer each one turns on and off. */
const MENU_LAYERS: Record<MenuLayerCommand, NavLayerSwitch> = {
  layerNavaids: 'navaids',
  layerIls: 'ils',
  layerAirspaces: 'airspaces',
  layerNatTracks: 'natTracks',
};

function menuChecks(visibility: NavLayerVisibility): MenuChecks {
  return Object.fromEntries(
    Object.entries(MENU_LAYERS).map(([id, layer]) => [id, visibility[layer]])
  );
}

function translatedLabels(): NativeLabels {
  const t = i18n.t.bind(i18n);
  return {
    menu: {
      settings: t('nativeShell.menu.settings'),
      edit: t('nativeShell.menu.edit'),
      window: t('nativeShell.menu.window'),
      help: t('nativeShell.menu.help'),
      website: t('nativeShell.menu.website'),
      discord: t('nativeShell.menu.discord'),
      checkForUpdates: t('nativeShell.menu.checkForUpdates'),
      recentAirports: t('nativeShell.menu.recentAirports'),
      file: t('nativeShell.menu.file'),
      openFlightPlan: t('nativeShell.menu.openFlightPlan'),
      importSimbrief: t('nativeShell.menu.importSimbrief'),
      launchXPlane: t('nativeShell.menu.launchXPlane'),
      findAirport: t('nativeShell.menu.findAirport'),
      commandPalette: t('nativeShell.menu.commandPalette'),
      view: t('nativeShell.menu.view'),
      zoomIn: t('nativeShell.menu.zoomIn'),
      zoomOut: t('nativeShell.menu.zoomOut'),
      zoomReset: t('nativeShell.menu.zoomReset'),
      toggleSidebar: t('nativeShell.menu.toggleSidebar'),
      flightStripWindow: t('nativeShell.menu.flightStripWindow'),
      flightStripLock: t('nativeShell.menu.flightStripLock'),
      toggleFullScreen: t('nativeShell.menu.toggleFullScreen'),
      close: t('nativeShell.menu.close'),
      keyboardShortcuts: t('nativeShell.menu.keyboardShortcuts'),
      openLogs: t('nativeShell.menu.openLogs'),
      undo: t('common.undo'),
      redo: t('nativeShell.menu.redo'),
      cut: t('nativeShell.menu.cut'),
      copy: t('nativeShell.menu.copy'),
      paste: t('nativeShell.menu.paste'),
      selectAll: t('nativeShell.menu.selectAll'),
      flight: t('nativeShell.menu.flight'),
      planFlight: t('toolbar.planFlight'),
      explore: t('explore.title'),
      logbook: t('toolbar.logbook'),
      addons: t('toolbar.addons'),
      map: t('nativeShell.menu.map'),
      layerNavaids: t('layers.items.navaids'),
      layerIls: t('layers.items.ils'),
      layerAirspaces: t('layers.navigation.airspaces'),
      layerNatTracks: t('toolbar.natTracks'),
      previousAirport: t('nativeShell.menu.previousAirport'),
      nextAirport: t('nativeShell.menu.nextAirport'),
      showWindow: t('nativeShell.menu.showWindow'),
      quit: t('nativeShell.crash.quit'),
    },
    crash: {
      title: t('nativeShell.crash.title'),
      message: t('nativeShell.crash.message'),
      reload: t('nativeShell.crash.reload'),
      quit: t('nativeShell.crash.quit'),
    },
    unresponsive: {
      title: t('nativeShell.unresponsive.title'),
      message: t('nativeShell.unresponsive.message'),
      wait: t('nativeShell.unresponsive.wait'),
    },
  };
}

function zoomBy(steps: number) {
  const { appearance, setZoomLevel } = useSettingsStore.getState();
  const { min, max, step } = ZOOM_LEVEL_RANGE;
  const next = steps === 0 ? 1 : appearance.zoomLevel + steps * step;
  setZoomLevel(Math.round(Math.min(max, Math.max(min, next)) * 100) / 100);
}

/** Escape closes a Radix dialog or menu; true when something was open to close. */
function closeTopmostOverlay(): boolean {
  const open = document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]'
  );
  if (!open) return false;
  const target = document.activeElement instanceof HTMLElement ? document.activeElement : open;
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return true;
}

/** A plan file's text, from File ▸ Open or a file dropped on the window. */
function loadPlanText(content: string, queryClient: QueryClient): void {
  const airports = queryClient.getQueryData(airportsListQuery.queryKey) ?? [];
  const loaded = importFmsFile(content, airports);
  trackEvent('flight_plan_file_loaded', { success: loaded });
  if (!loaded)
    toastError(
      'flight_plan',
      { action: 'load_plan_file', cause: 'unreadable' },
      i18n.t('toolbar.loadPlanFailed')
    );
}

/** Typing goes to the field: its own undo, not the app's. */
function isTextField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input, textarea, select'))
  );
}

/** Undo outside a text field; true when there was something to take back. */
function undoLastChange(): boolean {
  const taxi = useTaxiRouteStore.getState();
  const planner = usePlanBuilderStore.getState();
  const target = undoTarget({
    taxi: {
      drawing: taxi.clickModeEnabled,
      mode: taxi.mode,
      nodes: taxi.networkNodeIds.length,
      waypoints: taxi.waypoints.length,
    },
    planHasUndo: planner.undoDraft !== null,
  });
  if (target === 'taxiNetwork') taxi.undo();
  else if (target === 'taxiFreehand') taxi.removeLastWaypoint();
  else if (target === 'plan' && planner.undoDraft) planner.restoreDraft(planner.undoDraft);
  return target !== null;
}

async function runMenuCommand(command: MenuCommand, queryClient: QueryClient): Promise<void> {
  const app = useAppStore.getState();
  switch (command) {
    case 'openFlightPlan': {
      const result = await window.flightPlanAPI.openFile();
      if (result) loadPlanText(result.content, queryClient);
      return;
    }
    case 'importSimbrief':
      useFlightPlanStore.getState().openSimbriefDialog({ autoFetch: true });
      return;
    case 'launchXPlane':
      app.setShowLaunchDialog(true);
      return;
    case 'zoomIn':
      zoomBy(1);
      return;
    case 'zoomOut':
      zoomBy(-1);
      return;
    case 'zoomReset':
      zoomBy(0);
      return;
    case 'toggleSidebar':
      app.setShowSidebar(!app.showSidebar);
      return;
    case 'keyboardShortcuts':
      app.setShowShortcuts(true);
      return;
    case 'commandPalette':
      if (app.showCommandPalette) app.closeCommandPalette();
      else app.openCommandPalette();
      return;
    case 'closeWindow':
      if (!closeTopmostOverlay()) await window.appAPI.closeWindow();
      return;
    case 'flightStripLock':
      useSettingsStore.getState().toggleFlightStripLock();
      return;
    case 'planFlight':
      usePlanBuilderStore.getState().open();
      return;
    case 'explore':
      usePlanBuilderStore.getState().openExplore('routes');
      return;
    case 'logbook':
      app.openLogbook();
      return;
    case 'addons':
      app.openAddonManager();
      return;
    case 'layerNavaids':
    case 'layerIls':
    case 'layerAirspaces':
    case 'layerNatTracks': {
      const layer = MENU_LAYERS[command];
      const on = useMapStore.getState().navVisibility[layer];
      app.requestMapCommand({ kind: 'navLayers', layers: { [layer]: !on } });
      return;
    }
    case 'previousAirport':
    case 'nextAirport': {
      const icao = command === 'previousAirport' ? airportHistory.back() : airportHistory.forward();
      if (icao) app.requestSelectAirport(icao);
      return;
    }
    case 'flightStripWindow':
    case 'focusSearch':
    case 'openLogs':
      // Main handles these itself.
      return;
  }
}

/**
 * Desktop window only: keeps main's native menu and crash dialog in the UI
 * language, and opens Settings when the menu asks for it.
 */
export function useNativeShell() {
  const queryClient = useQueryClient();

  // Inactive window: the title bar dims, as every native window does.
  useEffect(() => {
    if (window.appAPI.isRemoteClient) return;
    // Styles that differ per system (macOS keeps its own scrollbars) read this.
    document.documentElement.dataset.platform = window.appAPI.platform;
    const apply = (focused: boolean) =>
      document.documentElement.toggleAttribute('data-window-inactive', !focused);
    const setFullScreen = useAppStore.getState().setWindowFullScreen;
    void window.appAPI.getWindowState().then((state) => {
      apply(state.focused);
      setFullScreen(state.fullScreen);
    });
    const offFocus = window.appAPI.onWindowFocus(apply);
    const offFullScreen = window.appAPI.onFullScreen((fullScreen) => {
      setFullScreen(fullScreen);
      if (fullScreen) {
        const keys = window.appAPI.platform === 'darwin' ? '⌃⌘F' : 'F11';
        toast(i18n.t('titleBar.fullScreenHint', { keys }), { duration: 3000 });
      }
    });
    return () => {
      offFocus();
      offFullScreen();
    };
  }, []);

  // Menu items and accelerators: main forwards the command, the stores do the work.
  useEffect(() => {
    if (window.appAPI.isRemoteClient) return;
    return window.appAPI.onMenuCommand((command) => void runMenuCommand(command, queryClient));
  }, [queryClient]);

  // Undo for what was drawn or cleared; a text field keeps the key for its own typing.
  useEffect(() => {
    if (window.appAPI.isRemoteClient) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isUndoKey(event, window.appAPI.platform) || isTextField(event.target)) return;
      if (undoLastChange()) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Windows and Linux: Ctrl+wheel changes Interface Zoom. The map and the 3D view keep
  // the wheel for themselves; on macOS a trackpad pinch arrives as Ctrl+wheel, so not there.
  useEffect(() => {
    if (window.appAPI.isRemoteClient || window.appAPI.platform === 'darwin') return;
    const wheelZoom = createWheelZoom();
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      if (event.target instanceof Element && event.target.closest('canvas, .maplibregl-map'))
        return;
      event.preventDefault();
      const steps = wheelZoom(event.deltaY);
      if (steps !== 0) zoomBy(steps);
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, []);

  // A flight plan file dropped on the window opens, as it does from File ▸ Open. Dialogs
  // with a drop zone of their own (Add-on Manager) keep their drops.
  useEffect(() => {
    if (window.appAPI.isRemoteClient) return;
    const onDrop = (event: DragEvent) => {
      const file = [...(event.dataTransfer?.files ?? [])].find((f) =>
        f.name.toLowerCase().endsWith('.fms')
      );
      if (!file || document.querySelector('[role="dialog"][data-state="open"]')) return;
      void file.text().then((content) => loadPlanText(content, queryClient));
    };
    document.addEventListener('drop', onDrop);
    return () => document.removeEventListener('drop', onDrop);
  }, [queryClient]);

  // The Map menu's ticks follow the layers, whatever switched them.
  useEffect(() => {
    if (window.appAPI.isRemoteClient) return;
    const push = (visibility: NavLayerVisibility) =>
      window.appAPI.setMenuChecks(menuChecks(visibility));
    push(useMapStore.getState().navVisibility);
    return useMapStore.subscribe((state, previous) => {
      if (state.navVisibility !== previous.navVisibility) push(state.navVisibility);
    });
  }, []);

  // Window behaviour main applies: pushed now and on every change.
  useEffect(() => {
    if (window.appAPI.isRemoteClient) return;
    const push = (desktop: DesktopPrefs) => window.appAPI.setDesktopPrefs({ ...desktop });
    push(useSettingsStore.getState().desktop);
    return useSettingsStore.subscribe((state, previous) => {
      if (state.desktop !== previous.desktop) push(state.desktop);
    });
  }, []);

  // Recent airports for the dock menu and jump list.
  useEffect(() => {
    if (window.appAPI.isRemoteClient) return;
    return useAppStore.subscribe(
      (s) => s.selectedICAO,
      (icao) => {
        if (icao) airportHistory.visit(icao);
        if (!icao || !useSettingsStore.getState().desktop.recentAirportsMenu) return;
        const airport = queryClient
          .getQueryData(airportsListQuery.queryKey)
          ?.find((a) => a.icao === icao);
        window.appAPI.noteAirportOpened(icao, airport?.name ?? '');
      }
    );
  }, [queryClient]);

  useEffect(() => {
    if (window.appAPI.isRemoteClient) return;
    const push = () => window.appAPI.setNativeLabels(translatedLabels());
    push();
    i18n.on('languageChanged', push);
    const unsubscribe = window.appAPI.onOpenSettings((tab) =>
      useAppStore.getState().openSettings(tab)
    );
    return () => {
      i18n.off('languageChanged', push);
      unsubscribe();
    };
  }, []);
}
