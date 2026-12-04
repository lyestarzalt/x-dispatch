import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, X } from 'lucide-react';
import { motion } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { quickFade } from '@/lib/motionPresets';
import { cn } from '@/lib/utils/helpers';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { trackEvent } from '@/queries';

interface AirportSearchProps {
  airports: Airport[];
  onSelectAirport: (airport: Airport) => void;
}

/**
 * The airport search box in the toolbar. Its state is its own, so a keystroke re-renders the
 * box and its result list, not the toolbar around it.
 */
function AirportSearch({ airports, onSelectAirport }: AirportSearchProps) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [showResults, setShowResults] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Uppercase once per airport list, not once per airport per keystroke —
  // the list holds tens of thousands of entries.
  const searchIndex = useMemo(
    () =>
      airports.map((airport) => ({
        airport,
        icao: airport.icao.toUpperCase(),
        name: airport.name.toUpperCase(),
      })),
    [airports]
  );

  const filteredAirports = useMemo(() => {
    const query = searchQuery.trim().toUpperCase();
    if (query.length < 2) return [];

    const matches = searchIndex.filter((e) => e.icao.includes(query) || e.name.includes(query));

    matches.sort((a, b) => {
      if (a.icao === query && b.icao !== query) return -1;
      if (b.icao === query && a.icao !== query) return 1;

      const aStartsWith = a.icao.startsWith(query);
      const bStartsWith = b.icao.startsWith(query);
      if (aStartsWith && !bStartsWith) return -1;
      if (bStartsWith && !aStartsWith) return 1;

      const aIcaoContains = a.icao.includes(query);
      const bIcaoContains = b.icao.includes(query);
      if (aIcaoContains && !bIcaoContains) return -1;
      if (bIcaoContains && !aIcaoContains) return 1;

      return 0;
    });

    return matches.slice(0, 8).map((e) => e.airport);
  }, [searchIndex, searchQuery]);

  // Each search is reported once: when a result is picked, or when it is left by
  // clicking away, Escape or the clear button (found: false = a search that failed).
  const searchPendingRef = useRef(false);
  const searchFoundRef = useRef(false);
  useEffect(() => {
    searchFoundRef.current = filteredAirports.length > 0;
  }, [filteredAirports]);
  const reportSearch = useCallback((picked: boolean) => {
    if (!searchPendingRef.current) return;
    searchPendingRef.current = false;
    trackEvent('search_used', { found: picked || searchFoundRef.current, picked });
  }, []);

  const handleSearch = useCallback((query: string) => {
    setSearchQuery(query);
    setSelectedIndex(0);
    setShowResults(query.trim().length >= 2);
    searchPendingRef.current = query.trim().length >= 2;
  }, []);

  const handleSelect = useCallback(
    (airport: Airport) => {
      reportSearch(true);
      setShowResults(false);
      setSearchQuery('');
      onSelectAirport(airport);
      inputRef.current?.blur();
    },
    [onSelectAirport, reportSearch]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (showResults && e.key === 'Escape') {
        reportSearch(false);
        setShowResults(false);
        inputRef.current?.blur();
        return;
      }
      if (!showResults || filteredAirports.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => (i + 1) % filteredAirports.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => (i - 1 + filteredAirports.length) % filteredAirports.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const selected = filteredAirports[selectedIndex];
        if (selected) handleSelect(selected);
      }
    },
    [showResults, filteredAirports, selectedIndex, handleSelect, reportSearch]
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        reportSearch(false);
        setShowResults(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [reportSearch]);

  // Ctrl+F / Cmd+F focuses the search input
  useEffect(() => {
    return window.appAPI.onFocusSearch(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, []);

  return (
    <div ref={containerRef} className="relative min-w-0 flex-1 sm:max-w-72">
      <Input
        ref={inputRef}
        type="text"
        placeholder={t('toolbar.searchPlaceholder')}
        aria-label={t('toolbar.searchPlaceholder')}
        value={searchQuery}
        onChange={(e) => handleSearch(e.target.value)}
        onFocus={() => filteredAirports.length > 0 && setShowResults(true)}
        onKeyDown={handleKeyDown}
        className="border-border/60 bg-secondary/60 h-8 rounded-md px-2"
        endIcon={
          searchQuery ? (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => {
                reportSearch(false);
                setSearchQuery('');
                setShowResults(false);
              }}
              aria-label={t('toolbar.clearSearch')}
            >
              <X />
            </Button>
          ) : (
            <Search />
          )
        }
      />

      {showResults && filteredAirports.length === 0 && (
        <div className="border-border bg-popover text-muted-foreground absolute top-full right-0 left-0 z-50 mt-1 rounded-lg border px-3 py-2 text-sm">
          {t('common.noResults')}
        </div>
      )}

      {showResults && filteredAirports.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -4, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={quickFade}
          className="border-border bg-popover absolute top-full left-0 z-50 mt-1 w-full min-w-56 overflow-hidden rounded-lg border"
        >
          {filteredAirports.map((airport, index) => (
            <Button
              key={airport.icao}
              data-testid="search-result"
              variant="ghost"
              onClick={() => handleSelect(airport)}
              className={cn(
                'flex h-auto w-full justify-start gap-3 rounded-none px-3 py-2',
                index === selectedIndex ? 'bg-accent' : 'hover:bg-accent/50'
              )}
            >
              <span className="text-primary w-16 shrink-0 font-mono font-semibold">
                {airport.icao}
              </span>
              <span className="truncate">{airport.name}</span>
            </Button>
          ))}
        </motion.div>
      )}
    </div>
  );
}

export default memo(AirportSearch);
