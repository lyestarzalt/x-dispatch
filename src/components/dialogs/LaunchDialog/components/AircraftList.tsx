import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Folder, History, Plane, Search, Star } from 'lucide-react';
import { motion } from 'motion/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { quickFade } from '@/lib/motionPresets';
import {
  aircraftCopyLabels,
  aircraftStudio,
  aircraftVersionLabel,
} from '@/lib/utils/aircraftStudio';
import { cn } from '@/lib/utils/helpers';
import { useAircraftImage } from '@/queries';
import { useLaunchStore } from '@/stores/launchStore';
import type { Aircraft } from '@/types/aircraft';
import {
  type AircraftType,
  type EngineType,
  getAircraftType,
  getCategory,
  getEngineType,
  isForOlderXPlane,
} from '../types';

interface AircraftListProps {
  aircraftList: Aircraft[];
  isScanning: boolean;
}

// Individual list item - uses TanStack Query for image loading
function AircraftListItem({
  aircraft,
  isSelected,
  isFavorite,
  copyLabel,
  onSelect,
  onToggleFavorite,
}: {
  aircraft: Aircraft;
  isSelected: boolean;
  isFavorite: boolean;
  /** Another aircraft has the same name: what tells them apart (folder or file). */
  copyLabel: string | undefined;
  onSelect: () => void;
  onToggleFavorite: () => void;
}) {
  const { t } = useTranslation();
  const { data: imageUrl } = useAircraftImage(aircraft.previewImage);

  return (
    <div
      data-testid="aircraft-card"
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      title={[
        [aircraft.name, aircraft.studio.trim(), aircraft.author.trim()].filter(Boolean).join(', '),
        aircraft.path,
      ].join('\n')}
      className={cn(
        'group focus-visible:ring-primary relative flex w-full items-center gap-2.5 rounded-lg p-2 text-left transition-all focus-visible:ring-2 focus-visible:outline-none',
        isSelected ? 'bg-primary/10' : 'bg-secondary hover:bg-accent'
      )}
    >
      {isSelected && (
        <motion.div
          initial={{ opacity: 0, scale: 1.015 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={quickFade}
          className="ring-primary pointer-events-none absolute inset-0 rounded-lg ring-2"
        />
      )}
      {/* Aircraft Thumbnail */}
      <div className="bg-muted relative h-14 w-20 flex-shrink-0 overflow-hidden rounded-lg">
        {imageUrl ? (
          <motion.img
            src={imageUrl}
            alt={aircraft.name}
            className="h-full w-full object-contain"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={quickFade}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Plane className="text-muted-foreground/20 h-5 w-5" />
          </div>
        )}
      </div>

      {/* Aircraft Info */}
      <div className="min-w-0 flex-1">
        <div
          className={cn(
            'truncate text-sm font-medium',
            isSelected ? 'text-primary' : 'text-foreground'
          )}
        >
          {aircraft.name}
        </div>
        <div className="text-muted-foreground truncate text-sm">
          {aircraft.manufacturer}
          {aircraftStudio(aircraft) && (
            <span className="text-foreground/70">, {aircraftStudio(aircraft)}</span>
          )}
          {aircraftVersionLabel(aircraft) && (
            <span className="text-muted-foreground/70">, {aircraftVersionLabel(aircraft)}</span>
          )}
        </div>
        {/* Type, the X-Plane the .acf was saved for, and what tells same-named copies apart */}
        {(aircraft.icao || aircraft.xplaneVersion || copyLabel) && (
          <div className="mt-1 flex min-w-0 items-center gap-1.5">
            {aircraft.icao && (
              <Badge variant="secondary" className="text-2xs shrink-0 px-1.5 py-0 font-mono">
                {aircraft.icao}
              </Badge>
            )}
            {aircraft.xplaneVersion && (
              <Badge
                variant="outline"
                className="text-2xs shrink-0 px-1.5 py-0 font-mono"
                title={t('launcher.xplaneVersionTitle', { version: aircraft.xplaneVersion })}
              >
                {t('launcher.xplaneVersion', { version: aircraft.xplaneVersion })}
              </Badge>
            )}
            {copyLabel && (
              <span className="text-muted-foreground flex min-w-0 items-center gap-1 font-mono text-xs">
                <Folder className="h-3 w-3 shrink-0" />
                <span className="truncate">{copyLabel}</span>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Favorite Button */}
      <Button
        variant="ghost"
        size="icon-sm"
        className={cn(
          'shrink-0',
          isFavorite ? 'text-warning' : 'text-muted-foreground/50 hover:text-muted-foreground'
        )}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFavorite();
        }}
        aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
      >
        <Star className={cn('h-4 w-4', isFavorite && 'fill-current')} />
      </Button>
    </div>
  );
}

export function AircraftList({ aircraftList, isScanning }: AircraftListProps) {
  const { t } = useTranslation();

  // All state from Zustand (persisted)
  const searchQuery = useLaunchStore((s) => s.searchQuery);
  const setSearchQuery = useLaunchStore((s) => s.setSearchQuery);
  const filterCategory = useLaunchStore((s) => s.filterCategory);
  const setFilterCategory = useLaunchStore((s) => s.setFilterCategory);
  const filterManufacturer = useLaunchStore((s) => s.filterManufacturer);
  const setFilterManufacturer = useLaunchStore((s) => s.setFilterManufacturer);
  const filterAircraftType = useLaunchStore((s) => s.filterAircraftType);
  const setFilterAircraftType = useLaunchStore((s) => s.setFilterAircraftType);
  const filterEngineType = useLaunchStore((s) => s.filterEngineType);
  const setFilterEngineType = useLaunchStore((s) => s.setFilterEngineType);
  const showFavoritesOnly = useLaunchStore((s) => s.showFavoritesOnly);
  const setShowFavoritesOnly = useLaunchStore((s) => s.setShowFavoritesOnly);
  const hideOlderAircraft = useLaunchStore((s) => s.hideOlderAircraft);
  const setHideOlderAircraft = useLaunchStore((s) => s.setHideOlderAircraft);
  const selectedAircraft = useLaunchStore((s) => s.selectedAircraft);
  const favorites = useLaunchStore((s) => s.favorites);
  const selectAircraft = useLaunchStore((s) => s.selectAircraft);
  const toggleFavorite = useLaunchStore((s) => s.toggleFavorite);

  // Over the whole hangar, so a copy stays marked when a filter hides its twin.
  const copyLabels = useMemo(() => aircraftCopyLabels(aircraftList), [aircraftList]);

  const manufacturers = useMemo(() => {
    const set = new Set(aircraftList.map((ac) => ac.manufacturer).filter(Boolean));
    return Array.from(set).sort();
  }, [aircraftList]);

  const categories = useMemo(() => {
    const set = new Set(aircraftList.map((ac) => getCategory(ac.path)));
    return Array.from(set).sort();
  }, [aircraftList]);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

  const olderLabel = hideOlderAircraft
    ? t('launcher.aircraft.showOlder')
    : t('launcher.aircraft.hideOlder');

  const filteredAircraft = useMemo(() => {
    let result = aircraftList;

    if (showFavoritesOnly) {
      result = result.filter((ac) => favoriteSet.has(ac.path));
    }

    if (hideOlderAircraft) {
      result = result.filter((ac) => !isForOlderXPlane(ac));
    }

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (ac) =>
          ac.name.toLowerCase().includes(q) ||
          ac.manufacturer.toLowerCase().includes(q) ||
          ac.icao.toLowerCase().includes(q) ||
          // Copies of one aircraft differ only by folder or file; the shared "Aircraft/"
          // prefix is left out so "air" still narrows the list.
          ac.path
            .replace(/^Aircraft[\\/]/, '')
            .toLowerCase()
            .includes(q)
      );
    }

    if (filterManufacturer !== 'all') {
      result = result.filter((ac) => ac.manufacturer === filterManufacturer);
    }

    if (filterCategory !== 'all') {
      result = result.filter((ac) => getCategory(ac.path) === filterCategory);
    }

    if (filterAircraftType !== 'all') {
      result = result.filter((ac) => getAircraftType(ac) === filterAircraftType);
    }

    if (filterEngineType !== 'all') {
      result = result.filter((ac) => getEngineType(ac) === filterEngineType);
    }

    return [...result].sort((a, b) => {
      const aFav = favoriteSet.has(a.path);
      const bFav = favoriteSet.has(b.path);
      if (aFav !== bFav) return aFav ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [
    aircraftList,
    searchQuery,
    filterManufacturer,
    filterCategory,
    filterAircraftType,
    filterEngineType,
    favoriteSet,
    showFavoritesOnly,
    hideOlderAircraft,
  ]);

  // Virtualized list: only visible rows mount, so a large hangar doesn't
  // render (and image-load) hundreds of cards at once. Radix ScrollArea keeps
  // the actual scroller in its viewport element.
  const scrollRootRef = useRef<HTMLDivElement>(null);
  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setScrollEl(
      scrollRootRef.current?.querySelector<HTMLElement>('[data-radix-scroll-area-viewport]') ?? null
    );
  }, []);

  // Only a first guess: the card is sized in rem, so rows are measured to follow the font size setting.
  const ROW_HEIGHT = 84;
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual returns a mutable instance by design; it re-renders via its own subscription
  const rowVirtualizer = useVirtualizer({
    count: filteredAircraft.length,
    getScrollElement: () => scrollEl,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  return (
    <div className="border-border/50 bg-card flex w-[320px] min-w-[280px] shrink-0 flex-col border-r lg:w-[360px]">
      {/* Section Header */}
      <div className="flex-shrink-0 px-3 py-3">
        <h3 className="xp-section-heading mb-0 border-0 pb-0">{t('launcher.aircraft.title')}</h3>
      </div>

      {/* Filters */}
      <div className="flex-shrink-0 space-y-2 p-2">
        {/* Search Row */}
        <div className="flex gap-2">
          <Input
            placeholder={t('launcher.aircraft.search')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 min-w-0 flex-1 text-sm"
            endIcon={<Search />}
          />
          <Button
            variant={showFavoritesOnly ? 'default' : 'outline'}
            size="sm"
            className="h-8 w-8 p-0"
            onClick={() => setShowFavoritesOnly(!showFavoritesOnly)}
            aria-label={
              showFavoritesOnly
                ? t('launcher.aircraft.showAll')
                : t('launcher.aircraft.showFavoritesOnly')
            }
            aria-pressed={showFavoritesOnly}
          >
            <Star className={cn('h-3.5 w-3.5', showFavoritesOnly && 'fill-current')} />
          </Button>
          <Button
            variant={hideOlderAircraft ? 'default' : 'outline'}
            size="sm"
            className="h-8 w-8 p-0"
            onClick={() => setHideOlderAircraft(!hideOlderAircraft)}
            aria-label={olderLabel}
            title={olderLabel}
            aria-pressed={hideOlderAircraft}
          >
            <History className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Filter Dropdowns - Row 1: Type & Engine */}
        <div className="flex gap-2">
          <Select
            value={filterAircraftType}
            onValueChange={(v) => setFilterAircraftType(v as AircraftType)}
          >
            <SelectTrigger className="bg-secondary h-8 min-w-0 flex-1 rounded-lg text-sm">
              <SelectValue placeholder={t('launcher.aircraft.allTypes')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('launcher.aircraft.allTypes')}</SelectItem>
              <SelectItem value="fixed-wing">{t('launcher.aircraft.fixedWing')}</SelectItem>
              <SelectItem value="helicopter">{t('launcher.aircraft.helicopter')}</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={filterEngineType}
            onValueChange={(v) => setFilterEngineType(v as EngineType)}
          >
            <SelectTrigger className="bg-secondary h-8 min-w-0 flex-1 rounded-lg text-sm">
              <SelectValue placeholder={t('launcher.aircraft.allEngines')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('launcher.aircraft.allEngines')}</SelectItem>
              <SelectItem value="jet">{t('launcher.aircraft.jet')}</SelectItem>
              <SelectItem value="prop">{t('launcher.aircraft.prop')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Filter Dropdowns - Row 2: Category & Manufacturer */}
        <div className="flex gap-2">
          <Select value={filterCategory} onValueChange={setFilterCategory}>
            <SelectTrigger className="bg-secondary h-8 min-w-0 flex-1 rounded-lg text-sm">
              <SelectValue placeholder={t('launcher.aircraft.allCategories')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('launcher.aircraft.allCategories')}</SelectItem>
              {categories.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {cat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filterManufacturer} onValueChange={setFilterManufacturer}>
            <SelectTrigger className="bg-secondary h-8 min-w-0 flex-1 rounded-lg text-sm">
              <SelectValue placeholder={t('launcher.aircraft.allManufacturers')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('launcher.aircraft.allManufacturers')}</SelectItem>
              {manufacturers.map((mfg) => (
                <SelectItem key={mfg} value={mfg}>
                  {mfg}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Count */}
        <div className="text-muted-foreground text-sm">
          {t('launcher.aircraft.count', { count: filteredAircraft.length })}
          {showFavoritesOnly &&
            `, ${t('launcher.aircraft.favorites', { count: favorites.length })}`}
        </div>
      </div>

      {/* Aircraft List */}
      <ScrollArea ref={scrollRootRef} className="flex-1">
        <div className="p-2">
          {isScanning ? (
            <div className="flex items-center justify-center py-12">
              <Spinner className="text-primary size-6" />
            </div>
          ) : filteredAircraft.length === 0 ? (
            <div className="text-muted-foreground py-12 text-center text-sm">
              {showFavoritesOnly
                ? t('launcher.aircraft.noFavorites')
                : t('launcher.aircraft.noAircraft')}
            </div>
          ) : (
            <div className="relative" style={{ height: rowVirtualizer.getTotalSize() }}>
              {rowVirtualizer.getVirtualItems().map((row) => {
                const ac = filteredAircraft[row.index]!;
                return (
                  <div
                    key={ac.path}
                    data-index={row.index}
                    ref={rowVirtualizer.measureElement}
                    className="absolute inset-x-0 top-0 pb-1"
                    style={{ transform: `translateY(${row.start}px)` }}
                  >
                    <AircraftListItem
                      aircraft={ac}
                      isSelected={selectedAircraft?.path === ac.path}
                      isFavorite={favoriteSet.has(ac.path)}
                      copyLabel={copyLabels.get(ac.path)}
                      onSelect={() => selectAircraft(ac)}
                      onToggleFavorite={() => toggleFavorite(ac.path)}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
