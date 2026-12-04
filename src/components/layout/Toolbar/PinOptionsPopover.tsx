import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Anchor, ChevronDown, MapPin, Pencil, Plane, Ship } from 'lucide-react';
import { AirStartSpeedInput } from '@/components/AirStartSpeedInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils/helpers';
import { METERS_PER_FOOT } from '@/lib/utils/units/constants';
import { useAppStore } from '@/stores/appStore';

type CustomStartMode = 'ground' | 'air' | 'carrier' | 'frigate';

const PIN_MODE_CONFIG: { mode: CustomStartMode; icon: typeof MapPin; labelKey: string }[] = [
  { mode: 'ground', icon: MapPin, labelKey: 'toolbar.pinModes.ground' },
  { mode: 'air', icon: Plane, labelKey: 'toolbar.pinModes.air' },
  { mode: 'carrier', icon: Anchor, labelKey: 'toolbar.pinModes.carrier' },
  { mode: 'frigate', icon: Ship, labelKey: 'toolbar.pinModes.frigate' },
];

const CATAPULT_POSITIONS = [
  'catapult_1',
  'catapult_2',
  'catapult_3',
  'catapult_4',
  'deck',
] as const;

interface PinOptionsPopoverProps {
  isCustomPin: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (lat: number, lon: number) => void;
}

