import type { MenuItemConstructorOptions } from 'electron';
import { DISCORD_INVITE, PROJECT_WEBSITE } from '@/config/links';
import type { NativeLabels } from './labels';

/**
 * Menu items the renderer carries out. Main forwards the id to the focused
 * desktop window; the renderer maps it onto its stores.
 */
export const MENU_COMMANDS = [
  'openFlightPlan',
  'importSimbrief',
  'launchXPlane',
  'focusSearch',
  'commandPalette',
  'zoomIn',
  'zoomOut',
  'zoomReset',
  'toggleSidebar',
  'flightStripWindow',
  'flightStripLock',
  'keyboardShortcuts',
  'closeWindow',
  'openLogs',
  'planFlight',
  'explore',
  'logbook',
  'addons',
  'layerNavaids',
  'layerIls',
  'layerAirspaces',
  'layerNatTracks',
  'previousAirport',
  'nextAirport',
] as const;
export type MenuCommand = (typeof MENU_COMMANDS)[number];

/** The quick search's key, also drawn on the toolbar's search box. */
export const COMMAND_PALETTE_ACCELERATOR = 'CmdOrCtrl+K';

/** The Map menu's switches; each shows a tick while its layer is on. */
export const MENU_LAYER_COMMANDS = [
  'layerNavaids',
  'layerIls',
  'layerAirspaces',
  'layerNatTracks',
] as const satisfies readonly MenuCommand[];
export type MenuLayerCommand = (typeof MENU_LAYER_COMMANDS)[number];
export type MenuChecks = Partial<Record<MenuLayerCommand, boolean>>;

/** IPC input is untrusted: keep the known switches that carry a boolean. */
export function parseMenuChecks(input: unknown): MenuChecks {
  const source =
    typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const out: MenuChecks = {};
  for (const id of MENU_LAYER_COMMANDS) {
    const value = source[id];
    if (typeof value === 'boolean') out[id] = value;
  }
  return out;
}

export interface AppMenuActions {
  openSettings: () => void;
  checkForUpdates: () => void;
  openExternal: (url: string) => void;
  toggleDevTools: () => void;
  command: (command: MenuCommand) => void;
}

interface AppMenuOptions {
  platform: NodeJS.Platform;
  isPackaged: boolean;
  appName: string;
  labels: NativeLabels['menu'];
  actions: AppMenuActions;
  /** Which Map menu switches are on; none until the window says. */
  checks?: MenuChecks;
  /** One item per recent airport, most recent first; the menu is left out when empty. */
  recentAirports?: MenuItemConstructorOptions[];
}

/**
 * The native menu. macOS shows it in the menu bar; Windows and Linux hide it
 * behind the title bar's menu button but keep every accelerator. Page zoom
 * drives the Interface Zoom setting rather than the web page zoom.
 */
