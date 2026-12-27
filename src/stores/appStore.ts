import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type { AddonManagerAction } from '@/lib/addonManager/managerActions';
import { ADDON_ACTION_TAB } from '@/lib/addonManager/managerActions';
import type { AddonManagerTab, AirportPanelTab, SettingsTab } from '@/lib/nativeShell/appUrl';
import type { ParsedAirport } from '@/types/apt';
import type { NavLayerVisibility } from '@/types/layers';
import type { ResolvedProcedure as SelectedProcedure } from '@/types/navigation';
import type { StartPosition } from '@/types/position';
import type { TrueDegrees } from '@/types/units';

interface AppState {
  selectedICAO: string | null;
  selectedAirportData: ParsedAirport | null;
  selectedAirportIsCustom: boolean;
  showSidebar: boolean;
  showSettings: boolean;
  /** Request for the Settings dialog to open on a tab (the menu's Check for Updates); it clears it. */
  pendingSettingsTab: SettingsTabRequest | null;
  /** With `pendingSettingsTab`: the row to bring into view, by its title's translation key. */
  pendingSettingsTitle: string | null;
  /** The search over airports, actions and settings (Cmd/Ctrl+K). */
  showCommandPalette: boolean;
  /** What the quick search opens with: empty, or a prefix that narrows it (`@` for airports). */
  commandPaletteQuery: string;
  showLaunchDialog: boolean;
  selectedProcedure: SelectedProcedure | null;
  startPosition: StartPosition | null;
  /**
   * ICAO of an airport that some component (flight-plan chip, SimBrief
   * dialog, etc.) has requested be loaded as the active airport. The Map
   * subscribes, looks the ICAO up in its airports list, runs the full
   * `selectAirport` flow (parse apt.dat, render layers), and clears.
   *
   * This is a request channel, not application state. Producers fire and
   * forget; the Map is the single consumer.
   */
  pendingAirportSelectionIcao: string | null;
  /** A link asked for a tab of the airport panel; the panel switches and clears. */
  pendingAirportTab: { icao: string; tab: AirportPanelTab } | null;
  /** The airport panel asked the map to frame the selected airport again; the Map clears it. */
  pendingFrameAirport: boolean;
  /** A link asked for a runway end as the start position; the Map resolves it once the airport is loaded. */
  pendingStartRunway: { icao: string; runway: string } | null;
  /** An assistant asked for a gate as the start position, by its index in the airport's list; the Map resolves it. */
  pendingStartGate: { icao: string; index: number } | null;
  pendingLaunch: boolean;
  /** An assistant asked the map for something only the map can do; the Map runs it and clears it. */
  pendingMapCommand: MapCommand | null;
  showAddonManager: boolean;
  /** Tab the Addon Manager opens on; it clears it. */
  pendingAddonTab: AddonManagerTab | null;
  /** A dialog of the add-on manager to open once it is up (asked for by the quick search). */
  pendingAddonAction: AddonManagerAction | null;
  /** A link wants to fetch something remote; the dialog asks and resolves. */
  pendingConfirmation: AppActionConfirmation | null;
  /** Native full screen: no traffic lights, no OS controls, the title bar adapts. */
  windowFullScreen: boolean;
  showShortcuts: boolean;
  logbook: { open: boolean; tab: LogbookTab; flightId: string | null };

