// src/components/dialogs/AddonManager/components/DropZone.tsx
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FolderOpen, Upload } from 'lucide-react';
import { cn } from '@/lib/utils/helpers';

interface DropZoneProps {
  onFilesDropped: (paths: string[]) => void;
  disabled?: boolean;
  className?: string;
}

export function DropZone({ onFilesDropped, disabled, className }: DropZoneProps) {
  const { t } = useTranslation();
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!disabled) setIsDragOver(true);
    },
    [disabled]
  );

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);

      if (disabled) return;

      const paths: string[] = [];
      for (const file of Array.from(e.dataTransfer.files)) {
        // Use Electron's webUtils API to get file path (works with sandbox: true)
        try {
          const filePath = window.appAPI.getFilePathForDrop(file);
          if (filePath) paths.push(filePath);
        } catch {
          // Non-local file dropped (e.g., from browser) — ignore
        }
      }
      if (paths.length) onFilesDropped(paths);
    },
    [disabled, onFilesDropped]
  );

  const handleClick = useCallback(async () => {
    if (disabled) return;

    const result = await window.addonManagerAPI.installer.browse();
    if (result.ok && result.value.length > 0) onFilesDropped(result.value);
  }, [disabled, onFilesDropped]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleClick();
      }
    },
    [handleClick]
  );

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      aria-label={t('addonManager.installer.dropZone.ariaLabel')}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        'group relative flex min-h-44 flex-col items-center justify-center overflow-hidden rounded-lg border-2 border-dashed transition-all duration-200',
        isDragOver ? 'border-primary bg-primary/5' : 'border-muted-foreground/20 bg-muted/10',
        disabled ? 'cursor-not-allowed opacity-50' : 'hover:border-primary/40 hover:bg-muted/30',
        className
      )}
    >
      {/* Background pattern */}
      <div className="pointer-events-none absolute inset-0 opacity-[0.03]">
        <div
          className="h-full w-full"
          style={{
            backgroundImage: `radial-gradient(circle at 1px 1px, currentColor 1px, transparent 0)`,
            backgroundSize: '24px 24px',
          }}
        />
      </div>

      {/* Icon */}
      <div
        className={cn(
          'relative mb-3 flex h-14 w-14 items-center justify-center rounded-lg transition-all duration-200',
          isDragOver
            ? 'bg-primary/20 text-primary scale-110'
            : 'bg-muted/50 text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary'
        )}
      >
        <Upload
          className={cn(
            'h-7 w-7 transition-transform duration-200',
            isDragOver && 'animate-bounce'
          )}
        />
      </div>

      {/* Text */}
      <p
        className={cn(
          'text-sm font-semibold transition-colors',
          isDragOver ? 'text-primary' : 'text-foreground'
        )}
      >
        {t('addonManager.installer.dropZone.title')}
      </p>
      <p className="text-muted-foreground mt-1 text-sm">
        {t('addonManager.installer.dropZone.types')}
      </p>
      <p className="text-muted-foreground mt-1 text-xs">
        {t('addonManager.installer.dropZone.subtitle')}
      </p>

      {/* Browse button hint */}
      <div
        className={cn(
          'mt-3 flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors',
          isDragOver
            ? 'border-primary/30 bg-primary/10 text-primary'
            : 'border-border bg-card text-muted-foreground group-hover:border-primary/30 group-hover:text-primary'
        )}
      >
        <FolderOpen className="h-3.5 w-3.5" />
        {t('addonManager.installer.dropZone.browse')}
      </div>
    </div>
  );
}