/** The chevron beside the pin button: start mode (ground, air, ship) and typed coordinates. */
export function PinOptionsPopover({
  isCustomPin,
  open,
  onOpenChange,
  onSubmit,
}: PinOptionsPopoverProps) {
  const { t } = useTranslation();
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [editingCoords, setEditingCoords] = useState(false);

  const startPosition = useAppStore((s) => s.startPosition);
  const setStartPosition = useAppStore((s) => s.setStartPosition);
  const currentMode: CustomStartMode =
    (startPosition?.type === 'custom' && startPosition.customStartMode) || 'ground';

  const parsedLat = parseFloat(lat);
  const parsedLon = parseFloat(lon);
  const isCoordValid =
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLon) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLon >= -180 &&
    parsedLon <= 180;

  const handleCoordSubmit = () => {
    if (!isCoordValid) return;
    onSubmit(parsedLat, parsedLon);
    setEditingCoords(false);
    onOpenChange(false);
    setLat('');
    setLon('');
  };

  // The toolbar also opens this right after a pin drop, so reset on close, not on open.
  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) setEditingCoords(false);
    onOpenChange(nextOpen);
  };

  const editCoords = () => {
    const pos = useAppStore.getState().startPosition;
    if (pos?.type === 'custom' && pos.latitude != null && pos.longitude != null) {
      setLat(pos.latitude.toFixed(4));
      setLon(pos.longitude.toFixed(4));
    }
    setEditingCoords(true);
  };

  const updatePos = (fields: Partial<typeof startPosition>) => {
    if (!startPosition || startPosition.type !== 'custom') return;
    setStartPosition({ ...startPosition, ...fields });
  };

  const setMode = (mode: CustomStartMode) => {
    if (!startPosition || startPosition.type !== 'custom') return;
    setStartPosition({
      ...startPosition,
      customStartMode: mode,
      airAltitudeM: mode === 'air' ? (startPosition.airAltitudeM ?? 914.4) : undefined,
      airSpeedEnum: undefined,
      airSpeedMs: mode === 'air' ? startPosition.airSpeedMs : undefined,
      airSpeedUnit: startPosition.airSpeedUnit ?? 'kt',
      boatPosition: mode === 'carrier' ? 'catapult_1' : undefined,
      boatApproachNm: mode === 'carrier' || mode === 'frigate' ? 1.5 : undefined,
    });
  };

  const setBoatPosition = (pos: string | null) => {
    updatePos({
      boatPosition: pos as NonNullable<typeof startPosition>['boatPosition'],
      boatApproachNm: pos ? undefined : startPosition?.boatApproachNm,
    });
  };

  const airAltFt = Math.round((startPosition?.airAltitudeM ?? 914.4) / METERS_PER_FOOT);
  const isBoatMode = currentMode === 'carrier' || currentMode === 'frigate';

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className={cn(
            'h-8 rounded-l-none rounded-r-md px-1',
            isCustomPin && 'bg-success/10 text-success'
          )}
          aria-label={t('toolbar.pinCoordinates')}
        >
          <ChevronDown className="h-3 w-3" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 space-y-3 p-3" align="end">
        {/* Start mode selector */}
        <div>
          <span className="xp-section-heading mb-1.5 block">{t('toolbar.pinModes.title')}</span>
          <div className="grid grid-cols-2 gap-1">
            {PIN_MODE_CONFIG.map(({ mode, icon: Icon, labelKey }) => (
              <Button
                key={mode}
                variant="ghost"
                size="sm"
                disabled={!isCustomPin}
                onClick={() => setMode(mode)}
                className={cn(
                  'h-7 justify-start gap-1.5 text-sm',
                  currentMode === mode && isCustomPin
                    ? 'bg-success/10 text-success'
                    : 'text-muted-foreground'
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {t(labelKey)}
              </Button>
            ))}
          </div>
        </div>

        {/* ── Air start options ── */}
        {isCustomPin && currentMode === 'air' && (
          <div className="border-border/40 bg-muted/20 space-y-2.5 rounded-lg border p-2.5">
            {/* Altitude */}
            <div>
              <div className="flex items-center justify-between">
                <span className="xp-label">{t('toolbar.pinModes.altitude')}</span>
                <span className="xp-value">
                  {airAltFt.toLocaleString()}
                  <span className="text-muted-foreground ml-0.5 text-xs">{t('units.ft')}</span>
                </span>
              </div>
              <Slider
                className="mt-1.5"
                min={500}
                max={45000}
                step={500}
                value={[airAltFt]}
                onValueChange={([v]) => {
                  if (v !== undefined) updatePos({ airAltitudeM: v * METERS_PER_FOOT });
                }}
              />
            </div>

            <AirStartSpeedInput position={startPosition!} onChange={updatePos} />
          </div>
        )}

        {/* ── Boat start options ── */}
        {isCustomPin && isBoatMode && (
          <div className="border-border/40 bg-muted/20 space-y-2.5 rounded-lg border p-2.5">
            {/* Carrier: deck position OR approach */}
            {currentMode === 'carrier' && (
              <div>
                <span className="xp-label mb-1.5 block">{t('toolbar.pinModes.position')}</span>
                <div className="flex flex-wrap gap-1">
                  {CATAPULT_POSITIONS.map((pos) => (
                    <Button
                      key={pos}
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setBoatPosition(startPosition?.boatPosition === pos ? null : pos)
                      }
                      className={cn(
                        'h-7 px-2.5 text-sm',
                        startPosition?.boatPosition === pos
                          ? 'bg-primary/15 text-primary'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {t(`toolbar.pinModes.cat_${pos}`)}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {/* Approach — for both carrier (when no deck position) and frigate (always) */}
            {(currentMode === 'frigate' || !startPosition?.boatPosition) && (
              <div>
                <div className="flex items-center justify-between">
                  <span className="xp-label">{t('toolbar.pinModes.approach')}</span>
                  <span className="xp-value">
                    {startPosition?.boatApproachNm ?? 1.5}
                    <span className="text-muted-foreground ml-0.5 text-xs">{t('units.nm')}</span>
                  </span>
                </div>
                <Slider
                  className="mt-1.5"
                  min={0.5}
                  max={10}
                  step={0.5}
                  value={[startPosition?.boatApproachNm ?? 1.5]}
                  onValueChange={([v]) => updatePos({ boatApproachNm: v, boatPosition: undefined })}
                />
              </div>
            )}
          </div>
        )}

        {/* ── Coordinates ── */}
        <div className="border-border/30 border-t pt-2.5">
          {isCustomPin && !editingCoords ? (
            /* Compact read-only display when pin is placed */
            <button
              onClick={editCoords}
              className="hover:bg-muted/50 flex w-full items-center justify-between rounded px-1 py-1 text-left transition-colors"
            >
              <span className="text-muted-foreground font-mono text-sm">
                {t('toolbar.pinCoords', {
                  lat: startPosition?.latitude.toFixed(4),
                  lon: startPosition?.longitude.toFixed(4),
                })}
              </span>
              <Pencil className="text-muted-foreground/50 h-3 w-3" />
            </button>
          ) : (
            /* Editable form — shown when no pin or user clicks edit */
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <label className="xp-label w-8 shrink-0">{t('toolbar.pinLat')}</label>
                <Input
                  type="text"
                  inputMode="decimal"
                  placeholder="43.6585"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleCoordSubmit()}
                  className="h-7 font-mono text-sm"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="xp-label w-8 shrink-0">{t('toolbar.pinLon')}</label>
                <Input
                  type="text"
                  inputMode="decimal"
                  placeholder="7.2156"
                  value={lon}
                  onChange={(e) => setLon(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleCoordSubmit()}
                  className="h-7 font-mono text-sm"
                />
              </div>
              <Button
                size="sm"
                className="w-full"
                disabled={!isCoordValid}
                onClick={handleCoordSubmit}
              >
                <MapPin className="h-3.5 w-3.5" />
                {t('toolbar.pinDropAndFly')}
              </Button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
