import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/helpers';
import { SETTINGS_FLASH_CLASS, SETTINGS_ROW_CLASS, SettingsRow } from './SettingsRow';

interface SettingsChoiceRowProps<TValue extends string> {
  title: React.ReactNode;
  /** Secondary line under the title; for units, the live example in the chosen unit. */
  description?: React.ReactNode;
  value: TValue;
  options: ReadonlyArray<{ value: TValue; label: React.ReactNode }>;
  onChange: (value: TValue) => void;
  /**
   * `inline`: short labels (unit tokens) sit beside the title, right-aligned.
   * `stacked`: long labels get their own row under the title, left-aligned with
   * it, each button as wide as its label.
   */
  layout?: 'inline' | 'stacked';
  /** Greys the options out while another setting makes this one moot. */
  disabled?: boolean;
  className?: string;
}

/**
 * A setting with two to four fixed options: the chosen one filled, the rest
 * outlined. Same row as `SettingsToggleRow`.
 */
export function SettingsChoiceRow<TValue extends string>({
  title,
  description,
  value,
  options,
  onChange,
  layout = 'inline',
  disabled,
  className,
}: SettingsChoiceRowProps<TValue>) {
  const titleId = useId();
  const buttons = (
    <div
      role="radiogroup"
      aria-labelledby={titleId}
      className={cn('flex gap-2', layout === 'stacked' && 'flex-wrap')}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <Button
            key={opt.value}
            role="radio"
            aria-checked={selected}
            variant={selected ? 'default' : 'outline'}
            size="sm"
            className={cn('min-w-14 px-4 whitespace-nowrap', selected && 'pointer-events-none')}
            disabled={disabled}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </Button>
        );
      })}
    </div>
  );

  if (layout === 'inline') {
    return (
      <SettingsRow title={title} description={description} titleId={titleId} className={className}>
        {buttons}
      </SettingsRow>
    );
  }
  return (
    <div
      data-settings-anchor
      className={cn(SETTINGS_ROW_CLASS, SETTINGS_FLASH_CLASS, 'space-y-3', className)}
    >
      <div className="min-w-0 space-y-1">
        <p id={titleId} data-settings-title className="text-sm font-medium">
          {title}
        </p>
        {description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
      </div>
      {buttons}
    </div>
  );
}
