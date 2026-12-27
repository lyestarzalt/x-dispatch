import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, X } from 'lucide-react';
import { SectionErrorBoundary } from '@/components/SectionErrorBoundary';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAppVersion } from '@/hooks/useAppVersion';
import { searchDocuments } from '@/lib/search/textSearch';
import { cn } from '@/lib/utils/helpers';
import { trackEvent, useTrackFeatureOpened } from '@/queries';
import { useAppStore } from '@/stores/appStore';
import { SettingsSearchResults, settingsResultId } from './SettingsSearchResults';
import { revealSetting } from './revealSetting';
import { type SettingsSearchEntry, isPageEntry, prepareSettingsSearch } from './searchIndex';
import {
  AboutSection,
  AirportsSection,
  AppearanceSection,
  AssistantSection,
  CompanionAppsSection,
  FlightStripSection,
  FlightsSection,
  GraphicsSection,
  LauncherSection,
  LogsSection,
  NavigationDataSection,
  PlannerSection,
  SimbriefSection,
  SupportSection,
  TabletAccessSection,
  UnitsSection,
  XPlaneSection,
} from './sections';
import { SETTINGS_TABS, type TabId } from './tabs';

/** Results shown for one search; the list scrolls. */
const MAX_RESULTS = 30;
/** A page that loads its data draws its rows late: how often and how long to look for one. */
const REVEAL_RETRY_MS = 100;
const REVEAL_TRIES = 15;

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

