import type { TFunction } from 'i18next';
import { type PreparedDocument, prepareDocuments } from '@/lib/search/textSearch';
import { SETTINGS_TABS, type TabId, settingsTab } from './tabs';

/**
 * One thing a pilot can look for in Settings: a page, a block heading or a
 * row. `title` and `description` are translation keys, so the search runs in
 * the language on screen.
 */
export interface SettingsSearchEntry {
  tab: TabId;
  title: string;
  description?: string;
}

/** Each page, found by its sidebar label and its header line. */
const PAGE_DESCRIPTIONS: Record<TabId, string> = {
  xplane: 'settings.xplane.description',
  launcher: 'settings.launcher.description',
  data: 'settings.navigation.dataDescription',
  appearance: 'settings.appearance.description',
  'flight-strip': 'settings.flightStrip.description',
  units: 'settings.units.description',
  graphics: 'settings.graphics.description',
  flights: 'settings.flights.description',
  planner: 'settings.planner.description',
  airports: 'settings.airports.description',
  simbrief: 'settings.simbrief.description',
  'companion-apps': 'settings.companionApps.description',
  tablet: 'settings.tablet.description',
  assistant: 'settings.assistant.description',
  logs: 'settings.logs.description',
  support: 'settings.support.description',
  about: 'settings.about.description',
};

const entry = (tab: TabId, title: string, description?: string): SettingsSearchEntry =>
  description ? { tab, title, description } : { tab, title };

/** A row whose keys follow the `<name>` / `<name>Desc` pair. */
const desc = (tab: TabId, title: string) => entry(tab, title, `${title}Desc`);
/** A row whose keys follow the `<name>` / `<name>Description` pair. */
const description = (tab: TabId, title: string) => entry(tab, title, `${title}Description`);

/**
 * Titles drawn with a settings primitive that are a state, not something to
 * look for. `searchIndex.test.ts` requires every other title to be listed.
 */
export const SEARCH_EXCLUDED_TITLES: readonly string[] = ['settings.simbrief.account.signedOut'];

/**
 * Every block and row of every page, in the order of the sidebar and of each
 * page. A new row in a section needs a line here; the test fails without it.
 */
