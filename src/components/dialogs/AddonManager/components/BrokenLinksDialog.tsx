import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { BrokenLink } from '@/lib/addonManager/core/types';
import { errorMessage } from '@/lib/utils/errors';
import { toastError } from '@/lib/utils/toastError';
import { useSceneryRemoveBrokenLink } from '@/queries/useAddonManager';

interface BrokenLinksDialogProps {
  open: boolean;
  links: BrokenLink[];
  onClose: () => void;
}

/** Scenery entries that lead to a folder that is gone, each with a way to clear it. */
export function BrokenLinksDialog({ open, links, onClose }: BrokenLinksDialogProps) {
  const { t } = useTranslation();
  const remove = useSceneryRemoveBrokenLink();
  const handleRemove = async (name: string) => {
    try {
      await remove.mutateAsync(name);
    } catch (e) {
      toastError('addon_manager', { action: 'scenery_remove_link', cause: e }, errorMessage(e));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('addonManager.scenery.brokenLinks.title')}</DialogTitle>
          <DialogDescription>{t('addonManager.scenery.brokenLinks.description')}</DialogDescription>
        </DialogHeader>
        <ul className="max-h-[360px] space-y-2 overflow-y-auto">
          {links.map((link) => (
            <li key={link.name} className="flex items-center gap-3 rounded-lg border p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-sm" title={link.name}>
                  {link.name}
                </p>
                <p className="text-muted-foreground truncate text-xs" title={link.target}>
                  {t(
                    `addonManager.scenery.brokenLinks.kind.${link.external ? 'EXTERNAL' : link.kind}`,
                    { target: link.target ?? '' }
                  )}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                disabled={remove.isPending}
                onClick={() => handleRemove(link.name)}
              >
                {t('common.remove')}
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
