import { Suspense, lazy, memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BookOpen,
  ChevronDown,
  CloudDownload,
  Compass,
  FilePlus2,
  FileUp,
  Layers,
  MapPin,
  Package,
  Plane,
  Route,
  Settings,
} from 'lucide-react';
import { toast } from 'sonner';
import { isAirportFiltersActive } from '@/components/Map/hooks/useAirportFilters';
import type { WeatherRadarControls } from '@/components/Map/hooks/useWeatherRadar';
import { DesktopOnly } from '@/components/remote/DesktopOnly';
import { AppLogo } from '@/components/ui/AppLogo';
import { SimbriefLogo } from '@/components/ui/SimbriefLogo';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useIsRemoteClient } from '@/hooks/useIsRemoteClient';
import { cn } from '@/lib/utils/helpers';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { useNavDataCounts } from '@/queries';
import { useIvaoQuery } from '@/queries/useIvaoQuery';
import { useVatsimQuery } from '@/queries/useVatsimQuery';
import { useAppStore } from '@/stores/appStore';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { useMapStore } from '@/stores/mapStore';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import type { NavLayerVisibility } from '@/types/layers';
import AirportSearch from './AirportSearch';
import { ClockWidget } from './ClockWidget';
import { LayersPanel } from './LayersPanel';
import { PinOptionsPopover } from './PinOptionsPopover';
import { WeatherRadarPlayback } from './WeatherRadarPlayback';

// Read after the toolbar is on screen; mounted closed as before, once read.
const SimbriefDialog = lazy(() => import('@/components/dialogs/SimbriefDialog'));
const AddonManager = lazy(() =>
  import('@/components/dialogs/AddonManager').then((module) => ({ default: module.AddonManager }))
);

const toolbarButton = 'h-8 shrink-0 gap-1.5 rounded-md px-1.5 xl:px-2';
const toolbarLabel = 'hidden max-w-24 truncate xl:inline';
const toolbarSelection = 'bg-primary/10 text-primary';

interface ToolbarProps {
  airports: Airport[];
  onSelectAirport: (airport: Airport) => void;
  onToggleVatsim: () => void;
  onToggleIvao: () => void;
  onToggleWeatherRadar: () => void;
  weatherRadarControls: WeatherRadarControls;
  onNavToggle: (layer: keyof NavLayerVisibility) => void;
  onPinDrop: () => void;
  onPinDropAtCoordinates: (lat: number, lon: number) => void;
  onActivatePlanner: () => void;
}

