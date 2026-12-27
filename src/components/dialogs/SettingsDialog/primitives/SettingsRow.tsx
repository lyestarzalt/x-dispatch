import { useId } from 'react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils/helpers';

/**
 * The divider every settings row shares: rows in one block read as a list,
 * with a line between them and none after the last.
 */
export const SETTINGS_ROW_CLASS = 'border-border/60 border-b pb-3 last:border-b-0 last:pb-0';

/**
 * The light that passes over a row the search has just opened. The search
 * finds the row by `data-settings-title` on the element holding its title and
 * lights the nearest `data-settings-anchor` (`revealSetting`).
 */
export const SETTINGS_FLASH_CLASS =
  'rounded-sm transition-colors duration-700 data-[flash]:bg-primary/15';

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
    <div
      data-settings-anchor
      className={cn(
        SETTINGS_ROW_CLASS,
        SETTINGS_FLASH_CLASS,
        'flex items-center justify-between gap-4',
        className
      )}
    >
      <div className="min-w-0 flex-1 space-y-1">
        {htmlFor ? (
          <Label
            id={id}
            htmlFor={htmlFor}
            data-settings-title
            className="block text-sm font-medium"
          >
            {title}
          </Label>
        ) : (
          <p id={id} data-settings-title className="text-sm font-medium">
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
