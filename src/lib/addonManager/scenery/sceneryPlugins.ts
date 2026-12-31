import type { PluginInfo, SceneryClassification, SceneryEntry } from '../core/types';

/**
 * Plugins that bring a scenery pack to life from a file the pack ships. A pack that has
 * the file does nothing with it unless the plugin is installed and on.
 *
 * - Living Scenery Technology (X-Codr) moves objects along routes. It reads each pack
 *   named in `scenery_packs.ini` and takes one that holds `package.lst.xml` (version 2)
 *   or `Init.lst` (the older format, which it converts) at its root.
 * - SAM and openSAM move jetways from a `sam.xml` at the pack's root.
 */
export type SceneryPluginId = 'lst' | 'sam';

export interface SceneryPlugin {
  id: SceneryPluginId;
  /** Product name, the same in every language. */
  name: string;
  /** What a scenery row has room for. */
  short: string;
  /** The plugin's folder in `Resources/plugins`, letters and digits only, lower case. */
  folder: RegExp;
  uses: (classification: SceneryClassification) => boolean;
}

export const SCENERY_PLUGINS: readonly SceneryPlugin[] = [
  {
    id: 'lst',
    name: 'Living Scenery Technology',
    short: 'LST',
    folder: /^livingscenerytechnology/,
    uses: (classification) => classification.hasLivingScenery === true,
  },
  {
    id: 'sam',
    name: 'SAM',
    short: 'SAM',
    folder: /^(open)?sam\d*$/,
    uses: (classification) => classification.hasSamXml === true,
  },
];

export function sceneryPlugin(id: SceneryPluginId): SceneryPlugin {
  return SCENERY_PLUGINS.find((plugin) => plugin.id === id)!;
}

/** True for a file at a pack's root that Living Scenery Technology loads the pack by. */
export function isLivingSceneryFile(fileName: string): boolean {
  const name = fileName.toLowerCase();
  return name === 'package.lst.xml' || name === 'init.lst';
}

/** Which of these plugins a folder in `Resources/plugins` is, if any. */
export function sceneryPluginOf(pluginFolder: string): SceneryPluginId | null {
  const name = pluginFolder.toLowerCase().replace(/[^a-z0-9]/g, '');
  return SCENERY_PLUGINS.find((plugin) => plugin.folder.test(name))?.id ?? null;
}

/** The packs one of these plugins animates, in list order. */
export function packsUsing(id: SceneryPluginId, entries: readonly SceneryEntry[]): SceneryEntry[] {
  const { uses } = sceneryPlugin(id);
  return entries.filter((entry) => uses(entry.classification));
}

/** `on` when a copy of the plugin runs, `off` when every copy is switched off. */
export type SceneryPluginState = 'on' | 'off' | 'missing';

export function sceneryPluginState(
  id: SceneryPluginId,
  plugins: readonly Pick<PluginInfo, 'folderName' | 'enabled'>[]
): SceneryPluginState {
  const copies = plugins.filter((plugin) => sceneryPluginOf(plugin.folderName) === id);
  if (copies.length === 0) return 'missing';
  return copies.some((plugin) => plugin.enabled) ? 'on' : 'off';
}
