import { cn } from '@/lib/utils/helpers';

/**
 * A one-line remark under a row or block: a shortcut, a requirement, where
 * data goes. Smaller than a description so it reads as secondary.
 */
export function SettingsNote({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <p className={cn('text-muted-foreground text-xs', className)}>{children}</p>;
}
