import { useId } from 'react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils/helpers';

/**
 * The divider every settings row shares: rows in one block read as a list,
 * with a line between them and none after the last.
 */
export const SETTINGS_ROW_CLASS = 'border-border/60 border-b pb-3 last:border-b-0 last:pb-0';

interface SettingsRowProps {
  title: React.ReactNode;
  /** One line, ending with a full stop. */
  description?: React.ReactNode;
  /** Shown under the description in the destructive colour, e.g. an invalid port. */
  error?: React.ReactNode;
  /** The id of an input the title labels. Without it the title gets `titleId`. */
  htmlFor?: string;
  /** For a control that names itself with `aria-labelledby`. */
  titleId?: string;
  /** The control, right-aligned: a switch, an input, buttons, a slider. */
  children?: React.ReactNode;
  controlClassName?: string;
  className?: string;
}

/**
 * One setting: title and one-line description on the left, the control on
 * the right. `SettingsToggleRow`, `SettingsSliderRow` and `SettingsChoiceRow`
 * are this row with their control; use it directly for any other control.
 */
export function SettingsRow({
  title,
  description,
  error,
  htmlFor,
  titleId,
  children,
  controlClassName,
  className,
}: SettingsRowProps) {
  const fallbackId = useId();
  const id = titleId ?? fallbackId;
  return (
    <div className={cn(SETTINGS_ROW_CLASS, 'flex items-center justify-between gap-4', className)}>
      <div className="min-w-0 flex-1 space-y-1">
        {htmlFor ? (
          <Label id={id} htmlFor={htmlFor} className="block text-sm font-medium">
            {title}
          </Label>
        ) : (
          <p id={id} className="text-sm font-medium">
            {title}
          </p>
        )}
        {description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
        {error ? <p className="text-destructive text-xs">{error}</p> : null}
      </div>
      {children ? (
        <div className={cn('flex shrink-0 items-center gap-2', controlClassName)}>{children}</div>
      ) : null}
    </div>
  );
}
