import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { OrderProposal } from '@/lib/addonManager/scenery/proposals';

interface OrderProposalsDialogProps {
  open: boolean;
  proposals: OrderProposal[];
  /** Moves already taken wait for "Save order" in the list. */
  staged: boolean;
  onAccept: (proposal: OrderProposal) => void;
  onSortAll: () => void;
  onClose: () => void;
}

/** The packs that sit in the wrong place, each with the move that puts it right. */
export function OrderProposalsDialog({
  open,
  proposals,
  staged,
  onAccept,
  onSortAll,
  onClose,
}: OrderProposalsDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('addonManager.scenery.proposals.title')}</DialogTitle>
          <DialogDescription>{t('addonManager.scenery.proposals.description')}</DialogDescription>
        </DialogHeader>

        {proposals.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {t('addonManager.scenery.proposals.none')}
          </p>
        ) : (
          <ul className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
            {proposals.map((proposal) => (
              <li
                key={`${proposal.folderName}:${proposal.reason}:${proposal.to}`}
                className="flex items-center gap-3 rounded-lg border p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-sm" title={proposal.folderName}>
                    {proposal.folderName}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {t(`addonManager.scenery.proposals.reason.${proposal.reason}`, {
                      above: proposal.above ?? '',
                    })}
                  </p>
                  <p className="text-muted-foreground font-mono text-xs">
                    {t('addonManager.scenery.proposals.position', {
                      from: proposal.from + 1,
                      to: proposal.to + 1,
                    })}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => onAccept(proposal)}
                >
                  {t('addonManager.scenery.proposals.accept')}
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center justify-between gap-4">
          <p className="text-muted-foreground min-w-0 text-xs">
            {staged ? t('addonManager.scenery.proposals.staged') : null}
          </p>
          <div className="flex shrink-0 gap-2">
            {proposals.length > 0 && (
              <Button variant="outline" size="sm" onClick={onSortAll}>
                {t('addonManager.scenery.proposals.sortAll')}
              </Button>
            )}
            <Button size="sm" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
