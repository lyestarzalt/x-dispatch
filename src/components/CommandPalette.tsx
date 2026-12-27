import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CircleDot,
  CloudDownload,
  Compass,
  FilePlus2,
  FileUp,
  FolderOpen,
  GalleryHorizontal,
  Globe,
  Keyboard,
  Layers,
  Lock,
  type LucideIcon,
  Map as MapIcon,
  MapPin,
  Maximize,
  MessageCircle,
  Mountain,
  Package,
  PanelLeft,
  Plane,
  RefreshCw,
  RotateCcw,
  Route,
  Settings,
  SunMoon,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AcceleratorKeys } from '@/components/AcceleratorKeys';
import { HighlightedText } from '@/components/HighlightedText';
import {
  type SettingsSearchEntry,
  isPageEntry,
  prepareSettingsSearch,
} from '@/components/dialogs/SettingsDialog/searchIndex';
import { settingsTab } from '@/components/dialogs/SettingsDialog/tabs';
import { useMapOverlays } from '@/components/layout/Toolbar/useMapOverlays';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Dialog, DialogDescription, DialogPanel, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { useUnits } from '@/hooks/useUnits';
import type { AddonManagerAction } from '@/lib/addonManager/managerActions';
import {
  AIRPORT_SEARCH_MIN_LENGTH,
  buildAirportSearchIndex,
  searchAirports,
} from '@/lib/airports/airportSearch';
import { PALETTE_PREFIXES, type PaletteScope, parsePaletteQuery } from '@/lib/commandPalette/query';
import { positionFromText, routeFromText } from '@/lib/commandPalette/smart';
import type { AddonManagerTab } from '@/lib/nativeShell/appUrl';
import type { AppMenuNode } from '@/lib/nativeShell/menuSerialization';
import { prepareDocuments, searchDocuments } from '@/lib/search/textSearch';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { trackEvent } from '@/queries';
import { type LogbookTab, type NavLayerSwitch, useAppStore } from '@/stores/appStore';
import { useCommandPaletteStore } from '@/stores/commandPaletteStore';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { useMapStore } from '@/stores/mapStore';
import { type ExploreTab, usePlanBuilderStore } from '@/stores/planBuilderStore';
import { useSceneryCoverageStore } from '@/stores/sceneryCoverageStore';
import { useThemeStore } from '@/stores/themeStore';
import type { Degrees } from '@/types/units';

interface PaletteAction {
  id: string;
  label: string;
  icon: LucideIcon;
  accelerator?: string;
  /** What kind of thing it is, shown at the right and searched ("Map layer"). */
  detail?: string;
  /** For a switch: whether it is on now. */
  on?: boolean;
  run: () => void;
}

type PaletteItem =
  | { kind: 'action'; id: string; action: PaletteAction }
  | { kind: 'airport'; id: string; airport: Airport }
  | { kind: 'setting'; id: string; entry: SettingsSearchEntry }
  /** Two airport codes were typed: a flight between them. */
  | { kind: 'route'; id: string; from: Airport; to: Airport }
  /** A position was typed: that place on the map. */
  | { kind: 'position'; id: string; latitude: Degrees; longitude: Degrees };

/** Dialogs of the add-on manager, each under the title it has there. */
const ADDON_ACTIONS: readonly (readonly [action: AddonManagerAction, labelKey: string])[] = [
  ['profiles', 'addonManager.profiles.manage'],
  ['orderSuggestions', 'addonManager.scenery.proposals.title'],
  ['libraryNames', 'addonManager.scenery.libraryList.title'],
  ['liverySearch', 'addonManager.liverySearch.open'],
];

/** The Logbook's other tabs; the first is the Logbook entry itself. */
const LOGBOOK_TABS: readonly LogbookTab[] = ['landings', 'achievements', 'launches'];

/** The add-on manager's other tabs; the Add-ons entry opens it where it was. */
const ADDON_TABS: readonly AddonManagerTab[] = ['scenery', 'installer'];

/** Explore's other tabs; the Explore entry opens Routes. */
const EXPLORE_TABS: readonly ExploreTab[] = ['random', 'weather', 'online', 'logbook'];

