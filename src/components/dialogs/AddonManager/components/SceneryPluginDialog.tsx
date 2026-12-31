import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { SceneryEntry } from '@/lib/addonManager/core/types';
import {
  type SceneryPluginId,
  packsUsing,
  sceneryPlugin,
} from '@/lib/addonManager/scenery/sceneryPlugins';
import { cn } from '@/lib/utils/helpers';

interface SceneryPluginDialogProps {
  /** The plugin whose scenery is listed; null keeps the dialog closed. */
  plugin: SceneryPluginId | null;
  entries: SceneryEntry[];
  onClose: () => void;
}

/** The scenery packs one plugin animates, with the ones switched off marked. */
export function SceneryPluginDialog({ plugin, entries, onClose }: SceneryPluginDialogProps) {
  const { t } = useTranslation();
  if (!plugin) return null;
  const packs = packsUsing(plugin, entries);
  const { name } = sceneryPlugin(plugin);

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('addonManager.sceneryPluginDialog.title', { name })}</DialogTitle>
          <DialogDescription>
            {t('addonManager.sceneryPluginDialog.description', { count: packs.length })}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-[400px] space-y-1 overflow-y-auto pr-1">
          {packs.map((pack) => (
            <li key={pack.folderName} className="flex items-center gap-2 rounded-lg border p-3">
              <span
                className={cn(
                  'min-w-0 flex-1 truncate font-mono text-sm',
                  !pack.enabled && 'text-muted-foreground'
                )}
                title={pack.folderName}
              >
                {pack.folderName}
              </span>
              {!pack.enabled && (
                <Badge variant="outline" className="shrink-0 text-xs">
                  {t('addonManager.scenery.details.off')}
                </Badge>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
