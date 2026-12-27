import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FolderOpen, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useAllLiveries } from '@/queries/useAddonManager';

/** Rows drawn at once; a wider result asks for a narrower search. */
const MAX_ROWS = 200;

interface LiverySearchDialogProps {
  open: boolean;
  onClose: () => void;
  /** Opens a livery's folder, given its path under `Aircraft`. */
  onOpenFolder: (relativePath: string) => void;
}

/** One search over the liveries of every aircraft. */
export function LiverySearchDialog({ open, onClose, onOpenFolder }: LiverySearchDialogProps) {
  const { t } = useTranslation();
  const { data: liveries = [], isLoading } = useAllLiveries(open);
  const [query, setQuery] = useState('');
  const matches = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return liveries;
    return liveries.filter((livery) => {
      const text = `${livery.displayName} ${livery.aircraftName}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [liveries, query]);
  const shown = matches.slice(0, MAX_ROWS);

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('addonManager.liverySearch.title')}</DialogTitle>
          <DialogDescription>
            {t('addonManager.liverySearch.description', { count: liveries.length })}
          </DialogDescription>
        </DialogHeader>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('addonManager.liverySearch.search')}
          className="h-8 text-sm"
          startIcon={<Search />}
          autoFocus
        />
        {isLoading ? (
          <div className="flex justify-center py-8">
            <Spinner className="text-primary size-6" />
          </div>
        ) : shown.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('common.noResults')}</p>
        ) : (
          <ul className="max-h-[400px] space-y-1 overflow-y-auto pr-1">
            {shown.map((livery) => (
              <li
                key={`${livery.aircraftFolder}/${livery.folderName}`}
                className="hover:bg-accent flex items-center gap-3 rounded-md px-2 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm" title={livery.displayName}>
                    {livery.displayName}
                  </p>
                  <p
                    className="text-muted-foreground truncate font-mono text-xs"
                    title={livery.aircraftFolder}
                  >
                    {livery.aircraftName}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="shrink-0"
                  onClick={() =>
                    onOpenFolder(`${livery.aircraftFolder}/liveries/${livery.folderName}`)
                  }
                  tooltip={t('addonManager.sceneryEntry.openFolder')}
                  aria-label={t('addonManager.sceneryEntry.openFolder')}
                >
                  <FolderOpen className="text-muted-foreground h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {matches.length > MAX_ROWS && (
          <p className="text-muted-foreground text-xs">
            {t('addonManager.liverySearch.more', { count: matches.length - MAX_ROWS })}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
