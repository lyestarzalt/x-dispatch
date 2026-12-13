import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils/helpers';

/** 24-hour clock field: type HH:mm, Enter or blur applies, Escape reverts. */
export function TimeInput({
  value,
  onCommit,
  className,
  'aria-label': ariaLabel,
}: {
  value: string;
  onCommit: (value: string) => void;
  className?: string;
  'aria-label'?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <Input
      value={draft ?? value}
      inputMode="numeric"
      aria-label={ariaLabel}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }}
      className={cn('h-7 w-16 font-mono text-xs tabular-nums', className)}
    />
  );
}
