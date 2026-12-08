import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { defaultProcedureChoice, groupProcedureChoices } from '@/lib/flightplan/builder/procedures';
import type { ProcedureChoice } from '@/lib/flightplan/builder/types';
import { cn } from '@/lib/utils/helpers';
import type { ResolvedProcedure } from '@/types/navigation';

const NONE = '__none__';

interface ProcedureSelectProps {
  procedures: ResolvedProcedure[];
  runway: string | undefined;
  value: ProcedureChoice | undefined;
  placeholder: string;
  onChange: (choice: ProcedureChoice | undefined) => void;
  className?: string;
  /** Spell out the procedure name for display; the choice keeps the raw name. */
  labelFor?: (procedure: ResolvedProcedure) => string;
}

/**
 * Two steps, as an FMS asks: the procedure names, then the transitions of the chosen one
 * in a second select that appears only when it has any (GitHub #485). Picking a name takes
 * its plain variant, else its first transition, so the plan is whole at once. The trigger
 * truncates long names, so a tooltip carries the full one (#486).
 *
 * Radix keeps every item mounted (the closed trigger shows the chosen item's text, and
 * typing a letter searches them), so the component is memoised and every call site passes
 * stable props; the items then render only when the procedures, the runway or the choice change.
 */
export const ProcedureSelect = memo(function ProcedureSelect({
  procedures,
  runway,
  value,
  placeholder,
  onChange,
  className,
  labelFor,
}: ProcedureSelectProps) {
  const { t } = useTranslation();
  const groups = useMemo(() => groupProcedureChoices(procedures, runway), [procedures, runway]);
  const labels = useMemo(() => {
    const byName = new Map<string, string>();
    for (const p of procedures) {
      if (!byName.has(p.name)) byName.set(p.name, labelFor?.(p) ?? p.name);
    }
    return byName;
  }, [procedures, labelFor]);

  const chosen = value ? groups.find((g) => g.name === value.name) : undefined;
  const chosenLabel = value ? (labels.get(value.name) ?? value.name) : undefined;
  const fieldClass = className ?? 'h-9 font-mono text-xs';

  return (
    <div className="min-w-0 space-y-1.5">
      <Select
        value={value?.name ?? NONE}
        onValueChange={(name) => {
          const group = groups.find((g) => g.name === name);
          onChange(group ? defaultProcedureChoice(group) : undefined);
        }}
        disabled={groups.length === 0}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <SelectTrigger className={fieldClass}>
              <SelectValue placeholder={placeholder} />
            </SelectTrigger>
          </TooltipTrigger>
          {chosenLabel && (
            <TooltipContent side="top" className="font-mono text-xs">
              {chosenLabel}
              {value?.transition && (
                <span className="text-muted-foreground ml-2">{value.transition}</span>
              )}
            </TooltipContent>
          )}
        </Tooltip>
        <SelectContent>
          <SelectItem value={NONE}>{t('planBuilder.noProcedure')}</SelectItem>
          {groups.map((g) => (
            <SelectItem key={g.name} value={g.name} className="font-mono text-xs">
              {labels.get(g.name) ?? g.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value && chosen && chosen.transitions.length > 0 && (
        <Select
          value={value.transition ?? NONE}
          onValueChange={(transition) =>
            onChange({ name: value.name, transition: transition === NONE ? null : transition })
          }
        >
          <SelectTrigger
            className={cn(fieldClass, 'text-muted-foreground')}
            aria-label={t('planBuilder.transition')}
          >
            <SelectValue placeholder={t('planBuilder.transition')} />
          </SelectTrigger>
          <SelectContent>
            {chosen.plain && <SelectItem value={NONE}>{t('planBuilder.noTransition')}</SelectItem>}
            {chosen.transitions.map((transition) => (
              <SelectItem key={transition} value={transition} className="font-mono text-xs">
                {transition}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
});
