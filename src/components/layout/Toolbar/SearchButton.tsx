import { memo, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import { AcceleratorKeys } from '@/components/AcceleratorKeys';
import { Button } from '@/components/ui/button';
import { PALETTE_PREFIXES } from '@/lib/commandPalette/query';
import { COMMAND_PALETTE_ACCELERATOR } from '@/lib/nativeShell/appMenu';
import { useAppStore } from '@/stores/appStore';

/**
 * The toolbar's search box. It is a button drawn as a field: a click opens
 * the quick search, where airports, actions and settings are found.
 */
function SearchButton() {
  const { t } = useTranslation();
  const openCommandPalette = useAppStore((s) => s.openCommandPalette);

  // Find Airport (Cmd/Ctrl+F) opens the search on airports. Settings has its own search.
  useEffect(() => {
    return window.appAPI.onFocusSearch(() => {
      const app = useAppStore.getState();
      if (!app.showSettings) app.openCommandPalette(PALETTE_PREFIXES.airports);
    });
  }, []);

  return (
    <Button
      variant="outline"
      data-testid="search-open"
      onClick={() => openCommandPalette()}
      className="border-border/60 bg-secondary/60 text-muted-foreground h-8 min-w-0 flex-1 justify-start gap-2 rounded-md px-2 font-normal sm:max-w-88"
    >
      <Search className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate text-left">{t('commandPalette.placeholder')}</span>
      {window.appAPI.isRemoteClient ? null : (
        <AcceleratorKeys accelerator={COMMAND_PALETTE_ACCELERATOR} />
      )}
    </Button>
  );
}

export default memo(SearchButton);
