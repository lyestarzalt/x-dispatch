/**
 * What a plugin is for, so a long plugin list can be read by function. Only plugins whose
 * folder name is well known are filed; every other one is `other`, never a guess.
 */
export type PluginFunction =
  | 'scripting'
  | 'developer'
  | 'online'
  | 'traffic'
  | 'atc'
  | 'weather'
  | 'camera'
  | 'ground'
  | 'sceneryAnimation'
  | 'hardware'
  | 'cockpit'
  | 'connection'
  | 'updater'
  | 'other';

/** In the order the list shows them; `other` last. */
export const PLUGIN_FUNCTIONS: PluginFunction[] = [
  'scripting',
  'online',
  'traffic',
  'atc',
  'weather',
  'camera',
  'ground',
  'sceneryAnimation',
  'cockpit',
  'hardware',
  'connection',
  'updater',
  'developer',
  'other',
];

/**
 * Matched against the folder name in lower case with everything but letters and digits
 * removed, so `DataRefTool_v2.6.1` reads `datareftoolv261` and `X-Camera` reads `xcamera`.
 */
const KNOWN: Array<[RegExp, PluginFunction]> = [
  [/^flywithlua/, 'scripting'],
  [/^xppython/, 'scripting'],
  [/^pythoninterface/, 'scripting'],
  [/^datarefeditor/, 'developer'],
  [/^datareftool/, 'developer'],
  [/^pluginadmin/, 'developer'],
  [/^xpilot/, 'online'],
  [/^xsquawkbox/, 'online'],
  [/^xswiftbus/, 'online'],
  [/^livetraffic/, 'traffic'],
  [/^worldtraffic/, 'traffic'],
  [/^trafficglobal/, 'traffic'],
  [/^xlife/, 'traffic'],
  [/^124thatc/, 'atc'],
  [/^xatcchatter/, 'atc'],
  [/^xenviro/, 'weather'],
  [/^asxp/, 'weather'],
  [/^visualxp/, 'weather'],
  [/^xcamera/, 'camera'],
  [/^headshake/, 'camera'],
  [/^xprealistic/, 'camera'],
  [/^betterpushback/, 'ground'],
  [/^fmcar/, 'ground'],
  [/^(open)?sam\d*$/, 'sceneryAnimation'],
  [/^autogate/, 'sceneryAnimation'],
  [/^livingscenerytechnology/, 'sceneryAnimation'],
  [/^groundtraffic/, 'sceneryAnimation'],
  [/^avitab/, 'cockpit'],
  [/^xchecklist/, 'cockpit'],
  [/^terrainradar/, 'cockpit'],
  [/^xsaitekproflight/, 'hardware'],
  [/^xkeypad/, 'hardware'],
  [/^xmidictrl/, 'hardware'],
  [/^xpuipc/, 'connection'],
  [/^extplane/, 'connection'],
  [/^xplaneconnect/, 'connection'],
  [/^navigraphsimlink/, 'connection'],
  [/^volanta/, 'connection'],
  [/^fseconomy/, 'connection'],
  [/^smartcopilot/, 'connection'],
  [/^sharedflight/, 'connection'],
  [/^skunkcraftsupdater/, 'updater'],
];

export function pluginFunction(folderName: string): PluginFunction {
  const name = folderName.toLowerCase().replace(/[^a-z0-9]/g, '');
  return KNOWN.find(([pattern]) => pattern.test(name))?.[1] ?? 'other';
}

/** Items in sections by function, in `PLUGIN_FUNCTIONS` order, empty sections left out. */
export function groupByFunction<T extends { folderName: string }>(
  plugins: T[]
): { fn: PluginFunction; plugins: T[] }[] {
  const sections = new Map<PluginFunction, T[]>();
  for (const plugin of plugins) {
    const fn = pluginFunction(plugin.folderName);
    sections.set(fn, [...(sections.get(fn) ?? []), plugin]);
  }
  return PLUGIN_FUNCTIONS.flatMap((fn) => {
    const list = sections.get(fn);
    return list ? [{ fn, plugins: list }] : [];
  });
}