export default function SettingsDialog({ open, onClose }: SettingsDialogProps) {
  useTrackFeatureOpened('settings', open);
  const { t, i18n } = useTranslation();
  const { data: version } = useAppVersion();
  const [activeTab, setActiveTab] = useState<TabId>('xplane');

  const [query, setQuery] = useState('');
  const [activeResult, setActiveResult] = useState(0);
  /** The row to bring into view once its page is drawn; a new object asks again. */
  const [reveal, setReveal] = useState<{ title: string } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const resultsId = useId();

  const documents = useMemo(
    () =>
      prepareSettingsSearch(t, i18n.language.startsWith('en') ? undefined : i18n.getFixedT('en')),
    [t, i18n]
  );
  const searching = query.trim().length > 0;
  const results = useMemo(
    () => (searching ? searchDocuments(documents, query, MAX_RESULTS) : []),
    [documents, query, searching]
  );

  const handleQueryChange = (value: string) => {
    setQuery(value);
    setActiveResult(0);
  };

  const handlePick = (entry: SettingsSearchEntry) => {
    setActiveTab(entry.tab);
    trackEvent('settings_tab_opened', { tab: entry.tab });
    setQuery('');
    setActiveResult(0);
    if (!isPageEntry(entry)) setReveal({ title: t(entry.title) });
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent) => {
    if (!searching || results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveResult((i) => (i + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveResult((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const entry = results[activeResult];
      if (entry) handlePick(entry);
    }
  };

  useEffect(() => {
    if (!reveal) return;
    let tries = 0;
    let timer = window.setTimeout(function attempt() {
      const root = contentRef.current;
      if (root && revealSetting(root, reveal.title)) return;
      if (++tries < REVEAL_TRIES) timer = window.setTimeout(attempt, REVEAL_RETRY_MS);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [reveal]);

  // Find (Cmd/Ctrl+F) goes to this search while Settings is open.
  useEffect(() => {
    if (!open) return;
    return window.appAPI.onFocusSearch(() => {
      searchRef.current?.focus();
      searchRef.current?.select();
    });
  }, [open]);

  // Closing leaves no half-typed search behind.
  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  // The native menu can ask for a specific tab (Check for Updates opens About), and the
  // command palette for a row of it.
  useEffect(
    () =>
      useAppStore.subscribe(
        (s) => s.pendingSettingsTab,
        (tab) => {
          if (!tab) return;
          const title = useAppStore.getState().pendingSettingsTitle;
          setActiveTab(tab);
          setQuery('');
          if (title) setReveal({ title: i18n.t(title) });
          useAppStore.getState().clearPendingSettingsTab();
        },
        { fireImmediately: true }
      ),
    [i18n]
  );

  const handleTabChange = (value: string) => {
    setActiveTab(value as TabId);
    trackEvent('settings_tab_opened', { tab: value as TabId });
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      {/* The one row is capped at the dialog's height: an auto row grows with the tab list
          once a larger font or zoom makes it taller than the dialog, and then nothing inside
          scrolls (GitHub #355). */}
      <DialogContent
        className="h-[85vh] max-w-4xl grid-rows-[minmax(0,1fr)] gap-0 overflow-hidden p-0"
        // Escape empties the search first; a second press closes Settings.
        onEscapeKeyDown={(e) => {
          if (!query) return;
          e.preventDefault();
          handleQueryChange('');
        }}
        // On a tablet the search field must not raise the keyboard the moment Settings opens.
        onOpenAutoFocus={(e) => {
          if (window.appAPI.isRemoteClient) e.preventDefault();
        }}
      >
        <Tabs value={activeTab} onValueChange={handleTabChange} className="flex h-full min-h-0">
          {/* Sidebar Navigation */}
          <div className="bg-muted/30 flex w-56 shrink-0 flex-col border-r max-sm:w-40">
            <div className="shrink-0 p-4">
              <DialogHeader>
                <DialogTitle className="text-base font-semibold">{t('settings.title')}</DialogTitle>
                <DialogDescription className="text-sm">{t('settings.subtitle')}</DialogDescription>
              </DialogHeader>
              <Input
                ref={searchRef}
                type="text"
                role="combobox"
                aria-expanded={searching}
                aria-controls={searching ? resultsId : undefined}
                aria-activedescendant={
                  searching && results.length > 0
                    ? settingsResultId(resultsId, activeResult)
                    : undefined
                }
                aria-autocomplete="list"
                aria-label={t('settings.searchPlaceholder')}
                placeholder={t('settings.searchPlaceholder')}
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                autoComplete="off"
                spellCheck={false}
                className="border-border/60 bg-secondary/60 mt-3 h-8 rounded-md px-2"
                startIcon={<Search />}
                endIcon={
                  query ? (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => {
                        handleQueryChange('');
                        searchRef.current?.focus();
                      }}
                      aria-label={t('toolbar.clearSearch')}
                    >
                      <X />
                    </Button>
                  ) : undefined
                }
              />
            </div>

            <Separator />

            <nav className="min-h-0 flex-1 overflow-y-auto p-2">
              {searching ? (
                <SettingsSearchResults
                  id={resultsId}
                  results={results}
                  query={query}
                  activeIndex={activeResult}
                  onActiveIndexChange={setActiveResult}
                  onPick={handlePick}
                />
              ) : null}
              <TabsList
                className={cn(
                  'flex h-auto w-full flex-col gap-1 bg-transparent p-0',
                  searching && 'hidden'
                )}
              >
                {SETTINGS_TABS.map(({ id, icon: Icon, labelKey }) => (
                  <TabsTrigger
                    key={id}
                    value={id}
                    className={cn(
                      'w-full min-w-0 justify-start gap-3 px-3 py-2 text-sm font-medium',
                      'data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=active]:shadow-none',
                      'hover:bg-accent/50 transition-colors'
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 truncate">{t(labelKey)}</span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </nav>

            {/* Version Footer */}
            <div className="shrink-0 border-t p-4">
              <p className="text-muted-foreground font-mono text-sm">{version && `v${version}`}</p>
            </div>
          </div>

          {/* Content Area */}
          <div ref={contentRef} className="relative min-h-0 min-w-0 flex-1">
            <TabsContent
              value="xplane"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="X-Plane Settings">
                  <XPlaneSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="launcher"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="Flight Setup Settings">
                  <LauncherSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="data"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="Navigation Data">
                  <NavigationDataSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="appearance"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="Appearance">
                  <AppearanceSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="flight-strip"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="FlightStrip">
                  <FlightStripSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="units"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="Units">
                  <UnitsSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="graphics"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="Graphics">
                  <GraphicsSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="flights"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="Flights">
                  <FlightsSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="planner"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="Flight planner">
                  <PlannerSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="airports"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="Airports">
                  <AirportsSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="simbrief"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="SimBrief">
                  <SimbriefSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="companion-apps"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="Companion Apps">
                  <CompanionAppsSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="tablet"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="Tablet Access">
                  <TabletAccessSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="assistant"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="AI Assistants">
                  <AssistantSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="logs"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="Logs">
                  <LogsSection active={activeTab === 'logs'} />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="support"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="Support">
                  <SupportSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>

            <TabsContent
              value="about"
              className="absolute inset-0 mt-0 overflow-y-auto data-[state=inactive]:hidden"
            >
              <div className="p-6">
                <SectionErrorBoundary name="About">
                  <AboutSection />
                </SectionErrorBoundary>
              </div>
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
