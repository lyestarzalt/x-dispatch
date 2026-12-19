import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils/helpers';

interface DeskSliderProps {
  label: string;
  /** Null while SimBrief decides. */
  value: number | null;
  min: number;
  max: number;
  step: number;
  /** Where the thumb rests while no value is set. */
  rest: number;
  format: (value: number) => string;
  /** Shown in place of the figure while no value is set. */
  autoLabel: string;
  /** Shown after the figure, such as the seat count. */
  note?: string;
  invalid?: boolean;
  disabled?: boolean;
  onChange: (value: number | null) => void;
}

/**
 * A figure SimBrief picks unless the pilot drags it: the read-out says Auto until then, and
 * the Auto button hands it back.
 */
export function DeskSlider({
  label,
  value,
  min,
  max,
  step,
  rest,
  format,
  autoLabel,
  note,
  invalid,
  disabled,
  onChange,
}: DeskSliderProps) {
  const shown = Math.min(max, Math.max(min, value ?? rest));
  return (
    <div className="min-w-0 space-y-2.5">
      <div className="flex h-6 min-w-0 items-baseline gap-2">
        <span className={cn('xp-label min-w-0 truncate', invalid && 'text-destructive')}>
          {label}
        </span>
        <span className="ml-auto flex shrink-0 items-baseline gap-1.5">
          {value === null ? (
            <span className="text-muted-foreground text-sm">{autoLabel}</span>
          ) : (
            <span className="xp-value-primary text-base font-bold tabular-nums">
              {format(shown)}
            </span>
          )}
          {note && <span className="text-muted-foreground text-xs">{note}</span>}
        </span>
        {value !== null && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground shrink-0 self-center"
            onClick={() => onChange(null)}
            aria-label={autoLabel}
            tooltip={autoLabel}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
      <Slider
        value={[shown]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        aria-label={label}
        onValueChange={([next]) => next !== undefined && onChange(next)}
        className={cn(value === null && 'opacity-50', disabled && 'opacity-30')}
      />
    </div>
  );
}
