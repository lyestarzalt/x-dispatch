import { useTranslation } from 'react-i18next';
import { FolderOpen } from 'lucide-react';
import { DesktopOnly } from '@/components/remote/DesktopOnly';
import { Button } from '@/components/ui/button';
import { useMapStore } from '@/stores/mapStore';
import { useSettingsStore } from '@/stores/settingsStore';
import {
  SettingsHeader,
  SettingsNote,
  SettingsSectionBlock,
  SettingsToggleRow,
} from '../primitives';

export function FlightsSection() {
  const { t } = useTranslation();
  const flights = useSettingsStore((s) => s.flights);
  const updateFlights = useSettingsStore((s) => s.updateFlightsSettings);
  const trailEnabled = useMapStore((s) => s.flightTrailEnabled);
  const setTrailEnabled = useMapStore((s) => s.setFlightTrailEnabled);

  return (
    <div className="space-y-6">
      <SettingsHeader tab="flights" description={t('settings.flights.description')} />

      <SettingsSectionBlock title={t('settings.flights.recordingSection')}>
        <SettingsToggleRow
          title={t('settings.flights.recording')}
          description={t('settings.flights.recordingDesc')}
          checked={flights.recording}
          onCheckedChange={(checked) => updateFlights({ recording: checked })}
        />
        <SettingsToggleRow
          title={t('settings.flights.trail')}
          description={t('settings.flights.trailDesc')}
          checked={trailEnabled}
          onCheckedChange={setTrailEnabled}
        />
      </SettingsSectionBlock>

      <SettingsSectionBlock title={t('settings.flights.landingSection')}>
        <SettingsToggleRow
          title={t('settings.flights.landingReport')}
          description={t('settings.flights.landingReportDesc')}
          checked={flights.landingReport}
          onCheckedChange={(checked) => updateFlights({ landingReport: checked })}
        />
        <SettingsToggleRow
          title={t('settings.flights.landingFlyTo')}
          description={t('settings.flights.landingFlyToDesc')}
          checked={flights.landingFlyTo}
          disabled={!flights.landingReport}
          onCheckedChange={(checked) => updateFlights({ landingFlyTo: checked })}
        />
        <SettingsToggleRow
          title={t('settings.flights.landingNotification')}
          description={t('settings.flights.landingNotificationDesc')}
          checked={flights.landingNotification}
          onCheckedChange={(checked) => updateFlights({ landingNotification: checked })}
        />
        <SettingsNote>{t('settings.flights.credit')}</SettingsNote>
      </SettingsSectionBlock>

      <SettingsSectionBlock
        title={t('settings.flights.storage')}
        description={t('settings.flights.storageDesc')}
      >
        <DesktopOnly>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={() => void window.flightsAPI.openFolder()}
          >
            <FolderOpen className="h-4 w-4" />
            {t('settings.flights.openFolder')}
          </Button>
        </DesktopOnly>
      </SettingsSectionBlock>
    </div>
  );
}
