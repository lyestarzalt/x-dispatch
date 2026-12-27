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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { isValidFolderName } from '@/lib/addonManager/core/types';
import { errorMessage } from '@/lib/utils/errors';
import { useAircraftRename, useSceneryRename } from '@/queries/useAddonManager';

/** The folder to rename: a scenery pack, or an aircraft by its path under `Aircraft`. */
export interface RenameTarget {
  kind: 'scenery' | 'aircraft';
  folderName: string;
  /** The folder's own name, the last part of `folderName`. */
  name: string;
}

interface RenameDialogProps {
  target: RenameTarget | null;
  onClose: () => void;
  /** Called once the folder carries its new name. */
  onRenamed?: (from: string, to: string) => void;
}

function RenameForm({
  target,
  onClose,
  onRenamed,
}: {
  target: RenameTarget;
  onClose: () => void;
  onRenamed?: (from: string, to: string) => void;
}) {
  const { t } = useTranslation();
  const renameScenery = useSceneryRename();
  const renameAircraft = useAircraftRename();
  const [name, setName] = useState(target.name);
  const [error, setError] = useState<string | null>(null);
  const pending = renameScenery.isPending || renameAircraft.isPending;
  const valid = isValidFolderName(name);
  const changed = name !== target.name;

  const handleRename = async () => {
    setError(null);
    try {
      const request = { folderName: target.folderName, newName: name };
      if (target.kind === 'scenery') await renameScenery.mutateAsync(request);
      else await renameAircraft.mutateAsync(request);
      toast.success(t('addonManager.rename.done', { name }));
      onRenamed?.(target.folderName, name);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="addon-rename-name">{t('addonManager.rename.name')}</Label>
        <Input
          id="addon-rename-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && valid && changed && !pending) void handleRename();
          }}
          className="font-mono text-sm"
          autoFocus
        />
        {!valid && name !== '' && (
          <p className="text-destructive text-xs">{t('addonManager.rename.invalid')}</p>
        )}
        {error && <p className="text-destructive text-xs">{error}</p>}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button size="sm" onClick={handleRename} disabled={!valid || !changed || pending}>
          {pending ? <Spinner /> : t('addonManager.rename.confirm')}
        </Button>
      </div>
    </>
  );
}

/** Gives a scenery pack's or an aircraft's folder a new name. */
export function RenameDialog({ target, onClose, onRenamed }: RenameDialogProps) {
  const { t } = useTranslation();
  if (!target) return null;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('addonManager.rename.title')}</DialogTitle>
          <DialogDescription>
            {t(`addonManager.rename.description.${target.kind}`)}
          </DialogDescription>
        </DialogHeader>
        <RenameForm
          key={`${target.kind}:${target.folderName}`}
          target={target}
          onClose={onClose}
          onRenamed={onRenamed}
        />
      </DialogContent>
    </Dialog>
  );
}
