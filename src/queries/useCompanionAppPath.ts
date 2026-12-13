import { useQuery } from '@tanstack/react-query';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';

export const companionAppKeys = {
  pathStatus: (exePath: string) => ['companion-apps', 'path-status', exePath] as const,
};

const TYPING_PAUSE_MS = 300;

/**
 * Whether the launcher would find a program at `exePath`, asked once typing
 * pauses. `undefined` while the field is empty, still changing or being checked.
 */
export function useCompanionAppPathStatus(exePath: string, enabled: boolean) {
  const trimmed = exePath.trim();
  const settled = useDebouncedValue(trimmed, TYPING_PAUSE_MS);
  const query = useQuery({
    queryKey: companionAppKeys.pathStatus(settled),
    queryFn: () => window.companionAppsAPI.pathStatus(settled),
    enabled: enabled && settled !== '',
    // The file can appear or go while the dialog is open (an install finishing).
    staleTime: 0,
    gcTime: 0,
  });
  return settled === trimmed && settled !== '' ? query.data : undefined;
}
