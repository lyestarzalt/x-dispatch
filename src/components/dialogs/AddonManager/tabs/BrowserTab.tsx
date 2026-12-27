// src/components/dialogs/AddonManager/tabs/BrowserTab.tsx
// Shows installed addons - Aircraft and Plugins with tabs (Plugins first)
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Check, MoreHorizontal, Plane, Plug, RefreshCw, Search } from 'lucide-react';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { groupByFunction } from '@/lib/addonManager/browser/pluginFunctions';
import type { ScriptKind } from '@/lib/addonManager/core/types';
import { type NoteModule, noteKey } from '@/lib/addonManager/notes/note';
import { scanDiff, scanDiffLines } from '@/lib/addonManager/scanDiff';
import { quickFade } from '@/lib/motionPresets';
import { errorMessage } from '@/lib/utils/errors';
import { toastError } from '@/lib/utils/toastError';
import {
  useAddonListExport,
  useAddonNotes,
  useAircraftDelete,
  useAircraftList,
  useAircraftLock,
  useAircraftToggle,
  usePluginDelete,
  usePluginList,
  usePluginLock,
  usePluginToggle,
} from '@/queries/useAddonManager';
import { AddonNoteDialog, type NoteTarget } from '../components/AddonNoteDialog';
import { AircraftCard } from '../components/AircraftCard';
import { LiveryDialog } from '../components/LiveryDialog';
import { LiverySearchDialog } from '../components/LiverySearchDialog';
import { PluginEntry } from '../components/PluginEntry';
import { RenameDialog, type RenameTarget } from '../components/RenameDialog';
import { ScriptsDialog } from '../components/ScriptsDialog';
import { usePendingAddonAction } from '../usePendingAddonAction';

type SubTab = 'plugins' | 'aircraft';

/** What the list is narrowed to, beside the search text. */
const FILTERS = ['all', 'enabled', 'disabled', 'update', 'updater'] as const;
type Filter = (typeof FILTERS)[number];

/** The plugins that run scripts, by folder name in lower case. */
const SCRIPT_HOSTS: Partial<Record<string, ScriptKind>> = {
  flywithlua: 'lua',
  xppython3: 'python',
};

const PLUGIN_NOTES: NoteModule = 'plugins';
const AIRCRAFT_NOTES: NoteModule = 'aircraft';
const AIRCRAFT_KIND: RenameTarget['kind'] = 'aircraft';
const LUA_SCRIPTS: ScriptKind = 'lua';

function passes(
  filter: Filter,
  item: { enabled: boolean; hasUpdate: boolean; updateUrl?: string }
): boolean {
  if (filter === 'enabled') return item.enabled;
  if (filter === 'disabled') return !item.enabled;
  if (filter === 'update') return item.hasUpdate;
  if (filter === 'updater') return Boolean(item.updateUrl);
  return true;
}

