import { Slider } from '@/components/ui/slider';

/** A load's name, its value and maximum, and the slider that sets it. */
export function LoadSliderRow({
  label,
  value,
  max,
  step,
  onChange,
  formatValue,
  formatMax,
}: {
  label: string;
  value: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  formatValue: (v: number) => string;
  formatMax?: (v: number) => string;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground min-w-0 truncate">{label}</span>
        <span className="shrink-0 font-mono">
          {formatValue(value)}
          {formatMax && <span className="text-muted-foreground/50 ml-1">/ {formatMax(max)}</span>}
        </span>
      </div>
      <Slider
        value={[value]}
        onValueChange={(v) => {
          const val = v[0];
          if (val === undefined) return;
          onChange(val);
        }}
        min={0}
        max={max}
        step={step}
      />
    </div>
  );
}
