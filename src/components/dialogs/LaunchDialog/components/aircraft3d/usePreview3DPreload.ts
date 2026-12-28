import { useEffect } from 'react';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { treeBeltAt } from '@/lib/aircraftModel/treeBelt';
import { useAircraftModel, useApronScenery, useHangarScene } from '@/queries';
import { useAppStore } from '@/stores/appStore';
import { useLaunchStore } from '@/stores/launchStore';
import type { Milliseconds } from '@/types/units';
import { buildAircraftAhead, dropAircraftAhead, hallFor, keptApron, keptHangar } from './keptScene';

/**
 * How long a selection must stand before its files are read: stepping down the aircraft list
 * reads nothing until the pilot stops on one.
 */
const SETTLED_MS: Milliseconds = 350;

/**
 * Gets the 3D view ready while the aircraft's picture is showing: reads the selected aircraft,
 * the hangar and the apron from the X-Plane folder and builds them, so that opening the view
 * has only to draw. Costs the memory of one aircraft model for as long as the dialog is open.
 *
 * @param showing3d the view is open: it builds its own aircraft, and nothing is built ahead
 */
export function usePreview3DPreload(
  acfPath: string | null,
  liveryName: string,
  enabled: boolean,
  showing3d: boolean
): void {
  const fullTextures = useLaunchStore((s) => s.previewExtras.includes('highDetail'));
  // The open view reads its own aircraft, and lays another livery over it as paint: reading
  // the whole model again for each livery stepped to would undo that.
  const wanted = useDebouncedValue(
    enabled && acfPath && !showing3d ? `${acfPath}\n${liveryName}` : null,
    SETTLED_MS
  );
  const [path, livery] = wanted?.split('\n') ?? [null, ''];
  const { data: model, isPlaceholderData } = useAircraftModel(
    path ?? null,
    livery ?? '',
    fullTextures
  );
  const { data: hangar } = useHangarScene(enabled);
  const latitude = useAppStore((s) => s.startPosition?.latitude ?? s.selectedAirportData?.latitude);
  const { data: apron } = useApronScenery(treeBeltAt(latitude ?? 45), enabled);

  // At the size the selected aircraft needs (see `hallFor`), once it has been read.
  const hall = hangar && model && !isPlaceholderData ? hallFor(hangar, model) : hangar;
  useEffect(() => {
    if (!hall) return;
    let stale = false;
    void keptHangar(hall)
      .then((built) => (apron && !stale ? keptApron(apron, built) : null))
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [hall, apron]);

  // Built while the picture shows. Opening the view does not free it: the view mounts a moment
  // after this hears of it, and takes the build then.
  useEffect(() => {
    if (model && !isPlaceholderData && !showing3d) buildAircraftAhead(model);
  }, [model, isPlaceholderData, showing3d]);
  useEffect(() => {
    if (!model) return;
    return () => dropAircraftAhead(model);
  }, [model]);
}
