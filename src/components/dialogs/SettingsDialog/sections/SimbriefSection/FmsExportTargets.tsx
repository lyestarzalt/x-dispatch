import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { getFmsFormatLabel } from '@/lib/simbrief/fmsFormats';
import { type FmsExportTarget, useSettingsStore } from '@/stores/settingsStore';
import { SettingsEmptyState, SettingsSectionBlock } from '../../primitives';
import { EditFmsTargetDialog } from './EditFmsTargetDialog';

export function FmsExportTargets() {
  const { t } = useTranslation();
  const targets = useSettingsStore((s) => s.simbrief.fmsExportTargets);
  const addFmsExportTarget = useSettingsStore((s) => s.addFmsExportTarget);
  const updateFmsExportTarget = useSettingsStore((s) => s.updateFmsExportTarget);
  const removeFmsExportTarget = useSettingsStore((s) => s.removeFmsExportTarget);

  const [editing, setEditing] = useState<FmsExportTarget | undefined>(undefined);
  const [addOpen, setAddOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<FmsExportTarget | undefined>(undefined);

  return (
    <SettingsSectionBlock
      title={t('settings.simbrief.fmsExportTargets.heading')}
      description={t('settings.simbrief.fmsExportTargets.description')}
    >
      {targets.length === 0 ? (
        <SettingsEmptyState message={t('settings.simbrief.fmsExportTargets.empty')} />
      ) : (
        <ul className="space-y-2">
          {targets.map((target) => (
            <li key={target.id} className="flex items-center gap-2 rounded-lg border p-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-foreground text-sm font-medium">{target.label}</span>
                  <span className="text-muted-foreground text-xs">
                    {getFmsFormatLabel(target.formatKey)}
                  </span>
                </div>
                <div
                  className="text-muted-foreground truncate font-mono text-xs"
                  title={target.folderPath}
                >
                  {target.folderPath}
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setEditing(target)}
                tooltip={t('common.edit')}
              >
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setConfirmDelete(target)}
                tooltip={t('common.delete')}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="outline" size="sm" className="gap-2" onClick={() => setAddOpen(true)}>
        <Plus className="h-4 w-4" />
        {t('settings.simbrief.fmsExportTargets.add')}
      </Button>

      <EditFmsTargetDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onSave={(values) => addFmsExportTarget(values)}
      />

      <EditFmsTargetDialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open) setEditing(undefined);
        }}
        initial={editing}
        onSave={(values) => editing && updateFmsExportTarget(editing.id, values)}
      />

      <AlertDialog
        open={!!confirmDelete}
        onOpenChange={(open) => {
          if (!open) setConfirmDelete(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('settings.simbrief.fmsExportTargets.deleteTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>{confirmDelete?.label}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDelete) removeFmsExportTarget(confirmDelete.id);
                setConfirmDelete(undefined);
              }}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSectionBlock>
  );
}
