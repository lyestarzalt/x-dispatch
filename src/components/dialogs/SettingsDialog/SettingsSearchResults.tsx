import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { HighlightedText } from '@/components/HighlightedText';
import { cn } from '@/lib/utils/helpers';
import { type SettingsSearchEntry, isPageEntry } from './searchIndex';
import { settingsTab } from './tabs';

interface SettingsSearchResultsProps {
  id: string;
  results: readonly SettingsSearchEntry[];
  query: string;
  /** The result the arrow keys are on. */
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onPick: (entry: SettingsSearchEntry) => void;
}

/** DOM id of one result, for the search field's `aria-activedescendant`. */
export function settingsResultId(listId: string, index: number): string {
  return `${listId}-${index}`;
}

/**
 * What the settings search found, in place of the tab list: each row with the
 * typed words picked out and the page it is on.
 */
export function SettingsSearchResults({
  id,
  results,
  query,
  activeIndex,
  onActiveIndexChange,
  onPick,
}: SettingsSearchResultsProps) {
  const { t } = useTranslation();
  const listRef = useRef<HTMLUListElement>(null);

  // The arrow keys can move past what is in view.
  useEffect(() => {
    listRef.current?.children[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (results.length === 0) {
    return (
      <p id={id} role="status" className="text-muted-foreground px-3 py-2 text-sm">
        {t('common.noResults')}
      </p>
    );
  }

  return (
    <ul ref={listRef} id={id} role="listbox" className="flex flex-col gap-1">
      {results.map((entry, index) => {
        const { icon: Icon, labelKey } = settingsTab(entry.tab);
        const active = index === activeIndex;
        return (
          <li
            key={entry.title}
            id={settingsResultId(id, index)}
            role="option"
            aria-selected={active}
            // The field keeps the focus, so the arrow keys go on working after a click.
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => !active && onActiveIndexChange(index)}
            onClick={() => onPick(entry)}
            className={cn(
              'flex w-full min-w-0 cursor-default items-center gap-3 rounded-md px-3 py-1.5 text-sm transition-colors',
              active && 'bg-primary/10'
            )}
          >
            <Icon
              className={cn('h-4 w-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground')}
            />
            <span className="flex min-w-0 flex-col">
              <HighlightedText
                text={t(entry.title)}
                query={query}
                className="truncate font-medium"
              />
              {isPageEntry(entry) ? null : (
                <span className="text-muted-foreground truncate text-xs">{t(labelKey)}</span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
