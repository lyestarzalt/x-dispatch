import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { SceneryEntry } from '@/lib/addonManager/core/types';
import { libraryIdentifiers } from '@/lib/addonManager/scenery/libraryList';
import { cn } from '@/lib/utils/helpers';

interface LibraryListDialogProps {
  open: boolean;
  entries: SceneryEntry[];
  onClose: () => void;
}

/** Every library name installed scenery provides, with the packs behind each. */
export function LibraryListDialog({ open, entries, onClose }: LibraryListDialogProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const identifiers = useMemo(() => (open ? libraryIdentifiers(entries) : []), [open, entries]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return identifiers;
    return identifiers.filter(
      (item) =>
        item.identifier.toLowerCase().includes(q) ||
        item.packs.some((pack) => pack.folderName.toLowerCase().includes(q))
    );
  }, [identifiers, query]);

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('addonManager.scenery.libraryList.title')}</DialogTitle>
          <DialogDescription>{t('addonManager.scenery.libraryList.description')}</DialogDescription>
        </DialogHeader>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('addonManager.scenery.libraryList.search')}
          className="h-8 text-sm"
          startIcon={<Search />}
        />
        {shown.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {t(
              identifiers.length === 0
                ? 'addonManager.scenery.libraryList.none'
                : 'common.noResults'
            )}
          </p>
        ) : (
          <ul className="max-h-[400px] space-y-2 overflow-y-auto pr-1">
            {shown.map((item) => (
              <li key={item.identifier} className="rounded-lg border p-3">
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 truncate font-mono text-sm" title={item.identifier}>
                    {item.identifier}
                  </p>
                  {item.allOff && (
                    <Badge variant="warning" className="shrink-0 text-xs">
                      {t('addonManager.scenery.libraryList.allOff')}
                    </Badge>
                  )}
                </div>
                <ul className="mt-1 space-y-0.5">
                  {item.packs.map((pack) => (
                    <li
                      key={pack.folderName}
                      className={cn(
                        'truncate font-mono text-xs',
                        pack.enabled ? 'text-muted-foreground' : 'text-muted-foreground/50'
                      )}
                      title={pack.folderName}
                    >
                      {pack.folderName}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