  selectAirport: (icao: string, data: ParsedAirport, isCustom?: boolean) => void;
  clearAirport: () => void;
  setShowSidebar: (show: boolean) => void;
  setShowSettings: (show: boolean) => void;
  /** `title`: a row of that tab to bring into view, by its title's translation key. */
  openSettings: (tab?: SettingsTabRequest | null, title?: string | null) => void;
  openCommandPalette: (query?: string) => void;
  closeCommandPalette: () => void;
  clearPendingSettingsTab: () => void;
  setShowLaunchDialog: (show: boolean) => void;
  selectProcedure: (procedure: SelectedProcedure | null) => void;
  setStartPosition: (position: StartPosition | null) => void;
  /** Producer: fire-and-forget request to navigate to an airport by ICAO. */
  requestSelectAirport: (icao: string) => void;
  /** Consumer: clears the pending request once handled (or to drop it). */
  clearPendingAirportSelection: () => void;
  requestAirportTab: (icao: string, tab: AirportPanelTab) => void;
  clearPendingAirportTab: () => void;
  /** Producer: bring the selected airport back into view, camera only. */
  requestFrameAirport: () => void;
  clearPendingFrameAirport: () => void;
  requestStartRunway: (icao: string, runway: string) => void;
  clearPendingStartRunway: () => void;
  requestStartGate: (icao: string, index: number) => void;
  /** An assistant asked to launch; the Launch dialog runs its own launch and clears it. */
  requestLaunch: () => void;
  clearPendingLaunch: () => void;
  clearPendingStartGate: () => void;
  requestMapCommand: (command: MapCommand) => void;
  clearPendingMapCommand: () => void;
  openAddonManager: (tab?: AddonManagerTab | null) => void;
  /** Opens the add-on manager on the tab `action` lives on, with that dialog up. */
  openAddonAction: (action: AddonManagerAction) => void;
  clearPendingAddonAction: () => void;
  closeAddonManager: () => void;
  clearPendingAddonTab: () => void;
  requestConfirmation: (confirmation: AppActionConfirmation) => void;
  /** Answers and clears the pending confirmation. */
  resolveConfirmation: (accepted: boolean) => void;
  setWindowFullScreen: (fullScreen: boolean) => void;
  setShowShortcuts: (show: boolean) => void;
  openLogbook: (tab?: LogbookTab, flightId?: string | null) => void;
  closeLogbook: () => void;
  setLogbookTab: (tab: LogbookTab) => void;
  setLogbookFlight: (flightId: string | null) => void;
}

/** What an assistant can ask of the map. Each one is something the pilot does with a click. */
export type MapCommand =
  | { kind: 'startHelipad'; icao: string; index: number }
  | { kind: 'startPin'; latitude: number; longitude: number; heading: TrueDegrees }
  | { kind: 'navLayers'; layers: Partial<Pick<NavLayerVisibility, NavLayerSwitch>> }
  | { kind: 'viewPlan' }
  | { kind: 'viewPosition'; latitude: number; longitude: number; zoom: number };

/** The nav layers that are plain on/off switches in the Layers panel. */
export type NavLayerSwitch = 'navaids' | 'ils' | 'airspaces' | 'natTracks';

export type LogbookTab = 'flights' | 'landings' | 'launches' | 'achievements';
export type SettingsTabRequest = SettingsTab;

/** What a link wants to download, shown to the user before anything is fetched. */
export interface AppActionConfirmation {
  kind: 'import-url';
  url: string;
  host: string;
  path: string;
  resolve: (accepted: boolean) => void;
}