const ROW_ENTRIES: readonly SettingsSearchEntry[] = [
  entry('xplane', 'settings.xplane.installations'),

  entry('launcher', 'settings.launcher.connection'),
  desc('launcher', 'settings.launcher.webApiPort'),
  entry('launcher', 'settings.launcher.behavior'),
  description('launcher', 'settings.xplane.closeOnLaunch'),
  description('launcher', 'settings.launcher.env'),
  description('launcher', 'settings.xplane.launchArgs'),

  entry(
    'data',
    'settings.navigation.airportLayoutData',
    'settings.navigation.airportLayoutDescription'
  ),
  description('data', 'settings.navigation.navDataSource'),
  entry('data', 'settings.xplane.dataLoaded'),
  entry('data', 'settings.navigation.cacheManagement', 'settings.navigation.cacheDescription'),
  entry('data', 'settings.navigation.faaCharts.title', 'settings.navigation.faaCharts.description'),
  description('data', 'settings.navigation.faaCharts.toggle'),

  entry('appearance', 'settings.appearance.interface'),
  entry('appearance', 'settings.appearance.language'),
  description('appearance', 'settings.appearance.fontSize'),
  description('appearance', 'settings.appearance.zoomLevel'),
  desc('appearance', 'settings.appearance.ownship'),
  desc('appearance', 'settings.appearance.ownshipSize'),
  desc('appearance', 'settings.appearance.ownshipColor'),
  desc('appearance', 'settings.appearance.ownshipAltitudeCues'),
  entry('appearance', 'settings.appearance.networkTraffic'),
  desc('appearance', 'settings.appearance.networkTrafficColor'),
  description('appearance', 'settings.appearance.desktop'),
  description('appearance', 'settings.appearance.keepRunningOnClose'),
  description('appearance', 'settings.appearance.closeToTray'),
  description('appearance', 'settings.appearance.attention'),
  entry('appearance', 'settings.appearance.recentAirportsMenu'),
  entry('appearance', 'settings.about.tools'),
  description('appearance', 'settings.about.debugOverlay'),

  description('flight-strip', 'settings.flightStrip.window'),
  description('flight-strip', 'settings.flightStrip.lock'),
  description('flight-strip', 'settings.flightStrip.alwaysOnTop'),
  description('flight-strip', 'settings.flightStrip.flightMap'),
  description('flight-strip', 'settings.flightStrip.autoOpen'),
  entry('flight-strip', 'settings.flightStrip.look'),
  description('flight-strip', 'settings.flightStrip.scale'),
  description('flight-strip', 'settings.flightStrip.readouts'),
  description('flight-strip', 'settings.flightStrip.fieldAttitude'),
  description('flight-strip', 'settings.flightStrip.fieldSpeed'),
  description('flight-strip', 'settings.flightStrip.fieldAltitude'),
  description('flight-strip', 'settings.flightStrip.fieldVerticalSpeed'),
  description('flight-strip', 'settings.flightStrip.fieldHeading'),
  description('flight-strip', 'settings.flightStrip.fieldWind'),
  description('flight-strip', 'settings.flightStrip.fieldCom1'),
  description('flight-strip', 'settings.flightStrip.fieldQnh'),
  description('flight-strip', 'settings.flightStrip.wheelAdjust'),
  description('flight-strip', 'settings.flightStrip.extras'),
  description('flight-strip', 'settings.flightStrip.fieldAircraft'),
  description('flight-strip', 'settings.flightStrip.fieldTargets'),
  description('flight-strip', 'settings.flightStrip.fieldDetails'),

  entry('units', 'settings.units.measurements'),
  entry('units', 'settings.units.distance'),
  entry('units', 'settings.units.altitude'),
  entry('units', 'settings.units.length'),
  entry('units', 'settings.units.speed'),
  entry('units', 'settings.units.verticalSpeed'),
  entry('units', 'settings.units.weight'),
  entry('units', 'settings.units.navigation'),
  entry('units', 'settings.units.coordinates'),
  entry('units', 'settings.units.course'),

  description('graphics', 'settings.graphics.mapStyle'),
  desc('graphics', 'settings.graphics.mapLabels'),
  entry('graphics', 'settings.graphics.labelBrightness'),
  entry('graphics', 'settings.graphics.labelSize'),
  entry('graphics', 'settings.graphics.terrain'),
  desc('graphics', 'settings.graphics.terrain3d'),
  desc('graphics', 'settings.graphics.saveGpuWhileFlying'),
  desc('graphics', 'settings.graphics.mapTilt'),
  desc('graphics', 'settings.graphics.terrainShading'),
  desc('graphics', 'settings.graphics.skyAndNight'),
  desc('graphics', 'settings.graphics.dynamicSky'),
  desc('graphics', 'settings.graphics.cityLights'),
  desc('graphics', 'settings.graphics.followSimTime'),
  desc('graphics', 'settings.graphics.airportEffects'),
  desc('graphics', 'settings.graphics.approachLights'),
  desc('graphics', 'settings.graphics.groundWeather'),
  desc('graphics', 'settings.graphics.airfieldLights'),

  entry('flights', 'settings.flights.recordingSection'),
  desc('flights', 'settings.flights.recording'),
  desc('flights', 'settings.flights.trail'),
  entry('flights', 'settings.flights.landingSection'),
  desc('flights', 'settings.flights.landingReport'),
  desc('flights', 'settings.flights.landingFlyTo'),
  desc('flights', 'settings.flights.landingNotification'),
  desc('flights', 'settings.flights.storage'),

  entry('planner', 'settings.planner.routing'),
  desc('planner', 'settings.planner.autoRouteNewPlan'),
  desc('planner', 'settings.planner.airways'),
  desc('planner', 'settings.planner.directLegs'),
  desc('planner', 'settings.planner.restricted'),
  desc('planner', 'settings.planner.maxCruise'),
  entry('planner', 'settings.planner.procedures'),
  desc('planner', 'settings.planner.suggestProcedures'),
  desc('planner', 'settings.planner.approach'),
  desc('planner', 'settings.planner.windRunwayHint'),
  entry('planner', 'settings.planner.alternate'),
  desc('planner', 'settings.planner.suggestAlternate'),
  desc('planner', 'settings.planner.alternateRange'),
  entry('planner', 'settings.planner.fuel'),
  desc('planner', 'settings.planner.reserve'),
  desc('planner', 'settings.planner.contingency'),
  desc('planner', 'settings.planner.taxi'),
  desc('planner', 'settings.planner.windsAloft'),
  entry('planner', 'settings.planner.saving'),
  desc('planner', 'settings.planner.format'),
  desc('planner', 'settings.planner.askFileName'),
  entry('planner', 'settings.planner.profiles.heading', 'settings.planner.profiles.description'),

  entry('airports', 'settings.airports.startup'),
  entry('airports', 'settings.airports.autoNav.label', 'settings.airports.autoNav.description'),
  entry('airports', 'settings.airports.favorites.title', 'settings.airports.favorites.description'),

  entry('simbrief', 'settings.simbrief.account.heading', 'settings.simbrief.account.description'),
  entry('simbrief', 'settings.simbrief.pilotId', 'settings.simbrief.pilotIdWithoutSignIn'),
  entry('simbrief', 'settings.simbrief.needAccount', 'settings.simbrief.freeService'),
  entry(
    'simbrief',
    'settings.simbrief.fmsExportTargets.heading',
    'settings.simbrief.fmsExportTargets.description'
  ),

  entry('companion-apps', 'settings.companionApps.yours'),
  entry('companion-apps', 'settings.companionApps.suggested'),

  entry('tablet', 'settings.tablet.accessSection'),
  desc('tablet', 'settings.tablet.enable'),
  desc('tablet', 'settings.tablet.port'),
  entry('tablet', 'settings.tablet.pairSection', 'settings.tablet.pairDesc'),
  entry('tablet', 'settings.tablet.devicesSection'),

  entry('assistant', 'settings.assistant.accessSection'),
  desc('assistant', 'settings.assistant.enable'),
  entry('assistant', 'settings.assistant.connectSection', 'settings.assistant.connectDesc'),
  entry('assistant', 'settings.assistant.key'),
  entry('assistant', 'settings.assistant.connectedSection'),
  entry('assistant', 'settings.assistant.canSection'),

  entry('logs', 'settings.logs.session.title'),

  entry('support', 'settings.support.reportProblem', 'settings.support.reportDescription'),
  entry('support', 'settings.support.community'),
  entry('support', 'settings.support.discordStatus'),
  description('support', 'settings.support.discordPresence'),
  description('support', 'settings.support.discordFlightDetails'),
  entry('support', 'settings.support.privacy'),
  description('support', 'settings.about.crashReports'),
  description('support', 'settings.support.usageData'),
  entry('support', 'settings.support.crashReportId'),

  entry('about', 'settings.about.updates'),
  entry('about', 'settings.about.betaUpdates'),
  entry('about', 'settings.about.credits'),
  entry('about', 'settings.about.links'),
  description('about', 'settings.about.dataStorage'),
];

