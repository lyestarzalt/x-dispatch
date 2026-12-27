// src/components/dialogs/AddonManager/components/ScriptsDialog.tsx
import { useTranslation } from 'react-i18next';
import { AlertCircle, Trash2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import type { ScriptKind } from '@/lib/addonManager/core/types';
import { errorMessage } from '@/lib/utils/errors';
import { cn } from '@/lib/utils/helpers';
import { toastError } from '@/lib/utils/toastError';
import {
  useLuaScriptDelete,
  useLuaScriptList,
  useLuaScriptToggle,
} from '@/queries/useAddonManager';

/** File endings of a script that runs and of one switched off, per host plugin. */
const EXTENSIONS: Record<ScriptKind, { on: string; off: string }> = {
  lua: { on: '.lua', off: '.xfml' },
  python: { on: '.py', off: '.xfmy' },
};

interface ScriptsDialogProps {
  open: boolean;
  /** FlyWithLua's scripts or XPPython3's plugins. */
  kind: ScriptKind;
  onClose: () => void;
}

export function ScriptsDialog({ open, kind, onClose }: ScriptsDialogProps) {
  const { t } = useTranslation();
  const { data: allScripts = [], isLoading, error } = useLuaScriptList(open);
  const scripts = allScripts.filter((script) => script.kind === kind);
  const toggleMutation = useLuaScriptToggle();
  const deleteMutation = useLuaScriptDelete();

  const handleDelete = async (fileName: string) => {
    if (!confirm(t('addonManager.scriptsDialog.confirmDelete', { name: fileName }))) return;
    try {
      await deleteMutation.mutateAsync(fileName);
    } catch (e) {
      toastError('addon_manager', { action: 'script_delete', cause: e }, errorMessage(e));
    }
  };

  const isPending = toggleMutation.isPending || deleteMutation.isPending;

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t(
              kind === 'python'
                ? 'addonManager.scriptsDialog.titlePython'
                : 'addonManager.scriptsDialog.title'
            )}
          </DialogTitle>
          <DialogDescription>
            {t(
              kind === 'python'
                ? 'addonManager.scriptsDialog.subtitlePython'
                : 'addonManager.scriptsDialog.subtitle'
            )}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Spinner className="text-primary size-6" />
          </div>
        ) : error ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              {error instanceof Error ? error.message : t('addonManager.scriptsDialog.loadFailed')}
            </AlertDescription>
          </Alert>
        ) : scripts.length === 0 ? (
          <p className="text-muted-foreground py-8 text-center text-sm">
            {t('addonManager.scriptsDialog.notFound')}
          </p>
        ) : (
          <ScrollArea className="max-h-[400px]">
            <div className="flex flex-col gap-2 pr-4">
              {scripts.map((script) => (
                <div
                  key={script.fileName}
                  className={cn(
                    'border-border bg-card flex items-center gap-3 rounded-md border px-3 py-2',
                    !script.enabled && 'bg-muted/30 opacity-60'
                  )}
                >
                  {/* Toggle */}
                  <Switch
                    checked={script.enabled}
                    onCheckedChange={() => toggleMutation.mutate(script.fileName)}
                    disabled={isPending}
                  />

                  {/* Name */}
                  <span className="min-w-0 flex-1 truncate font-mono text-sm">
                    {script.displayName}
                  </span>

                  {/* Extension indicator */}
                  <span className="text-muted-foreground text-sm">
                    {script.enabled ? EXTENSIONS[kind].on : EXTENSIONS[kind].off}
                  </span>

                  {/* Delete button */}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-destructive hover:bg-destructive/10"
                    onClick={() => handleDelete(script.fileName)}
                    disabled={isPending}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </ScrollArea>
        )}
      </DialogContent>
    </Dialog>
  );
}
