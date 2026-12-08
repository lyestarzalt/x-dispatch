import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  AircraftProfileDialog,
  type AircraftProfileTarget,
} from '@/components/dialogs/AircraftProfileDialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useUnits } from '@/hooks/useUnits';
import { BUILTIN_PROFILES, builtinProfile } from '@/lib/performance/builtin';
import { usePerformanceStore } from '@/stores/performanceStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { Pounds } from '@/types/units';
import { SettingsSectionBlock } from '../../primitives';

/**
 * Every performance profile the planner knows: the built-in ones and the pilot's own. Editing
 * a built-in one saves the pilot's copy, which a reset drops again.
 */
export function AircraftProfiles() {
  const { t } = useTranslation();
  const units = useUnits();
  const unitChoice = useSettingsStore((s) => s.map.units);
  const profiles = usePerformanceStore((s) => s.profiles);
  const removeProfile = usePerformanceStore((s) => s.removeProfile);
  const [editing, setEditing] = useState<AircraftProfileTarget | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const rows = [...new Set([...Object.keys(BUILTIN_PROFILES), ...Object.keys(profiles)])]
    .sort()
    .map((icao) => ({
      icao,
      own: profiles[icao]?.profile,
      builtin: builtinProfile(icao)?.profile,
    }));

  return (
    <SettingsSectionBlock
      title={t('settings.planner.profiles.heading')}
      description={t('settings.planner.profiles.description')}
      count={rows.length}
    >
      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('profileEditor.type')}</TableHead>
              <TableHead>{t('profileEditor.name')}</TableHead>
              <TableHead className="text-right whitespace-nowrap">
                {t('settings.planner.profiles.cruiseSpeed', {
                  unit: t(`units.${unitChoice.speed}`),
                })}
              </TableHead>
              <TableHead className="text-right whitespace-nowrap">
                {t('settings.planner.profiles.cruiseFlow', {
                  unit: t(`units.${unitChoice.weight}`),
                })}
              </TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ icao, own, builtin }) => {
              const profile = (own ?? builtin)!;
              return (
                <TableRow key={icao}>
                  <TableCell className="text-info py-1.5 font-mono font-bold">{icao}</TableCell>
                  <TableCell className="w-full max-w-0 py-1.5">
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span className="truncate">{profile.name}</span>
                      {builtin && own && (
                        <span className="text-muted-foreground shrink-0 text-xs">
                          {t('settings.planner.profiles.edited')}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="py-1.5 text-right font-mono whitespace-nowrap">
                    {Math.round(units.speedF(profile.cruise.speedKt))}
                  </TableCell>
                  <TableCell className="py-1.5 text-right font-mono whitespace-nowrap">
                    {/* One hour's burn, in the weight unit. */}
                    {Math.round(
                      units.weightF(profile.cruise.fuelFlowLbsPerHour as number as Pounds)
                    ).toLocaleString()}
                  </TableCell>
                  <TableCell className="w-px py-1.5">
                    <div className="flex justify-end">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() =>
                          setEditing({
                            aircraftType: icao,
                            name: profile.name,
                            usableFuelLbs: null,
                          })
                        }
                        tooltip={t('common.edit')}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      {own ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => setConfirmDelete(icao)}
                          tooltip={builtin ? t('profileEditor.useBuiltin') : t('common.delete')}
                        >
                          {builtin ? (
                            <RotateCcw className="h-3.5 w-3.5" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      ) : (
                        <span className="h-7 w-7" />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="gap-2"
        onClick={() => setEditing({ aircraftType: '', name: '', usableFuelLbs: null })}
      >
        <Plus className="h-4 w-4" />
        {t('settings.planner.profiles.add')}
      </Button>

      <AircraftProfileDialog target={editing} onOpenChange={(open) => !open && setEditing(null)} />

      <AlertDialog
        open={confirmDelete !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('settings.planner.profiles.deleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete && builtinProfile(confirmDelete)
                ? t('settings.planner.profiles.deleteBackToBuiltin', { type: confirmDelete })
                : t('settings.planner.profiles.deleteGone', { type: confirmDelete ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDelete) removeProfile(confirmDelete);
                setConfirmDelete(null);
              }}
            >
              {confirmDelete && builtinProfile(confirmDelete)
                ? t('profileEditor.useBuiltin')
                : t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSectionBlock>
  );
}