export function BrowserTab() {
  const { t } = useTranslation();
  // Default to plugins tab
  const [subTab, setSubTab] = useState<SubTab>('plugins');
  const [search, setSearch] = useState('');
  const [liveryDialog, setLiveryDialog] = useState<{
    open: boolean;
    folder: string;
    name: string;
  }>({ open: false, folder: '', name: '' });
  const [scriptsKind, setScriptsKind] = useState<ScriptKind | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [byFunction, setByFunction] = useState(false);
  const [liverySearch, setLiverySearch] = useState(false);
  usePendingAddonAction(
    'liverySearch',
    useCallback(() => setLiverySearch(true), [])
  );
  const [noteTarget, setNoteTarget] = useState<NoteTarget | null>(null);
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const { data: notes } = useAddonNotes();
  const exportList = useAddonListExport();

  // Aircraft queries
  const {
    data: aircraft = [],
    isLoading: aircraftLoading,
    error: aircraftError,
    refetch: refetchAircraft,
    isFetching: aircraftFetching,
  } = useAircraftList();
  const aircraftToggle = useAircraftToggle();
  const aircraftDelete = useAircraftDelete();
  const aircraftLock = useAircraftLock();

  // Plugin queries
  const {
    data: plugins = [],
    isLoading: pluginsLoading,
    error: pluginsError,
    refetch: refetchPlugins,
    isFetching: pluginsFetching,
  } = usePluginList();
  const pluginToggle = usePluginToggle();
  const pluginDelete = usePluginDelete();
  const pluginLock = usePluginLock();

  // Filter by search
  const filteredAircraft = useMemo(() => {
    const lower = search.trim().toLowerCase();
    return aircraft.filter(
      (a) =>
        passes(filter, a) &&
        (!lower ||
          a.displayName.toLowerCase().includes(lower) ||
          a.folderName.toLowerCase().includes(lower))
    );
  }, [aircraft, search, filter]);

  const filteredPlugins = useMemo(() => {
    const lower = search.trim().toLowerCase();
    return plugins.filter(
      (p) =>
        passes(filter, p) &&
        (!lower ||
          p.displayName.toLowerCase().includes(lower) ||
          p.folderName.toLowerCase().includes(lower))
    );
  }, [plugins, search, filter]);
  const pluginSections = useMemo(
    () => (byFunction ? groupByFunction(filteredPlugins) : null),
    [byFunction, filteredPlugins]
  );

  // Statistics
  const aircraftStats = useMemo(() => {
    const total = aircraft.length;
    const enabled = aircraft.filter((a) => a.enabled).length;
    const updates = aircraft.filter((a) => a.hasUpdate).length;
    return { total, enabled, updates };
  }, [aircraft]);

  const pluginStats = useMemo(() => {
    const total = plugins.length;
    const enabled = plugins.filter((p) => p.enabled).length;
    const updates = plugins.filter((p) => p.hasUpdate).length;
    return { total, enabled, updates };
  }, [plugins]);

  const handleOpenAircraftFolder = async (relativePath: string) => {
    const xplanePath = await window.xplaneAPI.getPath();
    if (!xplanePath) return;
    window.appAPI.openPath(`${xplanePath}/Aircraft/${relativePath}`);
  };

  const handleOpenPluginFolder = async (relativePath: string) => {
    const xplanePath = await window.xplaneAPI.getPath();
    if (!xplanePath) return;
    window.appAPI.openPath(`${xplanePath}/Resources/plugins/${relativePath}`);
  };

  /** The list on show as a CSV file. */
  const handleExport = async () => {
    const module = subTab === 'plugins' ? PLUGIN_NOTES : AIRCRAFT_NOTES;
    const items = subTab === 'plugins' ? plugins : aircraft;
    const rows: (string | number | boolean)[][] = [
      [
        t('addonManager.export.name'),
        t('addonManager.export.folder'),
        t('addonManager.export.enabled'),
        t('addonManager.export.version'),
        t('addonManager.export.link'),
        t('addonManager.export.note'),
      ],
      ...items.map((item) => {
        const note = notes?.[noteKey(module, item.folderName)];
        return [
          item.displayName,
          item.folderName,
          item.enabled,
          item.version ?? '',
          note?.link ?? '',
          note?.note ?? '',
        ];
      }),
    ];
    try {
      const path = await exportList.mutateAsync({ kind: module, rows });
      if (path) toast.success(t('addonManager.export.done', { path }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const handleDeleteAircraft = async (folderName: string) => {
    const ac = aircraft.find((a) => a.folderName === folderName);
    if (!ac) return;
    if (!confirm(t('addonManager.browser.confirmDelete', { name: ac.displayName }))) return;
    try {
      await aircraftDelete.mutateAsync(folderName);
    } catch (e) {
      toastError('addon_manager', { action: 'aircraft_delete', cause: e }, errorMessage(e));
    }
  };

  const handleDeletePlugin = async (folderName: string) => {
    const pl = plugins.find((p) => p.folderName === folderName);
    if (!pl) return;
    if (!confirm(t('addonManager.browser.confirmDelete', { name: pl.displayName }))) return;
    try {
      await pluginDelete.mutateAsync(folderName);
    } catch (e) {
      toastError('addon_manager', { action: 'plugin_delete', cause: e }, errorMessage(e));
    }
  };

  const isAircraftPending =
    aircraftToggle.isPending || aircraftDelete.isPending || aircraftLock.isPending;
  const isPluginPending = pluginToggle.isPending || pluginDelete.isPending || pluginLock.isPending;

  const renderPlugin = (plugin: (typeof plugins)[number]) => {
    const scripts = SCRIPT_HOSTS[plugin.folderName.toLowerCase()];
    return (
      <PluginEntry
        key={plugin.folderName}
        plugin={plugin}
        onToggle={(name) => pluginToggle.mutate(name)}
        onDelete={handleDeletePlugin}
        onLock={(name) => pluginLock.mutate(name)}
        onOpenFolder={handleOpenPluginFolder}
        onOpenScripts={scripts ? () => setScriptsKind(scripts) : undefined}
        note={notes?.[noteKey(PLUGIN_NOTES, plugin.folderName)]}
        onNote={(name) =>
          setNoteTarget({ module: PLUGIN_NOTES, folderName: name, label: plugin.displayName })
        }
        disabled={isPluginPending}
      />
    );
  };

  const totalAddons = aircraft.length + plugins.length;
  const totalEnabled = aircraftStats.enabled + pluginStats.enabled;

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar — matches SceneryTab layout */}
      <div className="border-border flex items-center justify-between border-b px-4 py-2.5">
        {/* Left: stats + updates badge */}
        <div className="flex items-center gap-3">
          <span className="text-muted-foreground text-sm">
            {t('addonManager.browser.tabStats', {
              total: totalAddons,
              enabled: totalEnabled,
              disabled: totalAddons - totalEnabled,
            })}
          </span>
        </div>

        {/* Right: actions */}
        <div className="flex items-center gap-1.5">
          <Input
            placeholder={t('addonManager.installed.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-48 text-sm"
            startIcon={<Search />}
          />
          <Select value={filter} onValueChange={(value) => setFilter(value as Filter)}>
            <SelectTrigger
              className="h-8 w-40 shrink-0 text-sm"
              aria-label={t('addonManager.browser.filter.label')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FILTERS.map((value) => (
                <SelectItem key={value} value={value}>
                  {t(`addonManager.browser.filter.${value}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              const before = [...aircraft, ...plugins].map((item) => item.displayName);
              const [acResult, plResult] = await Promise.all([refetchAircraft(), refetchPlugins()]);
              const diff = scanDiff(
                before,
                [...(acResult.data ?? aircraft), ...(plResult.data ?? plugins)].map(
                  (item) => item.displayName
                )
              );
              const parts: string[] = [];
              for (const line of scanDiffLines(diff)) {
                parts.push(
                  t(`addonManager.rescanNames.${line.key}`, {
                    names: line.names,
                    count: line.count,
                  })
                );
              }
              if (parts.length > 0) {
                toast.success(parts.join(', '));
              } else {
                toast(t('addonManager.rescanNoChanges'), { icon: <Check className="h-4 w-4" /> });
              }
            }}
            disabled={aircraftFetching || pluginsFetching}
            className="text-muted-foreground gap-1.5"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${aircraftFetching || pluginsFetching ? 'animate-spin' : ''}`}
            />
            {t('addonManager.rescan')}
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground h-8 w-8"
                aria-label={t('addonManager.scenery.more')}
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuCheckboxItem checked={byFunction} onCheckedChange={setByFunction}>
                {t('addonManager.browser.groupByFunction')}
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setLiverySearch(true)}>
                {t('addonManager.liverySearch.open')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void handleExport()}>
                {t('addonManager.export.open')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Tabs - Plugins first */}
      <Tabs
        value={subTab}
        onValueChange={(v) => setSubTab(v as SubTab)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="px-4">
          <TabsList variant="line">
            {/* Plugins tab first */}
            <TabsTrigger
              value="plugins"
              className="data-[state=active]:border-cat-amber data-[state=active]:text-cat-amber gap-2 px-4 py-3"
            >
              <Plug className="h-4 w-4" />
              <span>{t('addonManager.installed.plugins')}</span>
              <Badge
                variant="cat-amber"
                className="ml-1 rounded-full px-2 py-0.5 text-xs tabular-nums"
              >
                {plugins.length}
              </Badge>
              {pluginStats.updates > 0 && (
                <Badge
                  variant="warning"
                  className="rounded-full px-1.5 py-0.5 text-xs tabular-nums"
                >
                  {pluginStats.updates}
                </Badge>
              )}
            </TabsTrigger>
            {/* Aircraft tab second */}
            <TabsTrigger
              value="aircraft"
              className="data-[state=active]:border-cat-sky data-[state=active]:text-cat-sky gap-2 px-4 py-3"
            >
              <Plane className="h-4 w-4" />
              <span>{t('addonManager.installed.aircraft')}</span>
              <Badge
                variant="cat-sky"
                className="ml-1 rounded-full px-2 py-0.5 text-xs tabular-nums"
              >
                {aircraft.length}
              </Badge>
              {aircraftStats.updates > 0 && (
                <Badge
                  variant="warning"
                  className="rounded-full px-1.5 py-0.5 text-xs tabular-nums"
                >
                  {aircraftStats.updates}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
        </div>

        {/* Plugins Tab Content */}
        <TabsContent
          value="plugins"
          className="mt-0 min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
        >
          {pluginsLoading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12">
              <Spinner className="text-cat-amber size-8" />
              <span className="text-muted-foreground text-sm">
                {t('addonManager.installed.scanningPlugins')}
              </span>
            </div>
          ) : pluginsError ? (
            <Alert variant="destructive" className="m-4">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                {pluginsError instanceof Error
                  ? pluginsError.message
                  : t('addonManager.installed.loadFailed', { type: 'plugins' })}
              </AlertDescription>
            </Alert>
          ) : filteredPlugins.length === 0 ? (
            <p className="text-muted-foreground py-12 text-center text-sm">
              {search
                ? t('addonManager.installed.noMatch', { type: 'plugins' })
                : t('addonManager.installed.notFound', { type: 'plugins' })}
            </p>
          ) : (
            <motion.div
              className="h-full"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={quickFade}
            >
              <ScrollArea className="h-full">
                <div className="flex flex-col gap-2 p-4">
                  {pluginSections
                    ? pluginSections.map((section) => (
                        <section key={section.fn} className="flex flex-col gap-2">
                          <p className="xp-section-heading pt-2">
                            {t(`addonManager.browser.function.${section.fn}`)}
                          </p>
                          {section.plugins.map(renderPlugin)}
                        </section>
                      ))
                    : filteredPlugins.map(renderPlugin)}
                </div>
              </ScrollArea>
            </motion.div>
          )}
        </TabsContent>

        {/* Aircraft Tab Content */}
        <TabsContent
          value="aircraft"
          className="mt-0 min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
        >
          {aircraftLoading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12">
              <Spinner className="text-cat-sky size-8" />
              <span className="text-muted-foreground text-sm">
                {t('addonManager.installed.scanningAircraft')}
              </span>
            </div>
          ) : aircraftError ? (
            <Alert variant="destructive" className="m-4">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                {aircraftError instanceof Error
                  ? aircraftError.message
                  : t('addonManager.installed.loadFailed', { type: 'aircraft' })}
              </AlertDescription>
            </Alert>
          ) : filteredAircraft.length === 0 ? (
            <p className="text-muted-foreground py-12 text-center text-sm">
              {search
                ? t('addonManager.installed.noMatch', { type: 'aircraft' })
                : t('addonManager.installed.notFound', { type: 'aircraft' })}
            </p>
          ) : (
            <motion.div
              className="h-full"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={quickFade}
            >
              <ScrollArea className="h-full">
                <div className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-3">
                  {filteredAircraft.map((ac) => (
                    <AircraftCard
                      key={ac.folderName}
                      aircraft={ac}
                      onToggle={(name) => aircraftToggle.mutate(name)}
                      onDelete={handleDeleteAircraft}
                      onLock={(name) => aircraftLock.mutate(name)}
                      onOpenFolder={handleOpenAircraftFolder}
                      onOpenLiveries={(name) =>
                        setLiveryDialog({
                          open: true,
                          folder: name,
                          name: ac.displayName,
                        })
                      }
                      note={notes?.[noteKey(AIRCRAFT_NOTES, ac.folderName)]}
                      onNote={(name) =>
                        setNoteTarget({
                          module: AIRCRAFT_NOTES,
                          folderName: name,
                          label: ac.displayName,
                        })
                      }
                      onRename={(name) =>
                        setRenameTarget({
                          kind: AIRCRAFT_KIND,
                          folderName: name,
                          name: ac.displayName,
                        })
                      }
                      disabled={isAircraftPending}
                    />
                  ))}
                </div>
              </ScrollArea>
            </motion.div>
          )}
        </TabsContent>
      </Tabs>

      {/* Livery Dialog */}
      <LiveryDialog
        open={liveryDialog.open}
        onClose={() => setLiveryDialog({ open: false, folder: '', name: '' })}
        aircraftFolder={liveryDialog.folder}
        aircraftName={liveryDialog.name}
      />

      {/* Scripts Dialog */}
      <ScriptsDialog
        open={scriptsKind !== null}
        kind={scriptsKind ?? LUA_SCRIPTS}
        onClose={() => setScriptsKind(null)}
      />
      <LiverySearchDialog
        open={liverySearch}
        onClose={() => setLiverySearch(false)}
        onOpenFolder={handleOpenAircraftFolder}
      />
      <AddonNoteDialog target={noteTarget} onClose={() => setNoteTarget(null)} />
      <RenameDialog target={renameTarget} onClose={() => setRenameTarget(null)} />
    </div>
  );
}
