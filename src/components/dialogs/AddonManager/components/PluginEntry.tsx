// src/components/dialogs/AddonManager/components/PluginEntry.tsx
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Code,
  FolderOpen,
  Lock,
  Plug,
  Power,
  Route,
  StickyNote,
  Trash2,
  Unlock,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { PluginInfo, PluginPlatform } from '@/lib/addonManager/core/types';
import type { AddonNote } from '@/lib/addonManager/notes/note';
import { cn } from '@/lib/utils/helpers';

const PLATFORM_LABELS: Record<PluginInfo['platform'], string> = {
  win: 'Win',
  mac: 'Mac',
  lin: 'Linux',
  multi: 'Multi',
  unknown: '?',
};

// Product names, the same in every language.
const SYSTEM_NAMES: Record<PluginPlatform, string> = {
  win: 'Windows',
  mac: 'macOS',
  lin: 'Linux',
};
const SYSTEM_OF: Partial<Record<string, PluginPlatform>> = {
  win32: 'win',
  darwin: 'mac',
  linux: 'lin',
};

interface PluginEntryProps {
  plugin: PluginInfo;
  onToggle: (folderName: string) => void;
  onDelete: (folderName: string) => void;
  onLock: (folderName: string) => void;
  onOpenFolder: (folderName: string) => void;
  onOpenScripts?: () => void;
  /** Scenery packs this plugin animates, and the way to see them; absent for most plugins. */
  sceneryCount?: number;
  onOpenSceneries?: () => void;
  note?: AddonNote;
  onNote: (folderName: string) => void;
  disabled: boolean;
}

