import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { exportFileStem } from '@/lib/flightplan/export/exportFile';
import { PLAN_EXPORT_FORMATS, type PlanExportFormatId } from '@/lib/flightplan/export/formats';

interface SaveAsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The ORIGDEST name the plan gets without a typed one. */
  defaultName: string;
  /** The format picked when the dialog opens. */
  defaultFormat: PlanExportFormatId;
  onSave: (format: PlanExportFormatId, name: string) => void;
}

/** Name the plan file and pick the FMS it is for. */
export function SaveAsDialog({
  open,
  onOpenChange,
  defaultName,
  defaultFormat,
  onSave,
}: SaveAsDialogProps) {
  const { t } = useTranslation();
  const [name, setName] = useState(defaultName);
  const [format, setFormat] = useState<PlanExportFormatId>(defaultFormat);

  useEffect(() => {
    if (open) {
      // Each opening starts from the plan's own name and the Save button's format.
      /* eslint-disable react-hooks/set-state-in-effect */
      setName(defaultName);
      setFormat(defaultFormat);
      /* eslint-enable react-hooks/set-state-in-effect */
    }
  }, [open, defaultName, defaultFormat]);

  const stem = exportFileStem(name);
  const handleSave = () => {
    if (!stem) return;
    onSave(format, stem);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('planBuilder.saveAs.title')}</DialogTitle>
          <DialogDescription>{t('planBuilder.saveAs.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="plan-save-name">{t('planBuilder.saveAs.name')}</Label>
            <Input
              id="plan-save-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave();
              }}
              className="font-mono uppercase"
              maxLength={32}
              autoFocus
            />
            <p className="text-muted-foreground text-xs">{t('planBuilder.saveAs.nameHint')}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="plan-save-format">{t('planBuilder.saveAs.format')}</Label>
            <Select value={format} onValueChange={(v) => setFormat(v as PlanExportFormatId)}>
              <SelectTrigger id="plan-save-format">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PLAN_EXPORT_FORMATS.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button onClick={handleSave} disabled={!stem}>
            {t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