/**
 * Other words a pilot may type for a setting, by its title key: the same
 * thing under another name ("font" for Text size). English only, as these are
 * the words of forum posts and other programs; they count less than any
 * word on screen. `searchIndex.test.ts` checks every key is a listed title.
 */
export const SETTINGS_SEARCH_KEYWORDS: Readonly<Record<string, string>> = {
  'settings.xplane.installations': 'folder path location install directory steam',
  'settings.launcher.webApiPort': '8086 rest websocket connect',
  'settings.xplane.closeOnLaunch': 'quit exit',
  'settings.xplane.launchArgs': 'command line flags options parameters',
  'settings.navigation.navDataSource': 'airac cycle navigraph',
  'settings.navigation.cacheManagement': 'rescan reload rebuild clear reset',
  'settings.appearance.language': 'locale translation',
  'settings.appearance.fontSize': 'font letters bigger smaller',
  'settings.appearance.zoomLevel': 'scale dpi bigger smaller magnify',
  'settings.appearance.ownship': 'plane icon marker',
  'settings.appearance.networkTraffic': 'vatsim ivao',
  'settings.appearance.keepRunningOnClose': 'tray background minimize quit',
  'settings.appearance.closeToTray': 'background minimize quit taskbar clock',
  'settings.appearance.attention': 'notification taskbar dock flash bounce',
  'settings.flightStrip.alwaysOnTop': 'overlay pin float',
  'settings.flightStrip.scale': 'bigger smaller zoom',
  'settings.flightStrip.fieldQnh': 'altimeter pressure baro',
  'settings.flightStrip.fieldCom1': 'frequency',
  'settings.units.measurements': 'metric imperial',
  'settings.units.distance': 'nm km miles kilometres kilometers',
  'settings.units.altitude': 'feet metres meters',
  'settings.units.length': 'feet metres meters',
  'settings.units.speed': 'knots kts kmh mph',
  'settings.units.verticalSpeed': 'fpm climb descent',
  'settings.units.weight': 'kg lbs pounds kilograms fuel',
  'settings.units.coordinates': 'latitude longitude lat lon dms decimal',
  'settings.units.course': 'magnetic true heading bearing',
  'settings.graphics.mapStyle': 'basemap satellite dark light theme',
  'settings.graphics.labelSize': 'text names',
  'settings.graphics.terrain3d': 'elevation mountains relief',
  'settings.graphics.saveGpuWhileFlying': 'vram performance fps gpu',
  'settings.graphics.mapTilt': 'pitch 3d perspective',
  'settings.graphics.terrainShading': 'hillshade relief',
  'settings.graphics.dynamicSky': 'day night sun atmosphere',
  'settings.graphics.groundWeather': 'rain snow wet',
  'settings.flights.recording': 'logbook track history',
  'settings.flights.trail': 'track path line',
  'settings.flights.landingReport': 'touchdown rate score',
  'settings.planner.reserve': 'fuel holding',
  'settings.planner.contingency': 'fuel extra',
  'settings.planner.format': 'fms export file',
  'settings.planner.profiles.heading': 'lnmperf profile climb cruise descent',
  'settings.airports.autoNav.label': 'base start launch',
  'settings.airports.favorites.title': 'starred bookmarks saved',
  'settings.simbrief.pilotId': 'user id login',
  'settings.tablet.enable': 'ipad phone browser remote second screen',
  'settings.tablet.pairSection': 'qr code ipad phone',
  'settings.assistant.enable': 'mcp claude chatgpt llm',
  'settings.assistant.connectSection': 'claude cursor vscode lm studio install mcp',
  'settings.assistant.key': 'token password secret',
  'settings.logs.session.title': 'log.txt errors crash',
  'settings.support.reportProblem': 'bug issue feedback help',
  'settings.support.discordPresence': 'rich presence status playing',
  'settings.support.usageData': 'analytics telemetry tracking',
  'settings.about.crashReports': 'telemetry errors',
  'settings.about.updates': 'version upgrade new release',
  'settings.about.betaUpdates': 'preview release candidate rc early',
  'settings.about.dataStorage': 'reset folder config backup',
};