/** Switches the nav layer from wherever it is asked; the map answers the request. */
function toggleNatTracks(): void {
  const on = useMapStore.getState().navVisibility.natTracks;
  useAppStore.getState().requestMapCommand({ kind: 'navLayers', layers: { natTracks: !on } });
}

/** The map layers that are plain switches, with the label each has in the Layers panel. */
const LAYER_ACTIONS: readonly (readonly [layer: NavLayerSwitch, labelKey: string])[] = [
  ['navaids', 'layers.items.navaids'],
  ['ils', 'layers.items.ils'],
  ['airspaces', 'layers.navigation.airspaces'],
];

/** How close the map goes to a typed position: a city and its airports in view. */
const POSITION_ZOOM = 10;

/**
 * Menu items offered as actions, in this order, each run through the menu so
 * the palette and the menu can never do different things. Editing commands
 * (copy, paste) and the palette's own item are left out.
 */
const MENU_ACTIONS: readonly (readonly [id: string, icon: LucideIcon])[] = [
  ['openFlightPlan', FileUp],
  ['importSimbrief', CloudDownload],
  ['launchXPlane', Plane],
  ['previousAirport', ArrowLeft],
  ['nextAirport', ArrowRight],
  ['settings', Settings],
  ['toggleSidebar', PanelLeft],
  ['flightStripWindow', GalleryHorizontal],
  ['flightStripLock', Lock],
  ['toggleFullScreen', Maximize],
  ['zoomIn', ZoomIn],
  ['zoomOut', ZoomOut],
  ['zoomReset', RotateCcw],
  ['keyboardShortcuts', Keyboard],
  ['checkForUpdates', RefreshCw],
  ['openLogs', FolderOpen],
  ['website', Globe],
  ['discord', MessageCircle],
];

/** Results per kind when everything is searched, and when one kind is asked for. */
const LIMITS = {
  all: { airports: 6, actions: 6, settings: 8 },
  scoped: { airports: 20, actions: 30, settings: 30 },
} as const;

function flattenMenu(nodes: readonly AppMenuNode[]): AppMenuNode[] {
  return nodes.flatMap((node) => [node, ...(node.submenu ? flattenMenu(node.submenu) : [])]);
}

const actionItem = (action: PaletteAction): PaletteItem => ({
  kind: 'action',
  id: `action:${action.id}`,
  action,
});
const airportItem = (airport: Airport): PaletteItem => ({
  kind: 'airport',
  id: `airport:${airport.icao}`,
  airport,
});
const settingItem = (entry: SettingsSearchEntry): PaletteItem => ({
  kind: 'setting',
  id: `setting:${entry.title}`,
  entry,
});

/** The row's name in the list: the same thing can sit under Recent and under its own heading. */
function itemValue(item: PaletteItem, groupKey: string): string {
  return groupKey === 'recent' ? `recent:${item.id}` : item.id;
}

/** Key caps of the footer; symbols, the same in every language. */
const KEY_CAPS = { up: '↑', down: '↓', enter: '↵' } as const;

interface CommandPaletteProps {
  airports: Airport[];
}

/**
 * One search over airports, actions and settings (Cmd/Ctrl+K). Empty, it
 * lists the last picks and every action with its shortcut; a first `>`, `@`
 * or `#` narrows it to actions, airports or settings.
 */
export function CommandPalette({ airports }: CommandPaletteProps) {
  const { t } = useTranslation();
  const open = useAppStore((s) => s.showCommandPalette);
  const close = useAppStore((s) => s.closeCommandPalette);
  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && close()}>
      <DialogPanel className="border-border bg-popover fixed inset-x-0 top-[12vh] z-50 mx-auto w-[calc(100vw-3rem)] max-w-xl overflow-hidden rounded-lg border p-0">
        <DialogTitle className="sr-only">{t('commandPalette.title')}</DialogTitle>
        <DialogDescription className="sr-only">{t('commandPalette.placeholder')}</DialogDescription>
        <PaletteBody airports={airports} onClose={close} />
      </DialogPanel>
    </Dialog>
  );
}

interface PaletteBodyProps extends CommandPaletteProps {
  onClose: () => void;
}

