import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { QrCode } from '@/components/dialogs/SettingsDialog/sections/QrCode';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { useNavigraphSignIn } from '@/queries/useNavigraphQuery';

interface NavigraphSignInDialogProps {
  /** Set from a click on a sign-in button: opening the dialog starts the sign-in. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Navigraph sign-in by the device flow: the pilot approves X-Dispatch in a browser, on this
 * computer or on a phone, while the app waits. Closing the dialog stops the waiting.
 */
export function NavigraphSignInDialog({ open, onOpenChange }: NavigraphSignInDialogProps) {
  const { t } = useTranslation();
  const { state, begin, cancel } = useNavigraphSignIn();

  useEffect(() => {
    if (!open) return;
    void begin();
    return cancel;
  }, [open, begin, cancel]);

  useEffect(() => {
    if (state.phase !== 'signed_in') return;
    toast.success(t('navigraph.signIn.done'));
    onOpenChange(false);
  }, [state.phase, onOpenChange, t]);

  const failed = state.phase === 'denied' || state.phase === 'expired' || state.phase === 'error';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('navigraph.signIn.title')}</DialogTitle>
          <DialogDescription>{t('navigraph.signIn.description')}</DialogDescription>
        </DialogHeader>

        {state.phase === 'starting' && (
          <p className="text-muted-foreground flex items-center gap-2 py-6 text-sm">
            <Spinner />
            {t('navigraph.signIn.starting')}
          </p>
        )}

        {state.phase === 'waiting' && (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="border-border bg-background text-foreground w-40 shrink-0 rounded-lg border p-3">
              <QrCode value={state.codes.verificationUriComplete} className="h-full w-full" />
            </div>
            <div className="min-w-0 flex-1 space-y-3">
              <div className="space-y-1">
                <p className="xp-label">{t('navigraph.signIn.code')}</p>
                <p className="text-foreground font-mono text-2xl font-bold tracking-widest select-text">
                  {state.codes.userCode}
                </p>
              </div>
              <Button
                className="gap-2"
                onClick={() => window.appAPI.openExternal(state.codes.verificationUriComplete)}
              >
                <ExternalLink className="h-4 w-4" />
                <span className="truncate">{t('navigraph.signIn.openBrowser')}</span>
              </Button>
              <button
                type="button"
                className="text-info block max-w-full text-left font-mono text-xs break-all hover:underline"
                onClick={() => window.appAPI.openExternal(state.codes.verificationUriComplete)}
              >
                {state.codes.verificationUriComplete}
              </button>
              <p className="text-muted-foreground text-xs">
                {t('navigraph.signIn.manual', {
                  url: state.codes.verificationUri.replace(/^https:\/\//, ''),
                })}
              </p>
            </div>
          </div>
        )}

        {failed && (
          <p className="text-destructive flex items-start gap-2 py-4 text-sm">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {t(`navigraph.signIn.${state.phase}`)}
          </p>
        )}

        <DialogFooter className="items-center sm:justify-between">
          <p className="text-muted-foreground flex min-w-0 items-center gap-2 text-xs">
            {state.phase === 'waiting' && (
              <>
                <Spinner />
                <span className="truncate">{t('navigraph.signIn.waiting')}</span>
              </>
            )}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            {failed && (
              <Button onClick={() => void begin()}>{t('navigraph.signIn.tryAgain')}</Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
