import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown } from 'lucide-react';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { IcaoCode } from '@/components/ui/icao-code';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  type AircraftChoice,
  type PlanAircraft,
  type ResolvedAircraft,
  aircraftChoices,
  filterAircraftChoices,
} from '@/lib/performance/planAircraft';
import { cn } from '@/lib/utils/helpers';
import { useAircraftList } from '@/queries';

const AUTO = '__auto__';

interface AircraftPickerProps {
  /** What the plan is flown with now: the pick, or what X-Plane or Flight setup gives. */
  aircraft: ResolvedAircraft | null;
  onChange: (aircraft: PlanAircraft | null) => void;
}

/**
 * The aircraft the plan is flown with. Follows X-Plane, then Flight setup, until the pilot
 * picks one.
 */
export function AircraftPicker({ aircraft, onChange }: AircraftPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // The installed list is read only once the list is opened.
  const { data: installed } = useAircraftList(open);
  const choices = useMemo(() => aircraftChoices(installed ?? []), [installed]);
  const shown = useMemo(() => filterAircraftChoices(choices, query), [choices, query]);
  const following = aircraft === null || aircraft.origin !== 'plan';

  const pick = (choice: AircraftChoice | null) => {
    onChange(
      choice && {
        icao: choice.icao,
        name: choice.name,
        usableFuelLbs: choice.usableFuelLbs,
        cls: choice.cls,
      }
    );
    setQuery('');
    setOpen(false);
  };
  const item = (choice: AircraftChoice) => (
    <CommandItem
      key={choice.icao}
      value={choice.icao}
      onSelect={() => pick(choice)}
      className="gap-2"
    >
      <IcaoCode className="w-11 shrink-0 text-sm">{choice.icao}</IcaoCode>
      <span className="text-muted-foreground min-w-0 truncate text-xs">{choice.name}</span>
      {!following && aircraft?.icao === choice.icao && (
        <Check
          className={cn('text-primary h-3.5 w-3.5 shrink-0', choice.hasProfile && 'ml-auto')}
        />
      )}
    </CommandItem>
  );
  const installedChoices = shown.filter((c) => c.installed);
  const profileChoices = shown.filter((c) => !c.installed);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="border-input bg-secondary ring-offset-background focus:ring-ring hover:bg-secondary/80 flex h-8 max-w-64 min-w-0 flex-1 items-center gap-2 rounded-lg border px-2.5 text-sm transition-colors focus:ring-1 focus:outline-none"
        >
          {aircraft ? (
            <>
              <IcaoCode className="shrink-0 text-sm">{aircraft.icao}</IcaoCode>
              <span className="text-muted-foreground min-w-0 truncate text-xs">
                {following ? t(`planBuilder.aircraftFrom.${aircraft.origin}`) : aircraft.name}
              </span>
            </>
          ) : (
            <span className="text-muted-foreground truncate text-xs">
              {t('planBuilder.aircraftPick')}
            </span>
          )}
          <ChevronDown className="ml-auto h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="end">
        <Command shouldFilter={false}>
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={t('planBuilder.aircraftSearch')}
          />
          <CommandList>
            <CommandEmpty>{t('planBuilder.aircraftNone')}</CommandEmpty>
            {!query && (
              <CommandGroup>
                <CommandItem value={AUTO} onSelect={() => pick(null)} className="gap-2">
                  <span className="min-w-0 truncate text-sm">{t('planBuilder.aircraftAuto')}</span>
                  {following && <Check className="text-primary ml-auto h-3.5 w-3.5 shrink-0" />}
                </CommandItem>
              </CommandGroup>
            )}
            {installedChoices.length > 0 && (
              <CommandGroup heading={t('planBuilder.aircraftInstalled')}>
                {installedChoices.map(item)}
              </CommandGroup>
            )}
            {profileChoices.length > 0 && (
              <CommandGroup heading={t('planBuilder.aircraftProfiles')}>
                {profileChoices.map(item)}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