export function PluginEntry({
  plugin,
  onToggle,
  onDelete,
  onLock,
  onOpenFolder,
  onOpenScripts,
  sceneryCount = 0,
  onOpenSceneries,
  note,
  onNote,
  disabled,
}: PluginEntryProps) {
  const { t } = useTranslation();
  const thisSystem = SYSTEM_NAMES[SYSTEM_OF[window.appAPI.platform] ?? 'win'];

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          className={cn(
            'border-border bg-card flex items-center gap-3 rounded-md border px-3 py-2',
            'hover:bg-accent transition-colors',
            !plugin.enabled && 'bg-muted/30 opacity-60',
            plugin.locked && 'border-warning/50'
          )}
        >
          {/* Icon */}
          <Plug className="text-muted-foreground h-4 w-4 shrink-0" />

          {/* Enable/disable toggle */}
          <Switch
            checked={plugin.enabled}
            onCheckedChange={() => onToggle(plugin.folderName)}
            disabled={disabled || plugin.locked}
          />

          {/* Plugin name */}
          <span className="min-w-0 flex-1 truncate font-mono text-sm">{plugin.displayName}</span>

          {note && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground shrink-0"
                  onClick={() => onNote(plugin.folderName)}
                  aria-label={t('addonManager.notes.title')}
                >
                  <StickyNote className="h-3.5 w-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs whitespace-pre-wrap">
                {note.note || note.link}
              </TooltipContent>
            </Tooltip>
          )}

          {/* No file for this computer: X-Plane will not load it */}
          {plugin.missingForSystem && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="warning" className="max-w-56 shrink-0 gap-1 text-sm">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {t('addonManager.pluginEntry.wrongSystem', { system: thisSystem })}
                  </span>
                </Badge>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">
                {t('addonManager.pluginEntry.wrongSystemHint', {
                  system: thisSystem,
                  has: (plugin.platforms ?? []).map((p) => SYSTEM_NAMES[p]).join(', '),
                })}
              </TooltipContent>
            </Tooltip>
          )}

          {/* Platform badge */}
          <Badge variant="outline" className="text-sm">
            {plugin.platforms?.length
              ? plugin.platforms.map((p) => PLATFORM_LABELS[p]).join(', ')
              : PLATFORM_LABELS[plugin.platform]}
          </Badge>

          {/* Version badge */}
          {plugin.version && (
            <Badge variant={plugin.hasUpdate ? 'destructive' : 'secondary'} className="text-sm">
              {plugin.hasUpdate && plugin.latestVersion
                ? t('addonManager.browser.versionUpdate', {
                    current: plugin.version,
                    latest: plugin.latestVersion,
                  })
                : t('addonManager.browser.version', { version: plugin.version })}
            </Badge>
          )}

          {/* Scripts button (FlyWithLua and XPPython3) */}
          {plugin.hasScripts && onOpenScripts && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-sm"
                  onClick={onOpenScripts}
                >
                  <Code className="h-3.5 w-3.5" />
                  {t('addonManager.pluginEntry.scripts', { count: plugin.scriptCount })}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('addonManager.pluginEntry.manageScripts')}</TooltipContent>
            </Tooltip>
          )}

          {/* The scenery packs this plugin animates */}
          {sceneryCount > 0 && onOpenSceneries && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-sm"
                  onClick={onOpenSceneries}
                >
                  <Route className="h-3.5 w-3.5" />
                  {t('addonManager.pluginEntry.sceneries', { count: sceneryCount })}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('addonManager.pluginEntry.sceneriesHint')}</TooltipContent>
            </Tooltip>
          )}

          {/* Lock button */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"

                onClick={() => onLock(plugin.folderName)}
                disabled={disabled}
              >
                {plugin.locked ? (
                  <Lock className="text-warning h-4 w-4" />
                ) : (
                  <Unlock className="text-muted-foreground h-4 w-4" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {plugin.locked
                ? t('addonManager.pluginEntry.unlock')
                : t('addonManager.pluginEntry.lock')}
            </TooltipContent>
          </Tooltip>

          {/* Open folder button */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"

                onClick={() => onOpenFolder(plugin.folderName)}
              >
                <FolderOpen className="text-muted-foreground h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('addonManager.pluginEntry.openFolder')}</TooltipContent>
          </Tooltip>

          {/* Delete button */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-destructive hover:bg-destructive/10"
                onClick={() => onDelete(plugin.folderName)}
                disabled={disabled || plugin.locked}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('addonManager.pluginEntry.deletePlugin')}</TooltipContent>
          </Tooltip>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem
          onSelect={() => onToggle(plugin.folderName)}
          disabled={disabled || plugin.locked}
        >
          <Power className="mr-2 h-3.5 w-3.5" />
          {plugin.enabled ? t('common.disable') : t('common.enable')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => onLock(plugin.folderName)} disabled={disabled}>
          {plugin.locked ? (
            <Unlock className="mr-2 h-3.5 w-3.5" />
          ) : (
            <Lock className="mr-2 h-3.5 w-3.5" />
          )}
          {plugin.locked
            ? t('addonManager.pluginEntry.unlock')
            : t('addonManager.pluginEntry.lock')}
        </ContextMenuItem>
        {plugin.hasScripts && onOpenScripts && (
          <ContextMenuItem onSelect={onOpenScripts}>
            <Code className="mr-2 h-3.5 w-3.5" />
            {t('addonManager.pluginEntry.manageScripts')}
          </ContextMenuItem>
        )}
        {sceneryCount > 0 && onOpenSceneries && (
          <ContextMenuItem onSelect={onOpenSceneries}>
            <Route className="mr-2 h-3.5 w-3.5" />
            {t('addonManager.pluginEntry.sceneriesHint')}
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={() => onNote(plugin.folderName)}>
          <StickyNote className="mr-2 h-3.5 w-3.5" />
          {t('addonManager.notes.title')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => onOpenFolder(plugin.folderName)}>
          <FolderOpen className="mr-2 h-3.5 w-3.5" />
          {t('addonManager.pluginEntry.openFolder')}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          onSelect={() => onDelete(plugin.folderName)}
          disabled={disabled || plugin.locked}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 className="mr-2 h-3.5 w-3.5" />
          {t('addonManager.pluginEntry.deletePlugin')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
