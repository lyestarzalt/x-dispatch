import { type ReactNode, Suspense, lazy, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SectionErrorBoundary } from '@/components/SectionErrorBoundary';
import { Spinner } from '@/components/ui/spinner';
import { useAircraftModel } from '@/queries';

// three.js and the scene are loaded only when a pilot first asks for the 3D view.
const Aircraft3DView = lazy(() => import('./Aircraft3DView'));

interface Aircraft3DPreviewProps {
  /** The `.acf`, relative to the X-Plane folder (`Aircraft.path`). */
  acfPath: string;
  /** Livery folder name, or `Default`. */
  liveryName: string;
  /** Shown in place of the 3D view when the aircraft has none: its picture. */
  fallback: ReactNode;
}

/** The selected aircraft and livery in 3D, with its picture when there is nothing to draw. */
export function Aircraft3DPreview({ acfPath, liveryName, fallback }: Aircraft3DPreviewProps) {
  const { t } = useTranslation();
  const { data: model, isPending, isPlaceholderData } = useAircraftModel(acfPath, liveryName);
  const [shownModel, setShownModel] = useState<unknown>(null);
  const onReady = useCallback(() => setShownModel(model ?? null), [model]);

  if (!isPending && !model) {
    return (
      <div className="relative h-full w-full">
        {fallback}
        <p className="bg-secondary/80 text-muted-foreground absolute bottom-3 left-1/2 max-w-[calc(100%-1.5rem)] -translate-x-1/2 truncate rounded-lg px-2.5 py-1.5 text-xs backdrop-blur-sm">
          {t('launcher.preview.no3d')}
        </p>
      </div>
    );
  }

  const busy = isPending || isPlaceholderData || shownModel !== model;
  const loading = (
    <div className="absolute inset-0 flex items-center justify-center">
      <Spinner className="text-primary size-6" />
    </div>
  );
  return (
    <div className="relative h-full w-full">
      {model && (
        <SectionErrorBoundary name="aircraft-3d-preview">
          <Suspense fallback={loading}>
            <Aircraft3DView model={model} onReady={onReady} />
          </Suspense>
        </SectionErrorBoundary>
      )}
      {busy && loading}
      {!busy && (
        <p className="text-muted-foreground pointer-events-none absolute bottom-3 left-1/2 max-w-[calc(100%-1.5rem)] -translate-x-1/2 truncate text-xs">
          {t('launcher.preview.hint')}
        </p>
      )}
    </div>
  );
}