export const useAppStore = create<AppState>()(
  subscribeWithSelector((set) => ({
    selectedICAO: null as string | null,
    selectedAirportData: null as ParsedAirport | null,
    selectedAirportIsCustom: false,
    showSidebar: true,
    showSettings: false,
    pendingSettingsTab: null as SettingsTabRequest | null,
    pendingSettingsTitle: null as string | null,
    showCommandPalette: false,
    commandPaletteQuery: '',
    showLaunchDialog: false,
    selectedProcedure: null as SelectedProcedure | null,
    startPosition: null as StartPosition | null,
    pendingAirportSelectionIcao: null as string | null,
    pendingAirportTab: null as { icao: string; tab: AirportPanelTab } | null,
    pendingFrameAirport: false,
    pendingStartRunway: null as { icao: string; runway: string } | null,
    pendingStartGate: null as { icao: string; index: number } | null,
    pendingLaunch: false,
    pendingMapCommand: null as MapCommand | null,
    showAddonManager: false,
    pendingAddonTab: null as AddonManagerTab | null,
    pendingAddonAction: null as AddonManagerAction | null,
    pendingConfirmation: null as AppActionConfirmation | null,
    windowFullScreen: false,
    showShortcuts: false,
    logbook: { open: false, tab: 'flights' as LogbookTab, flightId: null as string | null },

    selectAirport: (icao, data, isCustom) =>
      set({
        selectedICAO: icao,
        selectedAirportData: data,
        selectedAirportIsCustom: isCustom ?? false,
        showSidebar: true,
        // Clear procedure and start position when airport changes
        selectedProcedure: null,
        startPosition: null,
      }),

    clearAirport: () =>
      set({
        selectedICAO: null,
        selectedAirportData: null,
        selectedAirportIsCustom: false,
        selectedProcedure: null,
        startPosition: null,
      }),

    setShowSidebar: (show) => set({ showSidebar: show }),
    setShowSettings: (show) => set({ showSettings: show }),
    openSettings: (tab, title) =>
      set({
        showSettings: true,
        pendingSettingsTab: tab ?? null,
        pendingSettingsTitle: (tab && title) || null,
      }),
    clearPendingSettingsTab: () => set({ pendingSettingsTab: null, pendingSettingsTitle: null }),
    openCommandPalette: (query) =>
      set({ showCommandPalette: true, commandPaletteQuery: query ?? '' }),
    closeCommandPalette: () => set({ showCommandPalette: false }),
    setShowLaunchDialog: (show) => set({ showLaunchDialog: show }),

    selectProcedure: (procedure) => set({ selectedProcedure: procedure }),

    setStartPosition: (position) => set({ startPosition: position }),

    requestSelectAirport: (icao) =>
      set({ pendingAirportSelectionIcao: icao.toUpperCase(), pendingAirportTab: null }),

    clearPendingAirportSelection: () => set({ pendingAirportSelectionIcao: null }),

    requestAirportTab: (icao, tab) => set({ pendingAirportTab: { icao: icao.toUpperCase(), tab } }),
    clearPendingAirportTab: () => set({ pendingAirportTab: null }),
    requestFrameAirport: () => set({ pendingFrameAirport: true }),
    clearPendingFrameAirport: () => set({ pendingFrameAirport: false }),
    requestStartRunway: (icao, runway) =>
      set({ pendingStartRunway: { icao: icao.toUpperCase(), runway: runway.toUpperCase() } }),
    clearPendingStartRunway: () => set({ pendingStartRunway: null }),
    requestStartGate: (icao, index) =>
      set({ pendingStartGate: { icao: icao.toUpperCase(), index } }),
    clearPendingStartGate: () => set({ pendingStartGate: null }),
    requestLaunch: () => set({ showLaunchDialog: true, pendingLaunch: true }),
    clearPendingLaunch: () => set({ pendingLaunch: false }),
    requestMapCommand: (command) => set({ pendingMapCommand: command }),
    clearPendingMapCommand: () => set({ pendingMapCommand: null }),

    openAddonManager: (tab) =>
      set({ showAddonManager: true, pendingAddonTab: tab ?? null, pendingAddonAction: null }),
    closeAddonManager: () => set({ showAddonManager: false, pendingAddonAction: null }),
    clearPendingAddonTab: () => set({ pendingAddonTab: null }),
    openAddonAction: (action) =>
      set({
        showAddonManager: true,
        pendingAddonTab: ADDON_ACTION_TAB[action],
        pendingAddonAction: action,
      }),
    clearPendingAddonAction: () => set({ pendingAddonAction: null }),

    requestConfirmation: (confirmation) =>
      set((state) => {
        // Only one question at a time; a second link answers the first with "no".
        state.pendingConfirmation?.resolve(false);
        return { pendingConfirmation: confirmation };
      }),
    setWindowFullScreen: (fullScreen) => set({ windowFullScreen: fullScreen }),
    setShowShortcuts: (show) => set({ showShortcuts: show }),

    resolveConfirmation: (accepted) =>
      set((state) => {
        state.pendingConfirmation?.resolve(accepted);
        return { pendingConfirmation: null };
      }),

    openLogbook: (tab, flightId) =>
      set((state) => ({
        logbook: {
          open: true,
          tab: tab ?? state.logbook.tab,
          flightId: flightId === undefined ? state.logbook.flightId : flightId,
        },
      })),
    closeLogbook: () => set((state) => ({ logbook: { ...state.logbook, open: false } })),
    setLogbookTab: (tab) => set((state) => ({ logbook: { ...state.logbook, tab } })),
    setLogbookFlight: (flightId) => set((state) => ({ logbook: { ...state.logbook, flightId } })),
  }))
);
