import { useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils/helpers';
import { SettingsRow } from './SettingsRow';

interface SettingsSliderRowProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Shown as typed, a percent unless `formatValue` says otherwise; the row never converts units. */
  value: number;
  /** The readout beside the slider; a percent by default. */
  formatValue?: (value: number) => string;
  defaultValue: number;
  min: number;
  max: number;
  step: number;
  onCommit: (value: number) => void;
  /** Called while dragging, before the value is saved. */
  onPreview?: (value: number) => void;
  resetLabel: string;
  disabled?: boolean;
  className?: string;
}

/**
 * A setting row whose control is a slider with its readout and a reset
 * button. The slider is linked to the title via `aria-labelledby`.
 */
export function SettingsSliderRow({
  title,
  description,
  value,
  defaultValue,
  min,
  max,
  step,
  onCommit,
  onPreview,
  formatValue = (v) => `${v}%`,
  resetLabel,
  disabled,
  className,
}: SettingsSliderRowProps) {
  const titleId = useId();
  const [preview, setPreview] = useState<number | null>(null);
  const display = preview ?? value;

  return (
    <SettingsRow
      title={title}
      description={description}
      titleId={titleId}
      className={className}
      controlClassName="w-64 gap-3"
    >
      <Slider
        aria-labelledby={titleId}
        value={[display]}
        onValueChange={(v) => {
          if (v[0] === undefined) return;
          setPreview(v[0]);
          onPreview?.(v[0]);
        }}
        onValueCommit={(v) => {
          setPreview(null);
          if (v[0] !== undefined) onCommit(v[0]);
        }}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        className="flex-1"
      />
      <span className="min-w-[4.5ch] text-center font-mono text-sm">{formatValue(display)}</span>
      <Button
        variant="ghost"
        size="xs"
        className={cn('text-muted-foreground', value === defaultValue && 'invisible')}
        disabled={disabled}
        onClick={() => onCommit(defaultValue)}
        aria-label={resetLabel}
      >
        <RotateCcw className="h-3 w-3" />
      </Button>
    </SettingsRow>
  );
}
