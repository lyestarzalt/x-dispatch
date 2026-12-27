import { useTranslation } from 'react-i18next';
import {
  NETWORK_TRAFFIC_COLOR_CHOICES,
  type NetworkTrafficColorChoice,
} from '@/components/Map/layers/dynamic/NetworkTrafficLayer';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { changeLanguage, languages } from '@/i18n';
import { cn } from '@/lib/utils/helpers';
import type { FontSize } from '@/stores/settingsStore';
import { ZOOM_LEVEL_RANGE, useSettingsStore } from '@/stores/settingsStore';
import {
  SettingsChoiceRow,
  SettingsHeader,
  SettingsNote,
  SettingsRow,
  SettingsSectionBlock,
  SettingsSliderRow,
  SettingsToggleRow,
} from '../primitives';
import type { SettingsSectionProps } from '../types';
import { OwnshipSymbolSettings } from './OwnshipSymbolSettings';

const FONT_SIZES = ['small', 'medium', 'large'] as const;

const TRAFFIC_COLOR_LABEL: Record<NetworkTrafficColorChoice, string> = {
  network: 'settings.appearance.networkTrafficColorNetwork',
  green: 'settings.appearance.networkTrafficColorGreen',
  blue: 'settings.appearance.networkTrafficColorBlue',
};

const isLinux = window.appAPI?.platform === 'linux';
const isMac = window.appAPI?.platform === 'darwin';
const isWindows = window.appAPI?.platform === 'win32';

/** The slider works in percent of the interface zoom range. */
const ZOOM_MIN = Math.round(ZOOM_LEVEL_RANGE.min * 100);
const ZOOM_MAX = Math.round(ZOOM_LEVEL_RANGE.max * 100);
const ZOOM_STEP = Math.round(ZOOM_LEVEL_RANGE.step * 100);

export default function AppearanceSection({ className }: SettingsSectionProps) {
  const { t, i18n } = useTranslation();
  const { appearance, setFontSize, setZoomLevel, setDebugOverlay, desktop, updateDesktopSettings } =
    useSettingsStore();
  const networkTrafficColor = useSettingsStore((s) => s.graphics.networkTrafficColor);
  const updateGraphics = useSettingsStore((s) => s.updateGraphicsSettings);

  const handleLanguageChange = (langCode: string) => {
    changeLanguage(langCode);
  };

  return (
    <div className={cn('space-y-6', className)}>
      <SettingsHeader tab="appearance" description={t('settings.appearance.description')} />

      <SettingsSectionBlock title={t('settings.appearance.interface')}>
        <SettingsRow title={t('settings.appearance.language')} htmlFor="settings-language">
          <Select value={i18n.language} onValueChange={handleLanguageChange}>
            <SelectTrigger id="settings-language" className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {languages.map((lang) => (
                <SelectItem key={lang.code} value={lang.code}>
                  {lang.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsChoiceRow
          title={t('settings.appearance.fontSize')}
          description={t('settings.appearance.fontSizeDescription')}
          value={appearance.fontSize}
          options={FONT_SIZES.map((size) => ({
            value: size,
            label: t(`settings.appearance.fontSize${size.charAt(0).toUpperCase() + size.slice(1)}`),
          }))}
          onChange={(size) => setFontSize(size as FontSize)}
        />
        <SettingsSliderRow
          title={t('settings.appearance.zoomLevel')}
          description={t('settings.appearance.zoomLevelDescription')}
          value={Math.round((appearance.zoomLevel || 1) * 100)}
          defaultValue={100}
          min={ZOOM_MIN}
          max={ZOOM_MAX}
          step={ZOOM_STEP}
          onCommit={(percent) => setZoomLevel(percent / 100)}
          resetLabel={t('settings.appearance.zoomReset')}
        />
      </SettingsSectionBlock>

      <OwnshipSymbolSettings />

      {/* VATSIM and IVAO pilots on the map */}
      <SettingsSectionBlock title={t('settings.appearance.networkTraffic')}>
        <SettingsChoiceRow
          title={t('settings.appearance.networkTrafficColor')}
          description={t('settings.appearance.networkTrafficColorDesc')}
          value={networkTrafficColor}
          options={NETWORK_TRAFFIC_COLOR_CHOICES.map((choice) => ({
            value: choice,
            label: t(TRAFFIC_COLOR_LABEL[choice]),
          }))}
          onChange={(choice) => updateGraphics({ networkTrafficColor: choice })}
        />
      </SettingsSectionBlock>

      {/* Desktop window behaviour; main applies these */}
      <SettingsSectionBlock
        title={t('settings.appearance.desktop')}
        description={t('settings.appearance.desktopDescription')}
      >
        {isMac && (
          <SettingsToggleRow
            title={t('settings.appearance.keepRunningOnClose')}
            description={t('settings.appearance.keepRunningOnCloseDescription')}
            checked={desktop.keepRunningOnClose}
            onCheckedChange={(keepRunningOnClose) => updateDesktopSettings({ keepRunningOnClose })}
          />
        )}
        {isWindows && (
          <SettingsToggleRow
            title={t('settings.appearance.closeToTray')}
            description={t('settings.appearance.closeToTrayDescription')}
            checked={desktop.closeToTray}
            onCheckedChange={(closeToTray) => updateDesktopSettings({ closeToTray })}
          />
        )}
        <SettingsToggleRow
          title={t('settings.appearance.attention')}
          description={t('settings.appearance.attentionDescription')}
          checked={desktop.attention}
          onCheckedChange={(attention) => updateDesktopSettings({ attention })}
        />
        {!isLinux && (
          <SettingsToggleRow
            title={t('settings.appearance.recentAirportsMenu')}
            description={t(
              isMac
                ? 'settings.appearance.recentAirportsMenuDescriptionMac'
                : 'settings.appearance.recentAirportsMenuDescriptionWindows'
            )}
            checked={desktop.recentAirportsMenu}
            onCheckedChange={(recentAirportsMenu) => updateDesktopSettings({ recentAirportsMenu })}
          />
        )}
      </SettingsSectionBlock>

      {/* Developer tools */}
      <SettingsSectionBlock title={t('settings.about.tools')}>
        <SettingsToggleRow
          title={t('settings.about.debugOverlay')}
          description={t('settings.about.debugOverlayDescription')}
          checked={appearance.debugOverlay}
          onCheckedChange={setDebugOverlay}
        />
        <SettingsNote>{t('settings.about.debugShortcut')}</SettingsNote>
      </SettingsSectionBlock>
    </div>
  );
}
