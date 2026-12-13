import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, CircleHelp, FolderOpen, TriangleAlert } from 'lucide-react';
import { DesktopOnly } from '@/components/remote/DesktopOnly';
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
import { Switch } from '@/components/ui/switch';
import { useCompanionAppPathStatus } from '@/queries/useCompanionAppPath';
import type { CompanionApp } from '@/stores/companionAppsStore';

export interface CompanionAppEditDialogProps {
  open: boolean;
  initial: Partial<Omit<CompanionApp, 'id'>>;
  title: string;
  onClose: () => void;
  onSave: (input: Omit<CompanionApp, 'id'>) => void;
}

export function CompanionAppEditDialog({
  open,
  initial,
  title,
  onClose,
  onSave,
}: CompanionAppEditDialogProps) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial.name ?? '');
  const [exePath, setExePath] = useState(initial.exePath ?? '');
  const [args, setArgs] = useState(initial.args ?? '');
  const [cwd, setCwd] = useState(initial.cwd ?? '');
  const [autoLaunch, setAutoLaunch] = useState(initial.autoLaunch ?? false);
  const [delaySec, setDelaySec] = useState(initial.delayBeforeXPlaneSec ?? 0);

  useEffect(() => {
    if (!open) return;
    // Reset form fields when the dialog reopens with potentially-new initial
    // values. `initial` intentionally excluded; we re-seed only on open.
    /* eslint-disable react-hooks/set-state-in-effect */
    setName(initial.name ?? '');
    setExePath(initial.exePath ?? '');
    setArgs(initial.args ?? '');
    setCwd(initial.cwd ?? '');
    setAutoLaunch(initial.autoLaunch ?? false);
    setDelaySec(initial.delayBeforeXPlaneSec ?? 0);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const pathStatus = useCompanionAppPathStatus(exePath, open);

  /** A "?" beside a label; the explanation shows on hover or keyboard focus. */
  const help = (text: string) => (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className="text-muted-foreground h-5 w-5"
      tooltip={text}
      tooltipSide="right"
    >
      <CircleHelp className="h-3.5 w-3.5" />
    </Button>
  );

  const browseExe = async () => {
    const picked = await window.companionAppsAPI.browseForExe(exePath || undefined);
    if (picked) setExePath(picked);
  };

  const handleSave = () => {
    if (!name.trim() || !exePath.trim()) return;
    onSave({
      name: name.trim(),
      exePath: exePath.trim(),
      args: args.trim() || undefined,
      cwd: cwd.trim() || undefined,
      autoLaunch,
      delayBeforeXPlaneSec: Math.max(0, Math.floor(delaySec)),
    });
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t('settings.companionApps.description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ca-name" className="xp-label">
              {t('settings.companionApps.fields.name')}
            </Label>
            <Input id="ca-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ca-exe" className="xp-label">
              {t('settings.companionApps.fields.exePath')}
            </Label>
            <div className="flex gap-2">
              <Input
                id="ca-exe"
                value={exePath}
                onChange={(e) => setExePath(e.target.value)}
                className="min-w-0 flex-1 font-mono text-xs"
              />
              <DesktopOnly>
                <Button type="button" variant="outline" size="icon" onClick={browseExe}>
                  <FolderOpen className="h-4 w-4" />
                </Button>
              </DesktopOnly>
            </div>
            {pathStatus === 'missing' && (
              <p className="text-destructive flex min-w-0 items-center gap-1.5 text-xs">
                <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t('settings.companionApps.pathMissing')}</span>
              </p>
            )}
            {pathStatus === 'found' && (
              <p className="text-success flex min-w-0 items-center gap-1.5 text-xs">
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t('settings.companionApps.pathFound')}</span>
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-1">
              <Label htmlFor="ca-args" className="xp-label min-w-0 truncate">
                {t('settings.companionApps.fields.args')}
              </Label>
              {help(t('settings.companionApps.help.args'))}
            </div>
            <Input
              id="ca-args"
              value={args}
              onChange={(e) => setArgs(e.target.value)}
              className="font-mono text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-1">
              <Label htmlFor="ca-cwd" className="xp-label min-w-0 truncate">
                {t('settings.companionApps.fields.cwd')}
              </Label>
              {help(t('settings.companionApps.help.cwd'))}
            </div>
            <Input
              id="ca-cwd"
              value={cwd}
              onChange={(e) => setCwd(e.target.value)}
              className="font-mono text-xs"
            />
          </div>

          <div className="flex items-center justify-between">
            <Label htmlFor="ca-auto" className="xp-label">
              {t('settings.companionApps.autoLaunch')}
            </Label>
            <Switch id="ca-auto" checked={autoLaunch} onCheckedChange={setAutoLaunch} />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-1">
              <Label htmlFor="ca-delay" className="xp-label min-w-0 truncate">
                {t('settings.companionApps.delayLabel')}
              </Label>
              {help(t('settings.companionApps.help.delay'))}
            </div>
            <Input
              id="ca-delay"
              type="number"
              min={0}
              value={delaySec}
              onChange={(e) => setDelaySec(Number(e.target.value))}
              className="font-mono text-xs"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('settings.companionApps.cancel')}
          </Button>
          <Button onClick={handleSave} disabled={!name.trim() || !exePath.trim()}>
            {t('settings.companionApps.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