function Toolbar({
  airports,
  onSelectAirport,
  onToggleVatsim,
  onToggleIvao,
  onToggleWeatherRadar,
  weatherRadarControls,
  onNavToggle,
  onPinDrop,
  onPinDropAtCoordinates,
  onActivatePlanner,
}: ToolbarProps) {
  const { t } = useTranslation();
  const addonManagerOpen = useAppStore((s) => s.showAddonManager);
  const openAddonManager = useAppStore((s) => s.openAddonManager);
  const closeAddonManager = useAppStore((s) => s.closeAddonManager);
  const isRemoteClient = useIsRemoteClient();

  // App store
  const hasStartPosition = useAppStore((s) => !!s.startPosition);
  const isCustomPin = useAppStore((s) => s.startPosition?.type === 'custom');
  // Opening the start modes on every drop shows that a pin can also start in the air or on a ship.
  // The same button removes a placed pin, which closes them instead.
  const [pinOptionsOpen, setPinOptionsOpen] = useState(false);
  const handlePinDrop = () => {
    onPinDrop();
    setPinOptionsOpen(!isCustomPin);
  };
  const setShowSettings = useAppStore((s) => s.setShowSettings);
  const setShowLaunchDialog = useAppStore((s) => s.setShowLaunchDialog);
  const openLogbook = useAppStore((s) => s.openLogbook);
  const logbookOpen = useAppStore((s) => s.logbook.open);

  // Map store
  const vatsimEnabled = useMapStore((s) => s.vatsimEnabled);
  const ivaoEnabled = useMapStore((s) => s.ivaoEnabled);
  const weatherRadarEnabled = useMapStore((s) => s.weatherRadarEnabled);
  const cloudLayerEnabled = useMapStore((s) => s.cloudLayerEnabled);
  const exploreOpen = usePlanBuilderStore((s) => s.explore !== null);
  const setExplore = usePlanBuilderStore((s) => s.setExplore);
  const openExplore = usePlanBuilderStore((s) => s.openExplore);
  const toggleExplore = () => (exploreOpen ? setExplore(null) : openExplore('routes'));
  const airportFilters = useMapStore((s) => s.airportFilters);
  const rangeRingsEnabled = useMapStore((s) => s.rangeRingsEnabled);
  const filtersActive = isAirportFiltersActive(airportFilters);

  // Flight plan store
  const fmsData = useFlightPlanStore((s) => s.fmsData);
  const simbriefData = useFlightPlanStore((s) => s.simbriefData);
  const simbriefOpen = useFlightPlanStore((s) => s.simbriefDialogOpen);
  const openPlanBuilder = usePlanBuilderStore((s) => s.open);
  const planBuilderOpen = usePlanBuilderStore((s) => s.isOpen);
  const openSimbriefPane = usePlanBuilderStore((s) => s.setSimbriefPane);
  const openSimbriefDialog = useFlightPlanStore((s) => s.openSimbriefDialog);
  const closeSimbriefDialog = useFlightPlanStore((s) => s.closeSimbriefDialog);

  // Queries
  const { data: vatsimData } = useVatsimQuery(vatsimEnabled);
  const vatsimPilotCount = vatsimData?.pilots?.length;
  const { data: ivaoData } = useIvaoQuery(ivaoEnabled);
  const ivaoPilotCount = ivaoData?.clients.pilots.length;

  const navDataCounts = useNavDataCounts();

  const totalNavItems = navDataCounts.navaids + navDataCounts.ils + navDataCounts.airspaces;

  const layersActive =
    filtersActive ||
    totalNavItems > 0 ||
    weatherRadarEnabled ||
    cloudLayerEnabled ||
    vatsimEnabled ||
    ivaoEnabled ||
    rangeRingsEnabled;

  return (
    <div className="border-border/70 bg-background relative flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-2 py-2 select-none sm:flex-nowrap sm:px-4">
      <ClockWidget />

      <AirportSearch airports={airports} onSelectAirport={onSelectAirport} />

      {weatherRadarEnabled && <WeatherRadarPlayback controls={weatherRadarControls} />}

      <div className="flex min-w-0 flex-[1_1_100%] items-center justify-between gap-1 sm:flex-[1_0_auto] sm:gap-2">
        <div className="flex items-center gap-0.5">
          {/* Addon Manager */}
          <DesktopOnly>
            <Button
              variant="ghost"
              onClick={() => openAddonManager()}
              className={cn(toolbarButton, addonManagerOpen && toolbarSelection)}
              tooltip={t('toolbar.tooltips.addons')}
            >
              <Package className="h-4 w-4" />
              <span className={toolbarLabel}>{t('toolbar.addons')}</span>
            </Button>
          </DesktopOnly>

          {/* Flight Plan dropdown */}
          <Tooltip>
            <DropdownMenu>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    aria-label={t('toolbar.flightPlan')}
                    className={cn(
                      toolbarButton,
                      (planBuilderOpen || fmsData || simbriefData) && toolbarSelection
                    )}
                  >
                    <FileUp className="h-4 w-4" />
                    <span className={toolbarLabel}>{t('toolbar.flightPlan')}</span>
                    <ChevronDown className="h-3 w-3" />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent>
                <p>{t('toolbar.tooltips.flightPlan')}</p>
              </TooltipContent>
              <DropdownMenuContent align="start" className="w-52">
                {/* Each group is captioned with its maker, small and muted so it reads as a
                    caption and never as a third thing to click. */}
                <DropdownMenuLabel className="text-muted-foreground flex items-center gap-1.5 pb-0.5 text-xs font-normal">
                  <AppLogo className="h-3.5 w-3.5" />
                  X-Dispatch
                </DropdownMenuLabel>
                <DropdownMenuItem
                  onClick={() => {
                    openPlanBuilder();
                    onActivatePlanner();
                  }}
                >
                  <Route className="mr-2 h-4 w-4" />
                  {t('toolbar.planFlight')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="pb-0.5">
                  <SimbriefLogo size="xs" className="h-3 opacity-70" />
                </DropdownMenuLabel>
                {/* Made from the plan, in the planner's SimBrief pane; the sign-in is on the PC. */}
                {!isRemoteClient && (
                  <DropdownMenuItem
                    onClick={() => {
                      openPlanBuilder();
                      onActivatePlanner();
                      openSimbriefPane(true);
                    }}
                  >
                    <FilePlus2 className="mr-2 h-4 w-4" />
                    {t('toolbar.simbriefNew')}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onClick={() => openSimbriefDialog()}
                  className={cn(simbriefData && 'text-info')}
                >
                  <CloudDownload className="mr-2 h-4 w-4" />
                  {t('toolbar.simbriefImport')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </Tooltip>

          {/* Explore button */}
          <Button
            variant="ghost"
            onClick={toggleExplore}
            className={cn(toolbarButton, exploreOpen && toolbarSelection)}
            tooltip={t('toolbar.tooltips.explore')}
          >
            <Compass className="h-4 w-4" />
            <span className={toolbarLabel}>{t('explore.title')}</span>
          </Button>

          {/* Logbook button */}
          <Button
            variant="ghost"
            onClick={() => openLogbook()}
            className={cn(toolbarButton, logbookOpen && toolbarSelection)}
            tooltip={t('toolbar.tooltips.logbook')}
          >
            <BookOpen className="h-4 w-4" />
            <span className={toolbarLabel}>{t('toolbar.logbook')}</span>
          </Button>
        </div>

        <div className="border-border/60 flex items-center gap-0.5 border-l pl-1 sm:gap-1 sm:pl-2">
          {/* Layers panel */}
          <Popover>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button
                    variant="ghost"
                    aria-label={t('toolbar.layers')}
                    className={cn(toolbarButton, layersActive && toolbarSelection)}
                  >
                    <Layers className="h-4 w-4" />
                    <span className={toolbarLabel}>{t('toolbar.layers')}</span>
                    <ChevronDown className="hidden h-3 w-3 xl:block" />
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent>
                <p>{t('toolbar.tooltips.layers')}</p>
              </TooltipContent>
            </Tooltip>
            <PopoverContent align="end" sideOffset={8} className="w-96 p-0">
              <LayersPanel
                navDataCounts={navDataCounts}
                onNavToggle={onNavToggle}
                onToggleWeatherRadar={onToggleWeatherRadar}
                onToggleVatsim={onToggleVatsim}
                onToggleIvao={onToggleIvao}
                vatsimPilotCount={vatsimPilotCount}
                ivaoPilotCount={ivaoPilotCount}
              />
            </PopoverContent>
          </Popover>

          {/* Pin Drop — split button: click = drop at center, chevron = coordinate input */}
          <div className="flex">
            <Button
              variant="ghost"
              onClick={handlePinDrop}
              className={cn(
                toolbarButton,
                'rounded-r-none',
                isCustomPin && 'bg-success/10 text-success'
              )}
              tooltip={t('toolbar.tooltips.pin')}
            >
              <MapPin className="h-4 w-4" />
              <span className={toolbarLabel}>{t('toolbar.pin')}</span>
            </Button>
            <PinOptionsPopover
              isCustomPin={isCustomPin}
              open={pinOptionsOpen}
              onOpenChange={setPinOptionsOpen}
              onSubmit={onPinDropAtCoordinates}
            />
          </div>

          {/* Launch */}
          <Button
            data-testid="open-launch-dialog"
            variant={hasStartPosition ? 'default' : 'ghost'}
            aria-label={t('toolbar.launch')}
            onClick={() => {
              if (hasStartPosition) {
                setShowLaunchDialog(true);
              } else {
                toast.info(t('toolbar.tooltips.launchSelectPosition'));
              }
            }}
            className={cn(toolbarButton, !hasStartPosition && 'text-muted-foreground')}
          >
            <Plane className="h-4 w-4" />
            <span className={toolbarLabel}>{t('toolbar.launch')}</span>
          </Button>

          {/* Settings */}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setShowSettings(true)}
            className="h-8 w-8 rounded-md"
            tooltip={t('toolbar.tooltips.settings')}
          >
            <Settings className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Dialogs */}
      <Suspense fallback={null}>
        <SimbriefDialog open={simbriefOpen} onClose={closeSimbriefDialog} />
      </Suspense>
      <Suspense fallback={null}>
        <AddonManager open={addonManagerOpen} onClose={closeAddonManager} />
      </Suspense>
    </div>
  );
}

// The parent Map re-renders on airport selection and store toggles; the
// toolbar's own state comes from stores, so identical props mean no work.
export default memo(Toolbar);
