import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils/helpers';
import { SETTINGS_FLASH_CLASS } from './SettingsRow';

interface SettingsSectionBlockProps {
  title?: React.ReactNode;
  description?: React.ReactNode;
  /** A count shown beside the title, e.g. connected devices. */
  count?: number;
  /** Small buttons at the right of the heading, e.g. refresh. */
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * Wrapper for a content block inside a settings tab.
 *
 * Renders the `space-y-3` + `xp-section-heading` shape: the only way a
 * settings page draws a heading. The description is one line ending with a
 * full stop. Sections separate adjacent blocks with `<Separator />`
 * themselves; the wrapper doesn't include trailing whitespace.
 */
export function SettingsSectionBlock({
  title,
  description,
  count,
  action,
  className,
  children,
}: SettingsSectionBlockProps) {
  const hasHeading = !!title || !!description;
  return (
    <div className={cn('space-y-3', className)}>
      {hasHeading ? (
        <div>
          {title ? (
            <div
              data-settings-anchor
              className={cn(
                'xp-section-heading flex min-h-6 items-center justify-between gap-2',
                SETTINGS_FLASH_CLASS
              )}
            >
              <h4 className="flex min-w-0 items-center gap-2">
                <span data-settings-title className="truncate">
                  {title}
                </span>
                {count !== undefined ? (
                  <Badge variant="outline" className="font-mono text-xs tracking-normal">
                    {count}
                  </Badge>
                ) : null}
              </h4>
              {action ? (
                <div className="flex shrink-0 items-center gap-1 normal-case">{action}</div>
              ) : null}
            </div>
          ) : null}
          {description ? <p className="text-muted-foreground mt-1 text-sm">{description}</p> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}
