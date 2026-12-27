import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { errorMessage } from '@/lib/utils/errors';
import { formatFileSize } from '@/lib/utils/format/fileSize';
import {
  useInstallLocationAdd,
  useInstallLocationRemove,
  useInstallLocations,
} from '@/queries/useAddonManager';

interface InstallLocationsDialogProps {
  open: boolean;
  onClose: () => void;
}

/** The folders on other drives scenery can be installed to: add one, take one off the list. */
export function InstallLocationsDialog({ open, onClose }: InstallLocationsDialogProps) {
  const { t } = useTranslation();
  const { data } = useInstallLocations();
  const add = useInstallLocationAdd();
  const remove = useInstallLocationRemove();
  const [error, setError] = useState<string | null>(null);
  const locations = data?.locations ?? [];
  const busy = add.isPending || remove.isPending;

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('addonManager.installer.locations.dialogTitle')}</DialogTitle>
          <DialogDescription>
            {t('addonManager.installer.locations.dialogDescription')}
          </DialogDescription>
        </DialogHeader>

        {locations.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {t('addonManager.installer.locations.empty')}
          </p>
        ) : (
          <ul className="max-h-[320px] space-y-2 overflow-y-auto">
            {locations.map((location) => (
              <li key={location.id} className="flex items-center gap-3 rounded-lg border p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-sm" title={location.path}>
                    {location.path}
                  </p>
                  <p className="text-muted-foreground truncate text-xs">
                    {!location.available
                      ? t('addonManager.installer.locations.notConnected')
                      : location.freeBytes !== null
                        ? t('addonManager.installer.locations.free', {
                            size: formatFileSize(location.freeBytes),
                          })
                        : null}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  disabled={busy}
                  onClick={() => run(() => remove.mutateAsync(location.id))}
                >
                  {t('addonManager.installer.locations.remove')}
                </Button>
              </li>
            ))}
          </ul>
        )}

        {error && <p className="text-destructive text-sm">{error}</p>}

        <div className="flex items-start justify-between gap-4">
          <p className="text-muted-foreground min-w-0 text-xs">
            {t('addonManager.installer.locations.removeNote')}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={busy}
            onClick={() => run(() => add.mutateAsync())}
          >
            {t('addonManager.installer.locations.addButton')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
