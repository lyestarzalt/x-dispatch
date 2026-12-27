import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { errorMessage } from '@/lib/utils/errors';
import { formatFileSize } from '@/lib/utils/format/fileSize';
import { useInstallLocationAdd, useInstallLocations } from '@/queries/useAddonManager';
import { InstallLocationsDialog } from './InstallLocationsDialog';

/** Select values that are not a location id. */
const IN_CUSTOM_SCENERY = 'custom-scenery';
const ADD_LOCATION = 'add-location';
// X-Plane's own folder name, the same in every language.
const CUSTOM_SCENERY_NAME = 'Custom Scenery';

interface InstallLocationPickerProps {
  /** The chosen location's id; null installs into Custom Scenery itself. */
  value: string | null;
  onChange: (locationId: string | null) => void;
  /** Bytes the new scenery in this drop needs. */
  requiredBytes: number;
  disabled?: boolean;
}

/**
 * Where new scenery in this drop is installed: Custom Scenery, or a folder on another
 * drive that X-Plane then reads through a link.
 */
export function InstallLocationPicker({
  value,
  onChange,
  requiredBytes,
  disabled,
}: InstallLocationPickerProps) {
  const { t } = useTranslation();
  const { data } = useInstallLocations();
  const add = useInstallLocationAdd();
  const [manageOpen, setManageOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locations = data?.locations ?? [];
  const chosen = locations.find((location) => location.id === value) ?? null;
  const freeBytes = chosen ? chosen.freeBytes : (data?.customSceneryFreeBytes ?? null);
  const noRoom = freeBytes !== null && freeBytes < requiredBytes;

  const freeText = (bytes: number | null) =>
    bytes === null
      ? null
      : t('addonManager.installer.locations.free', { size: formatFileSize(bytes) });

  const handleChange = async (next: string) => {
    setError(null);
    if (next === IN_CUSTOM_SCENERY) {
      onChange(null);
      return;
    }
    if (next !== ADD_LOCATION) {
      onChange(next);
      return;
    }
    try {
      const id = await add.mutateAsync();
      if (id) onChange(id);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-3">
        <span className="xp-label shrink-0">{t('addonManager.installer.locations.label')}</span>
        <Select
          value={chosen ? chosen.id : IN_CUSTOM_SCENERY}
          onValueChange={handleChange}
          disabled={disabled || add.isPending}
        >
          <SelectTrigger className="h-8 min-w-0 flex-1 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={IN_CUSTOM_SCENERY}>
              <span>{CUSTOM_SCENERY_NAME}</span>
              <span className="text-muted-foreground ml-2">
                {freeText(data?.customSceneryFreeBytes ?? null)}
              </span>
            </SelectItem>
            {locations.map((location) => (
              <SelectItem key={location.id} value={location.id} disabled={!location.available}>
                <span className="font-mono">{location.path}</span>
                <span className="text-muted-foreground ml-2">
                  {location.available
                    ? freeText(location.freeBytes)
                    : t('addonManager.installer.locations.notConnected')}
                </span>
              </SelectItem>
            ))}
            <SelectSeparator />
            <SelectItem value={ADD_LOCATION}>
              {t('addonManager.installer.locations.add')}
            </SelectItem>
          </SelectContent>
        </Select>
        {locations.length > 0 && (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            disabled={disabled}
            onClick={() => setManageOpen(true)}
            title={t('addonManager.installer.locations.manage')}
            aria-label={t('addonManager.installer.locations.manage')}
          >
            <Settings2 className="h-4 w-4" />
          </Button>
        )}
      </div>

      {error && <p className="text-destructive text-xs">{error}</p>}
      {noRoom && freeBytes !== null && (
        <p className="text-destructive text-xs">
          {t('addonManager.installer.locations.noRoom', {
            needed: formatFileSize(requiredBytes),
            free: formatFileSize(freeBytes),
          })}
        </p>
      )}
      {chosen && !noRoom && (
        <p className="text-muted-foreground truncate text-xs" title={chosen.path}>
          {t('addonManager.installer.locations.hint', { path: chosen.path })}
        </p>
      )}

      {!chosen && !noRoom && !error && (
        <p className="text-muted-foreground text-xs">
          {t('addonManager.installer.locations.scopeNote')}
        </p>
      )}

      <InstallLocationsDialog open={manageOpen} onClose={() => setManageOpen(false)} />
    </div>
  );
}
