import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, FileCode, Folder, FolderOpen, Trash2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { LuaScriptInfo, ScriptKind } from '@/lib/addonManager/core/types';
import { errorMessage } from '@/lib/utils/errors';
import { cn } from '@/lib/utils/helpers';
import { toastError } from '@/lib/utils/toastError';
import { useLuaScriptDelete, useLuaScriptToggle } from '@/queries/useAddonManager';

/** File endings of a script that runs and of one switched off, per host plugin. */
const EXTENSIONS: Record<ScriptKind, { on: string; off: string }> = {
  lua: { on: '.lua', off: '.xfml' },
  python: { on: '.py', off: '.xfmy' },
};

/** The scripts folder of each host, under `Resources/plugins`. */
const SCRIPTS_FOLDER: Record<ScriptKind, string> = {
  lua: 'FlyWithLua/Scripts',
  python: 'PythonPlugins',
};

interface ScriptListProps {
  /** FlyWithLua's scripts or XPPython3's plugins. */
  kind: ScriptKind;
  /** This kind's scripts, already narrowed by the search and the filter. */
  scripts: LuaScriptInfo[];
  /** The search or the filter left something out. */
  narrowed: boolean;
  isLoading: boolean;
  error: unknown;
  /** Opens a folder given relative to `Resources/plugins`. */
  onOpenFolder: (relativePath: string) => void;
}

/** One host's scripts: those in the scripts folder itself, then each folder of its own. */
export function ScriptList({
  kind,
  scripts,
  narrowed,
  isLoading,
  error,
  onOpenFolder,
}: ScriptListProps) {
  const { t } = useTranslation();
  const toggleMutation = useLuaScriptToggle();
  const deleteMutation = useLuaScriptDelete();
  const isPending = toggleMutation.isPending || deleteMutation.isPending;

  const { loose, folders } = useMemo(() => {
    const byFolder = new Map<string, LuaScriptInfo[]>();
    for (const script of scripts) {
      if (!script.folder) continue;
      byFolder.set(script.folder, [...(byFolder.get(script.folder) ?? []), script]);
    }
    return { loose: scripts.filter((script) => !script.folder), folders: [...byFolder] };
  }, [scripts]);

  /** Deletes a script; one in a folder of its own goes with the whole folder. */
  const handleDelete = async (script: LuaScriptInfo) => {
    const question = script.folder
      ? t('addonManager.scriptsDialog.confirmDeleteFolder', { name: script.folder })
      : t('addonManager.scriptsDialog.confirmDelete', { name: script.fileName });
    if (!confirm(question)) return;
    try {
      await deleteMutation.mutateAsync(script.fileName);
    } catch (e) {
      toastError('addon_manager', { action: 'script_delete', cause: e }, errorMessage(e));
    }
  };

  const renderScript = (script: LuaScriptInfo) => (
    <div
      key={script.fileName}
      className={cn(
        'border-border bg-card flex items-center gap-3 rounded-md border px-3 py-2',
        'hover:bg-accent transition-colors',
        !script.enabled && 'bg-muted/30 opacity-60'
      )}
    >
      <FileCode className="text-muted-foreground h-4 w-4 shrink-0" />
      <Switch
        checked={script.enabled}
        onCheckedChange={() => toggleMutation.mutate(script.fileName)}
        disabled={isPending}
      />
      <span className="max-w-[40%] shrink-0 truncate font-mono text-sm" title={script.displayName}>
        {script.displayName}
      </span>
      {/* What the script says about itself in its own file */}
      <span
        className="text-muted-foreground min-w-0 flex-1 truncate text-sm"
        title={script.description}
      >
        {script.description}
      </span>
      <span className="text-muted-foreground shrink-0 font-mono text-xs">
        {script.enabled ? EXTENSIONS[kind].on : EXTENSIONS[kind].off}
      </span>
      {/* A script in a folder of its own is deleted with the folder, from its heading */}
      {!script.folder && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-destructive hover:bg-destructive/10"
              onClick={() => handleDelete(script)}
              disabled={isPending}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('addonManager.scriptsDialog.deleteScript')}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Spinner className="text-primary size-8" />
      </div>
    );
  }
  if (error) {
    return (
      <Alert variant="destructive" className="m-4">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription>
          {error instanceof Error ? error.message : t('addonManager.scriptsDialog.loadFailed')}
        </AlertDescription>
      </Alert>
    );
  }
  if (scripts.length === 0) {
    return (
      <p className="text-muted-foreground py-12 text-center text-sm">
        {t(narrowed ? 'addonManager.scriptsDialog.noMatch' : 'addonManager.scriptsDialog.notFound')}
      </p>
    );
  }

  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-2 p-4">
        {loose.map(renderScript)}
        {folders.map(([folder, members]) => (
          <section key={folder} className="flex flex-col gap-2 pt-2">
            <div className="flex items-center gap-2">
              <Folder className="text-muted-foreground h-4 w-4 shrink-0" />
              <span className="min-w-0 truncate font-mono text-sm" title={folder}>
                {folder}
              </span>
              {members[0]?.version && (
                <Badge variant="secondary" className="shrink-0 text-xs">
                  {t('addonManager.browser.version', { version: members[0].version })}
                </Badge>
              )}
              <span className="flex-1" />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onOpenFolder(`${SCRIPTS_FOLDER[kind]}/${folder}`)}
                  >
                    <FolderOpen className="text-muted-foreground h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('addonManager.pluginEntry.openFolder')}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-destructive hover:bg-destructive/10"
                    onClick={() => members[0] && handleDelete(members[0])}
                    disabled={isPending}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('addonManager.scriptsDialog.deleteFolder')}</TooltipContent>
              </Tooltip>
            </div>
            <div className="border-border ml-2 flex flex-col gap-2 border-l pl-4">
              {members.map(renderScript)}
            </div>
          </section>
        ))}
      </div>
    </ScrollArea>
  );
}
