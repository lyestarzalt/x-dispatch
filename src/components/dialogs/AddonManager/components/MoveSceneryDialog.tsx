import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import type { SceneryEntry } from '@/lib/addonManager/core/types';
import { errorMessage } from '@/lib/utils/errors';
import { formatFileSize } from '@/lib/utils/format/fileSize';
import {
  useInstallLocations,
  useSceneryDetails,
  useSceneryRelocate,
} from '@/queries/useAddonManager';
import { InstallLocationsDialog } from './InstallLocationsDialog';

interface MoveSceneryDialogProps {
  entry: SceneryEntry | null;
  onClose: () => void;
}

function MoveForm({ entry, onClose }: { entry: SceneryEntry; onClose: () => void }) {
  const { t } = useTranslation();
  const { data } = useInstallLocations();
  const { data: details } = useSceneryDetails(entry.folderName);
  const relocate = useSceneryRelocate();
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manage, setManage] = useState(false);
  /** The pack sits in a saved folder already: the only move is back. */
  const back = Boolean(entry.storedAt?.location);
  const locations = (data?.locations ?? []).filter((location) => location.available);
  const locationId = locations.some((location) => location.id === chosen)
    ? chosen
    : (locations[0]?.id ?? null);

  const handleMove = async () => {
    setError(null);
    try {
      const outcome = await relocate.mutateAsync({
        folderName: entry.folderName,
        locationId: back ? null : locationId,
      });
      if (outcome.leftover) {
        toast.warning(t('addonManager.scenery.move.leftover', { path: outcome.leftover }));
      } else {
        toast.success(t('addonManager.scenery.move.done', { path: outcome.path }));
      }
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <>
      <div className="space-y-3">
        {!back &&
          (locations.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {t('addonManager.scenery.move.noLocations')}
            </p>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="scenery-move-location">
                {t('addonManager.scenery.move.location')}
              </Label>
              <Select value={locationId ?? undefined} onValueChange={setChosen}>
                <SelectTrigger id="scenery-move-location" className="font-mono text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {locations.map((location) => (
                    <SelectItem key={location.id} value={location.id}>
                      <span className="font-mono">{location.path}</span>
                      {location.freeBytes !== null && (
                        <span className="text-muted-foreground ml-2">
                          {t('addonManager.installer.locations.free', {
                            size: formatFileSize(location.freeBytes),
                          })}
                        </span>
                      )}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        {entry.storedAt && (
          <p
            className="text-muted-foreground truncate font-mono text-xs"
            title={entry.storedAt.target}
          >
            {entry.storedAt.target}
          </p>
        )}
        <p className="text-muted-foreground text-xs">
          {details
            ? t('addonManager.scenery.move.size', { size: formatFileSize(details.sizeBytes) })
            : t('addonManager.scenery.details.measuring')}
        </p>
        <p className="text-muted-foreground text-xs">{t('addonManager.scenery.move.slow')}</p>
        {error && <p className="text-destructive text-sm">{error}</p>}
      </div>
      <div className="flex justify-between gap-2">
        {back ? (
          <span />
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setManage(true)}>
            {t('addonManager.installer.locations.manage')}
          </Button>
        )}
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={relocate.isPending}>
            {t('common.cancel')}
          </Button>
          <Button
            size="sm"
            onClick={handleMove}
            disabled={relocate.isPending || (!back && locationId === null)}
          >
            {relocate.isPending ? <Spinner /> : t('addonManager.scenery.move.confirm')}
          </Button>
        </div>
      </div>
      <InstallLocationsDialog open={manage} onClose={() => setManage(false)} />
    </>
  );
}

/** Moves a pack's files to another drive and leaves a link, or brings them back. */
export function MoveSceneryDialog({ entry, onClose }: MoveSceneryDialogProps) {
  const { t } = useTranslation();
  if (!entry) return null;
  const back = Boolean(entry.storedAt?.location);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="truncate pr-6" title={entry.folderName}>
            {t(back ? 'addonManager.scenery.move.back' : 'addonManager.scenery.move.open')}
          </DialogTitle>
          <DialogDescription>
            {t(
              back
                ? 'addonManager.scenery.move.backDescription'
                : 'addonManager.scenery.move.description',
              { name: entry.folderName }
            )}
          </DialogDescription>
        </DialogHeader>
        <MoveForm key={entry.folderName} entry={entry} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}
