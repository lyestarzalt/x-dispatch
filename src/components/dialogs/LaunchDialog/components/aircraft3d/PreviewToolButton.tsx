import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils/helpers';

interface PreviewToolButtonProps extends React.ComponentPropsWithoutRef<typeof Button> {
  /** Named in the tooltip and to screen readers: the button shows its icon only. */
  label: string;
  /** Lit while its mode is on (walking, seated, balance shown). */
  active?: boolean;
}

/**
 * An icon button of the 3D preview's toolbars, its name in a tooltip. Forwards its ref and props
 * so a popover or menu can open from it.
 */
export const PreviewToolButton = React.forwardRef<HTMLButtonElement, PreviewToolButtonProps>(
  ({ label, active = false, className, children, ...props }, ref) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          ref={ref}
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          aria-pressed={props['aria-pressed'] ?? (active || undefined)}
          className={cn('shrink-0', active && 'bg-primary/15 text-primary', className)}
          {...props}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
);
PreviewToolButton.displayName = 'PreviewToolButton';
