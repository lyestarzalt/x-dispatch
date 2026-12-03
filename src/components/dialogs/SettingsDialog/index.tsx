import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bot,
  Boxes,
  CloudDownload,
  Database,
  GalleryHorizontal,
  Info,
  LifeBuoy,
  Monitor,
  Palette,
  PlaneLanding,
  Rocket,
  Ruler,
  ScrollText,
  Star,
  Tablet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { SectionErrorBoundary } from '@/components/SectionErrorBoundary';
import { XPlaneMark } from '@/components/icons/XPlaneMark';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAppVersion } from '@/hooks/useAppVersion';
import { cn } from '@/lib/utils/helpers';
import { trackEvent, useTrackFeatureOpened } from '@/queries';
import { useAppStore } from '@/stores/appStore';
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
  SimbriefSection,
  SupportSection,
  TabletAccessSection,
  UnitsSection,
  XPlaneSection,
} from './sections';

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

type TabId =
  | 'launcher'
  | 'xplane'
  | 'data'
  | 'appearance'
  | 'flight-strip'
  | 'units'
  | 'graphics'
  | 'flights'
  | 'airports'
  | 'simbrief'
  | 'companion-apps'
  | 'tablet'
  | 'assistant'
  | 'logs'
  | 'support'
  | 'about';

interface TabConfig {
  id: TabId;
  icon: LucideIcon;
  labelKey: string;
}

const TABS: TabConfig[] = [
  { id: 'xplane', icon: XPlaneMark, labelKey: 'settings.tabs.xplane' },
  { id: 'launcher', icon: Rocket, labelKey: 'settings.tabs.launcher' },
  { id: 'data', icon: Database, labelKey: 'settings.tabs.data' },
  { id: 'appearance', icon: Palette, labelKey: 'settings.tabs.appearance' },
  { id: 'flight-strip', icon: GalleryHorizontal, labelKey: 'settings.tabs.flightStrip' },
  { id: 'units', icon: Ruler, labelKey: 'settings.tabs.units' },
  { id: 'graphics', icon: Monitor, labelKey: 'settings.tabs.graphics' },
  { id: 'flights', icon: PlaneLanding, labelKey: 'settings.tabs.flights' },
  { id: 'airports', icon: Star, labelKey: 'settings.tabs.airports' },
  { id: 'simbrief', icon: CloudDownload, labelKey: 'settings.tabs.simbrief' },
  { id: 'companion-apps', icon: Boxes, labelKey: 'settings.tabs.companionApps' },
  { id: 'tablet', icon: Tablet, labelKey: 'settings.tabs.tablet' },
  { id: 'assistant', icon: Bot, labelKey: 'settings.tabs.assistant' },
  { id: 'logs', icon: ScrollText, labelKey: 'settings.tabs.logs' },
  { id: 'support', icon: LifeBuoy, labelKey: 'settings.tabs.support' },
  { id: 'about', icon: Info, labelKey: 'settings.tabs.about' },
];

export default function SettingsDialog({ open, onClose }: SettingsDialogProps) {
  useTrackFeatureOpened('settings', open);
  const { t } = useTranslation();
  const { data: version } = useAppVersion();
  const [activeTab, setActiveTab] = useState<TabId>('xplane');

  // The native menu can ask for a specific tab (Check for Updates opens About).
  useEffect(
    () =>
      useAppStore.subscribe(
        (s) => s.pendingSettingsTab,
        (tab) => {
          if (!tab) return;
          setActiveTab(tab);
          useAppStore.getState().clearPendingSettingsTab();
        },
        { fireImmediately: true }
      ),
    []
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
      <DialogContent className="h-[85vh] max-w-4xl grid-rows-[minmax(0,1fr)] gap-0 overflow-hidden p-0">
        <Tabs value={activeTab} onValueChange={handleTabChange} className="flex h-full min-h-0">
          {/* Sidebar Navigation */}
          <div className="bg-muted/30 flex w-56 shrink-0 flex-col border-r max-sm:w-40">
            <div className="shrink-0 p-4">
              <DialogHeader>
                <DialogTitle className="text-base font-semibold">{t('settings.title')}</DialogTitle>
                <DialogDescription className="text-sm">{t('settings.subtitle')}</DialogDescription>
              </DialogHeader>
            </div>

            <Separator />

            <nav className="min-h-0 flex-1 overflow-y-auto p-2">
              <TabsList className="flex h-auto w-full flex-col gap-1 bg-transparent p-0">
                {TABS.map(({ id, icon: Icon, labelKey }) => (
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
                    <span className="min-w-0 truncate">
                      {labelKey.startsWith('settings.') ? t(labelKey) : labelKey}
                    </span>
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
          <div className="relative min-h-0 min-w-0 flex-1">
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