/** Pages first, so a page's own name finds the page before any of its rows. */
export const SETTINGS_SEARCH_ENTRIES: readonly SettingsSearchEntry[] = [
  ...SETTINGS_TABS.map((tab) => entry(tab.id, tab.labelKey, PAGE_DESCRIPTIONS[tab.id])),
  ...ROW_ENTRIES,
];

/** True for the entry that stands for a whole page. */
export function isPageEntry(item: SettingsSearchEntry): boolean {
  return item.title === settingsTab(item.tab).labelKey;
}

/**
 * The entries in the language of `t`, ready for `searchDocuments`. The title
 * counts most, then the page's name ("units altitude"), then the description,
 * then the other words for it.
 * With `english`, the English title is searched too, so a pilot who knows the
 * setting by its English name finds it in any language.
 */
export function prepareSettingsSearch(
  t: TFunction,
  english?: TFunction
): PreparedDocument<SettingsSearchEntry>[] {
  return prepareDocuments(
    SETTINGS_SEARCH_ENTRIES.map((item) => ({
      item,
      fields: [
        { text: t(item.title), weight: 1 },
        { text: t(settingsTab(item.tab).labelKey), weight: 0.4 },
        { text: english ? english(item.title) : '', weight: 0.3 },
        { text: item.description ? t(item.description) : '', weight: 0.2 },
        { text: SETTINGS_SEARCH_KEYWORDS[item.title] ?? '', weight: 0.15 },
      ],
    }))
  );
}