/** Drawn only while the palette is open, so every opening starts empty. */
function PaletteBody({ airports, onClose }: PaletteBodyProps) {
  const { t, i18n } = useTranslation();
  const units = useUnits();
  const recent = useCommandPaletteStore((s) => s.recent);
  const navVisibility = useMapStore((s) => s.navVisibility);
  const hasFlightPlan = useFlightPlanStore((s) => s.fmsData !== null);
  const overlays = useMapOverlays(toggleNatTracks);
  const rangeRingsEnabled = useMapStore((s) => s.rangeRingsEnabled);
  const profileStripOpen = useMapStore((s) => s.profileStripOpen);
  const [raw, setRaw] = useState(() => useAppStore.getState().commandPaletteQuery);
  /** The row the arrow keys moved to, good for the text it was chosen under. */
  const [moved, setMoved] = useState<{ raw: string; value: string } | null>(null);
  const [menu, setMenu] = useState<AppMenuNode[]>([]);

  // Asked for on every opening: the labels follow the language.
  useEffect(() => {
    if (window.appAPI.isRemoteClient) return;
    void window.appAPI.getAppMenu().then(setMenu);
  }, []);

  const actions = useMemo<PaletteAction[]>(() => {
    const app = useAppStore.getState();
    const planner = usePlanBuilderStore.getState();
    const inApp: PaletteAction[] = [
      { id: 'planFlight', label: t('toolbar.planFlight'), icon: Route, run: planner.open },
      {
        id: 'explore',
        label: t('explore.title'),
        icon: Compass,
        run: () => planner.openExplore('routes'),
      },
      { id: 'logbook', label: t('toolbar.logbook'), icon: BookOpen, run: () => app.openLogbook() },
      {
        id: 'addons',
        label: t('toolbar.addons'),
        icon: Package,
        run: () => app.openAddonManager(),
      },
    ];
    const exploreDetail = t('explore.title');
    const logbookDetail = t('toolbar.logbook');
    const sections: PaletteAction[] = [
      // Made from the plan in the planner's SimBrief pane; the sign-in is on the PC.
      ...(window.appAPI.isRemoteClient
        ? []
        : [
            {
              id: 'simbriefNew',
              label: t('toolbar.simbriefNew'),
              icon: FilePlus2,
              detail: t('settings.tabs.simbrief'),
              run: () => {
                planner.open();
                usePlanBuilderStore.getState().setSimbriefPane(true);
              },
            },
          ]),
      ...EXPLORE_TABS.map((tab): PaletteAction => ({
        id: `explore:${tab}`,
        label: t(`explore.tabs.${tab}`),
        icon: Compass,
        detail: exploreDetail,
        run: () => planner.openExplore(tab),
      })),
      ...LOGBOOK_TABS.map((tab): PaletteAction => ({
        id: `logbook:${tab}`,
        label: t(`logbook.tabs.${tab}`),
        icon: BookOpen,
        detail: logbookDetail,
        run: () => app.openLogbook(tab),
      })),
      // The strip draws the loaded plan, so there is nothing to show without one.
      ...(hasFlightPlan
        ? [
            {
              id: 'verticalProfile',
              label: profileStripOpen ? t('profile.hide') : t('profile.show'),
              icon: Mountain,
              run: () => useMapStore.getState().setProfileStripOpen(!profileStripOpen),
            },
          ]
        : []),
    ];
    const addonDetail = t('toolbar.addons');
    const addons: PaletteAction[] = [
      {
        id: 'addon:coverage',
        label: t('addonManager.coverage.open'),
        icon: MapIcon,
        detail: addonDetail,
        // Drawn on the map, which the add-on manager covers.
        run: () => {
          app.closeAddonManager();
          useSceneryCoverageStore.getState().show(null);
        },
      },
      // Needs a plan to read the route from, like its button in the Scenery tab.
      ...(hasFlightPlan
        ? [
            {
              id: 'addon:flightScenery',
              label: t('addonManager.flightScenery.title'),
              icon: Package,
              detail: addonDetail,
              run: () => app.openAddonAction('flightScenery'),
            },
          ]
        : []),
      ...ADDON_TABS.map((tab): PaletteAction => ({
        id: `addon:tab:${tab}`,
        label: t(`addonManager.tabs.${tab}`),
        icon: Package,
        detail: addonDetail,
        run: () => app.openAddonManager(tab),
      })),
      ...ADDON_ACTIONS.map(([action, labelKey]): PaletteAction => ({
        id: `addon:${action}`,
        label: t(labelKey),
        icon: Package,
        detail: addonDetail,
        run: () => app.openAddonAction(action),
      })),
    ];
    const byId = new Map(flattenMenu(menu).map((node) => [node.id, node]));
    const fromMenu = MENU_ACTIONS.flatMap(([id, icon]): PaletteAction[] => {
      const node = byId.get(id);
      if (!node || !node.enabled) return [];
      return [
        {
          id,
          label: node.label,
          icon,
          accelerator: node.accelerator,
          run: () => void window.appAPI.clickMenuItem(id),
        },
      ];
    });
    const layers = LAYER_ACTIONS.map(([layer, labelKey]): PaletteAction => ({
      id: `layer:${layer}`,
      label: t(labelKey),
      icon: Layers,
      detail: t('commandPalette.mapLayer'),
      on: navVisibility[layer],
      run: () =>
        app.requestMapCommand({ kind: 'navLayers', layers: { [layer]: !navVisibility[layer] } }),
    }));
    const mapLayerDetail = t('commandPalette.mapLayer');
    const overlaySwitches: PaletteAction[] = [
      ...overlays.map((overlay): PaletteAction => ({
        id: `layer:${overlay.key}`,
        label: overlay.label,
        icon: overlay.icon,
        detail: mapLayerDetail,
        on: overlay.on,
        run: overlay.toggle,
      })),
      {
        id: 'layer:rangeRings',
        label: t('toolbar.rangeRings'),
        icon: CircleDot,
        detail: mapLayerDetail,
        on: rangeRingsEnabled,
        run: () => useMapStore.getState().setRangeRingsEnabled(!rangeRingsEnabled),
      },
    ];
    return [
      ...inApp,
      ...sections,
      ...addons,
      ...fromMenu,
      ...layers,
      ...overlaySwitches,
      {
        id: 'toggleTheme',
        label: t('commandPalette.toggleTheme'),
        icon: SunMoon,
        run: () => useThemeStore.getState().toggleTheme(),
      },
    ];
  }, [menu, navVisibility, hasFlightPlan, overlays, rangeRingsEnabled, profileStripOpen, t]);

  const actionDocuments = useMemo(
    () =>
      prepareDocuments(
        actions.map((action) => ({
          item: action,
          fields: [
            { text: action.label, weight: 1 },
            { text: action.detail ?? '', weight: 0.4 },
          ],
        }))
      ),
    [actions]
  );
  const settingDocuments = useMemo(
    () =>
      prepareSettingsSearch(t, i18n.language.startsWith('en') ? undefined : i18n.getFixedT('en')),
    [t, i18n]
  );
  // Built on opening: tens of thousands of airports, and most sessions never open this.
  const airportIndex = useMemo(() => buildAirportSearchIndex(airports), [airports]);
  const airportByCode = useMemo(
    () => new Map(airports.map((airport) => [airport.icao.toUpperCase(), airport])),
    [airports]
  );

  const { scope, text } = parsePaletteQuery(raw);

  const groups = useMemo(() => {
    const wants = (kind: Exclude<PaletteScope, 'all'>) => scope === 'all' || scope === kind;
    const limits = scope === 'all' ? LIMITS.all : LIMITS.scoped;

    if (!text) {
      const known = new Map<string, PaletteItem>(
        actions.map((action) => [`action:${action.id}`, actionItem(action)])
      );
      const resolve = (id: string): PaletteItem | undefined => {
        if (id.startsWith('airport:')) {
          const airport = airportByCode.get(id.slice('airport:'.length).toUpperCase());
          return airport && airportItem(airport);
        }
        if (id.startsWith('setting:')) {
          const found = settingDocuments.find((d) => `setting:${d.item.title}` === id);
          return found && settingItem(found.item);
        }
        return known.get(id);
      };
      return [
        {
          key: 'recent',
          heading: t('commandPalette.recent'),
          items: scope === 'all' ? recent.flatMap((id) => resolve(id) ?? []) : [],
        },
        {
          key: 'actions',
          heading: t('commandPalette.actions'),
          items: wants('actions') ? actions.map(actionItem) : [],
        },
      ];
    }

    // What was typed can be a whole request, not a word to look up.
    const smart: PaletteItem[] = [];
    if (scope === 'all') {
      const route = routeFromText(text, (icao) => airportByCode.has(icao));
      const from = route && airportByCode.get(route.from);
      const to = route && airportByCode.get(route.to);
      if (from && to) smart.push({ kind: 'route', id: `route:${from.icao}:${to.icao}`, from, to });
      const position = positionFromText(text);
      if (position) smart.push({ kind: 'position', id: 'position', ...position });
    }

    const found = {
      airports: wants('airports')
        ? searchAirports(airportIndex, text, limits.airports).map(airportItem)
        : [],
      actions: wants('actions')
        ? searchDocuments(actionDocuments, text, limits.actions).map(actionItem)
        : [],
      settings: wants('settings')
        ? searchDocuments(settingDocuments, text, limits.settings).map(settingItem)
        : [],
    };
    const airportGroup = {
      key: 'airports',
      heading: t('settings.tabs.airports'),
      items: found.airports,
    };
    const rest = [
      { key: 'actions', heading: t('commandPalette.actions'), items: found.actions },
      { key: 'settings', heading: t('settings.title'), items: found.settings },
    ];
    // A typed airport code means that airport; anything else is more often a thing to do.
    const best = found.airports[0];
    const exactCode =
      best?.kind === 'airport' && best.airport.icao.toUpperCase() === text.toUpperCase();
    return [
      { key: 'smart', heading: undefined, items: smart },
      ...(exactCode ? [airportGroup, ...rest] : [...rest, airportGroup]),
    ];
  }, [
    scope,
    text,
    actions,
    airportByCode,
    recent,
    settingDocuments,
    actionDocuments,
    airportIndex,
    t,
  ]);

  const shown = groups.filter((group) => group.items.length > 0);
  const firstId = shown[0]?.items[0] ? itemValue(shown[0].items[0], shown[0].key) : '';

  // Each keystroke starts again from the best result.
  const selected = moved?.raw === raw ? moved.value : firstId;

  // The airport search is reported once: an airport was picked, or the palette was left
  // with nothing picked (found: false = a search that failed).
  const searchRef = useRef({ reported: false, searched: false, found: false });
  useEffect(() => {
    searchRef.current.searched =
      scope !== 'actions' && scope !== 'settings' && text.length >= AIRPORT_SEARCH_MIN_LENGTH;
    searchRef.current.found = groups.some(
      (group) => group.key === 'airports' && group.items.length > 0
    );
  });
  useEffect(() => {
    const search = searchRef.current;
    return () => {
      if (search.reported || !search.searched) return;
      trackEvent('search_used', { found: search.found, picked: false });
    };
  }, []);

  const pick = (item: PaletteItem) => {
    searchRef.current.reported = true;
    if (item.kind === 'airport') trackEvent('search_used', { found: true, picked: true });
    onClose();
    const app = useAppStore.getState();
    if (item.kind === 'route') {
      const planner = usePlanBuilderStore.getState();
      const endpoint = ({ icao, name, lat, lon }: Airport) => ({
        icao,
        name,
        latitude: lat,
        longitude: lon,
      });
      planner.open();
      planner.setDeparture(endpoint(item.from));
      planner.setArrival(endpoint(item.to));
      return;
    }
    if (item.kind === 'position') {
      app.requestMapCommand({
        kind: 'viewPosition',
        latitude: item.latitude,
        longitude: item.longitude,
        zoom: POSITION_ZOOM,
      });
      return;
    }
    // A typed route or place is not something to offer again; the rest is.
    useCommandPaletteStore.getState().noteUsed(item.id);
    if (item.kind === 'action') item.action.run();
    else if (item.kind === 'airport') app.requestSelectAirport(item.airport.icao);
    else app.openSettings(item.entry.tab, isPageEntry(item.entry) ? null : item.entry.title);
  };

  const row = (item: PaletteItem, groupKey: string) => {
    const value = itemValue(item, groupKey);
    if (item.kind === 'airport') {
      return (
        <CommandItem
          key={value}
          value={value}
          data-testid="search-result"
          onSelect={() => pick(item)}
        >
          <span className="text-primary w-14 shrink-0 font-mono font-semibold">
            {item.airport.icao}
          </span>
          <HighlightedText text={item.airport.name} query={text} className="min-w-0 truncate" />
        </CommandItem>
      );
    }
    if (item.kind === 'route') {
      return (
        <CommandItem key={value} value={value} onSelect={() => pick(item)}>
          <Route className="text-muted-foreground" />
          <span className="min-w-0 truncate">
            {t('commandPalette.planRoute', { from: item.from.icao, to: item.to.icao })}
          </span>
        </CommandItem>
      );
    }
    if (item.kind === 'position') {
      return (
        <CommandItem key={value} value={value} onSelect={() => pick(item)}>
          <MapPin className="text-muted-foreground" />
          <span className="min-w-0 truncate">
            {t('commandPalette.showPosition', {
              position: units.coordinates(item.latitude, item.longitude),
            })}
          </span>
        </CommandItem>
      );
    }
    if (item.kind === 'action') {
      const Icon = item.action.icon;
      return (
        <CommandItem key={value} value={value} onSelect={() => pick(item)}>
          <Icon className="text-muted-foreground" />
          <HighlightedText text={item.action.label} query={text} className="min-w-0 truncate" />
          {item.action.accelerator ? (
            <span className="ml-auto shrink-0 pl-2">
              <AcceleratorKeys accelerator={item.action.accelerator} />
            </span>
          ) : null}
          {item.action.detail ? (
            <span className="text-muted-foreground ml-auto flex shrink-0 items-center gap-2 pl-2 text-xs">
              {item.action.on ? <Check className="text-primary" /> : null}
              {item.action.detail}
            </span>
          ) : null}
        </CommandItem>
      );
    }
    const { icon: Icon, labelKey } = settingsTab(item.entry.tab);
    return (
      <CommandItem key={value} value={value} onSelect={() => pick(item)}>
        <Icon className="text-muted-foreground" />
        <HighlightedText text={t(item.entry.title)} query={text} className="min-w-0 truncate" />
        {isPageEntry(item.entry) ? null : (
          <span className="text-muted-foreground ml-auto max-w-[40%] shrink-0 truncate pl-2 text-xs">
            {t(labelKey)}
          </span>
        )}
      </CommandItem>
    );
  };

  const prefixes: readonly (readonly [prefix: string, label: string])[] = [
    [PALETTE_PREFIXES.actions, t('commandPalette.actions')],
    [PALETTE_PREFIXES.airports, t('settings.tabs.airports')],
    [PALETTE_PREFIXES.settings, t('settings.title')],
  ];

  return (
    <Command
      shouldFilter={false}
      loop
      value={selected}
      onValueChange={(value) => setMoved({ raw, value })}
    >
      <CommandInput
        value={raw}
        onValueChange={setRaw}
        placeholder={t('commandPalette.placeholder')}
        data-testid="search-input"
      />
      <CommandList className="max-h-[min(24rem,55vh)]">
        <CommandEmpty className="text-muted-foreground py-6 text-center text-sm">
          {t('common.noResults')}
        </CommandEmpty>
        {shown.map((group) => (
          <CommandGroup key={group.key} heading={group.heading}>
            {group.items.map((item) => row(item, group.key))}
          </CommandGroup>
        ))}
      </CommandList>
      <div className="text-muted-foreground flex items-center gap-3 border-t px-3 py-2 text-xs">
        <span className="flex items-center gap-1">
          <Kbd>{KEY_CAPS.up}</Kbd>
          <Kbd>{KEY_CAPS.down}</Kbd>
          <span className="truncate">{t('commandPalette.navigate')}</span>
        </span>
        <span className="flex items-center gap-1">
          <Kbd>{KEY_CAPS.enter}</Kbd>
          <span className="truncate">{t('commandPalette.open')}</span>
        </span>
        <span className="ml-auto flex min-w-0 items-center">
          {prefixes.map(([prefix, label]) => (
            <Button
              key={prefix}
              variant="ghost"
              size="xs"
              className="text-muted-foreground min-w-0 gap-1 px-1.5"
              // The field keeps the focus, so typing goes on after the click.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setRaw(prefix)}
            >
              <Kbd>{prefix}</Kbd>
              <span className="truncate">{label}</span>
            </Button>
          ))}
        </span>
      </div>
    </Command>
  );
}