export function buildAppMenuTemplate({
  platform,
  isPackaged,
  appName,
  labels,
  actions,
  checks = {},
  recentAirports = [],
}: AppMenuOptions): MenuItemConstructorOptions[] {
  const isMac = platform === 'darwin';
  const settings: MenuItemConstructorOptions = {
    id: 'settings',
    label: labels.settings,
    accelerator: 'CmdOrCtrl+,',
    click: () => actions.openSettings(),
  };
  const command = (
    id: MenuCommand,
    label: string,
    accelerator?: string
  ): MenuItemConstructorOptions => ({
    id,
    label,
    ...(accelerator ? { accelerator } : {}),
    click: () => actions.command(id),
  });

  const layer = (id: MenuLayerCommand, label: string): MenuItemConstructorOptions => ({
    id,
    label,
    type: 'checkbox',
    checked: checks[id] ?? false,
    click: () => actions.command(id),
  });

  const template: MenuItemConstructorOptions[] = [];

  if (isMac) {
    template.push({
      id: 'app',
      label: appName,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        settings,
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
  }

  template.push({
    id: 'file',
    label: labels.file,
    submenu: [
      command('openFlightPlan', labels.openFlightPlan, 'CmdOrCtrl+O'),
      // macOS keeps the system's recent documents list; Windows has the jump list.
      ...(isMac
        ? [
            {
              role: 'recentDocuments' as const,
              submenu: [{ role: 'clearRecentDocuments' as const }],
            },
          ]
        : []),
      command('importSimbrief', labels.importSimbrief, 'CmdOrCtrl+Shift+I'),
      { type: 'separator' },
      command('launchXPlane', labels.launchXPlane, 'CmdOrCtrl+L'),
      // Settings and Quit live in the app menu on macOS; File is their home elsewhere.
      ...(isMac ? [] : [{ type: 'separator' } as const, settings, { role: 'quit' } as const]),
    ],
  });

  template.push({
    id: 'edit',
    label: labels.edit,
    submenu: [
      // Electron names its roles in English only, so each carries its translated label.
      { role: 'undo', label: labels.undo },
      { role: 'redo', label: labels.redo },
      { type: 'separator' },
      { role: 'cut', label: labels.cut },
      { role: 'copy', label: labels.copy },
      { role: 'paste', label: labels.paste },
      ...(isMac ? [{ role: 'pasteAndMatchStyle' } as const] : []),
      { role: 'delete' },
      { role: 'selectAll', label: labels.selectAll },
      { type: 'separator' },
      command('focusSearch', labels.findAirport, 'CmdOrCtrl+F'),
      command('commandPalette', labels.commandPalette, COMMAND_PALETTE_ACCELERATOR),
      // The key other editors use for the same thing; hidden, so the menu lists it once.
      {
        id: 'commandPaletteAlt',
        label: labels.commandPalette,
        accelerator: 'CmdOrCtrl+Shift+P',
        visible: false,
        acceleratorWorksWhenHidden: true,
        click: () => actions.command('commandPalette'),
      },
    ],
  });

  template.push({
    id: 'view',
    label: labels.view,
    submenu: [
      command('zoomIn', labels.zoomIn, 'CmdOrCtrl+='),
      command('zoomOut', labels.zoomOut, 'CmdOrCtrl+-'),
      command('zoomReset', labels.zoomReset, 'CmdOrCtrl+0'),
      { type: 'separator' },
      command('toggleSidebar', labels.toggleSidebar, 'CmdOrCtrl+B'),
      command('flightStripWindow', labels.flightStripWindow, 'CmdOrCtrl+Shift+S'),
      command('flightStripLock', labels.flightStripLock, 'CmdOrCtrl+Shift+K'),
      { type: 'separator' },
      {
        id: 'toggleFullScreen',
        role: 'togglefullscreen',
        label: labels.toggleFullScreen,
        // macOS has its own Ctrl+Cmd+F; F11 is the convention elsewhere.
        ...(isMac ? {} : { accelerator: 'F11' }),
      },
    ],
  });

  template.push({
    id: 'flight',
    label: labels.flight,
    submenu: [
      command('planFlight', labels.planFlight, 'CmdOrCtrl+1'),
      command('explore', labels.explore, 'CmdOrCtrl+2'),
      { type: 'separator' },
      command('logbook', labels.logbook, 'CmdOrCtrl+3'),
      command('addons', labels.addons, 'CmdOrCtrl+4'),
      { type: 'separator' },
      // The keys a browser goes back and forward with on each system.
      command('previousAirport', labels.previousAirport, isMac ? 'Cmd+[' : 'Alt+Left'),
      command('nextAirport', labels.nextAirport, isMac ? 'Cmd+]' : 'Alt+Right'),
      ...(recentAirports.length > 0
        ? [
            { type: 'separator' } as const,
            { id: 'recentAirports', label: labels.recentAirports, submenu: recentAirports },
          ]
        : []),
    ],
  });

  template.push({
    id: 'map',
    label: labels.map,
    submenu: [
      layer('layerNavaids', labels.layerNavaids),
      layer('layerIls', labels.layerIls),
      layer('layerAirspaces', labels.layerAirspaces),
      layer('layerNatTracks', labels.layerNatTracks),
    ],
  });

  template.push({
    id: 'window',
    label: labels.window,
    // The role keeps the macOS list of open windows; the items are explicit because the
    // default submenu leaves Close (Cmd+W) to a File menu on macOS, and elsewhere binds
    // Ctrl+W to closing the only window, which quits the app.
    role: 'windowMenu',
    submenu: isMac
      ? [
          { role: 'minimize' },
          { role: 'zoom' },
          { type: 'separator' },
          // Closes the frontmost dialog first, then hides the window.
          command('closeWindow', labels.close, 'CmdOrCtrl+W'),
          { type: 'separator' },
          { role: 'front' },
        ]
      : [{ role: 'minimize' }, command('closeWindow', labels.close, 'CmdOrCtrl+W')],
  });

  if (!isPackaged) {
    template.push({
      id: 'developer',
      label: 'Developer',
      submenu: [
        // F12 and Ctrl+Shift+I are caught in before-input-event; an accelerator here would toggle twice.
        { label: 'Toggle DevTools', click: () => actions.toggleDevTools() },
        { role: 'reload' },
        { role: 'forceReload' },
      ],
    });
  }

  template.push({
    id: 'help',
    label: labels.help,
    role: 'help',
    submenu: [
      command('keyboardShortcuts', labels.keyboardShortcuts, 'CmdOrCtrl+/'),
      { type: 'separator' },
      { id: 'website', label: labels.website, click: () => actions.openExternal(PROJECT_WEBSITE) },
      { id: 'discord', label: labels.discord, click: () => actions.openExternal(DISCORD_INVITE) },
      { type: 'separator' },
      command('openLogs', labels.openLogs),
      {
        id: 'checkForUpdates',
        label: labels.checkForUpdates,
        click: () => actions.checkForUpdates(),
      },
    ],
  });

  return assignMenuIds(template);
}

/**
 * Every item gets a stable id (the in-window menu on Windows and Linux clicks
 * items by id). Explicit ids win; the rest are derived from the path.
 */
export function assignMenuIds(
  items: MenuItemConstructorOptions[],
  prefix = ''
): MenuItemConstructorOptions[] {
  return items.map((item, index) => {
    const id = item.id ?? `${prefix}${item.role ?? item.type ?? 'item'}-${index}`;
    const submenu = Array.isArray(item.submenu)
      ? assignMenuIds(item.submenu, `${id}.`)
      : item.submenu;
    return { ...item, id, ...(submenu !== undefined ? { submenu } : {}) };
  });
}
