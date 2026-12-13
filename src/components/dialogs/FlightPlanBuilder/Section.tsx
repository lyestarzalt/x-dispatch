import { type ReactNode } from 'react';

/** A titled block of the planner; `action` sits at the right of its heading. */
export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 className="xp-section-heading min-w-0 truncate">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}
