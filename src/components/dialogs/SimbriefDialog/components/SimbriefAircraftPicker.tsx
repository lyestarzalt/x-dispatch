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
import { type SimbriefAircraft, searchSimbriefAircraft } from '@/lib/simbrief/aircraft';
import { cn } from '@/lib/utils/helpers';

interface SimbriefAircraftPickerProps {
  /** SimBrief's own list, most flown first; undefined while it loads. */
  aircraft: SimbriefAircraft[] | undefined;
  value: SimbriefAircraft | undefined;
  /** The list could not be read. */
  unavailable: boolean;
  invalid?: boolean;
  onChange: (aircraft: SimbriefAircraft) => void;
}

/** A type out of the ones SimBrief can plan, searched by designator, name or engine. */
export function SimbriefAircraftPicker({
  aircraft,
  value,
  unavailable,
  invalid,
  onChange,
}: SimbriefAircraftPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const shown = useMemo(() => searchSimbriefAircraft(aircraft ?? [], query), [aircraft, query]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={!aircraft}
          aria-invalid={invalid}
          className={cn(
            'border-input bg-secondary ring-offset-background focus:ring-ring hover:bg-secondary/80 flex h-9 w-full min-w-0 items-center gap-2 rounded-lg border px-3 text-sm transition-colors focus:ring-1 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60',
            invalid && 'border-destructive'
          )}
        >
          {value ? (
            <span className="flex min-w-0 items-baseline gap-2">
              <IcaoCode className="shrink-0 text-sm">{value.icao}</IcaoCode>
              <span className="text-muted-foreground truncate text-xs">{value.name}</span>
            </span>
          ) : (
            <span className="text-muted-foreground truncate text-sm">
              {unavailable
                ? t('simbriefDialog.desk.aircraftUnavailable')
                : aircraft
                  ? t('simbriefDialog.desk.aircraftPick')
                  : t('simbriefDialog.desk.aircraftLoading')}
            </span>
          )}
          <ChevronDown className="ml-auto h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-96 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={t('simbriefDialog.desk.aircraftSearch')}
          />
          <CommandList>
            <CommandEmpty>{t('simbriefDialog.desk.aircraftNone')}</CommandEmpty>
            <CommandGroup>
              {shown.map((item) => (
                <CommandItem
                  key={item.id}
                  value={item.id}
                  onSelect={() => {
                    onChange(item);
                    setQuery('');
                    setOpen(false);
                  }}
                  className="gap-2"
                >
                  <IcaoCode className="w-11 shrink-0 text-sm">{item.icao}</IcaoCode>
                  <span className="min-w-0 truncate text-sm">{item.name}</span>
                  <span className="text-muted-foreground ml-auto min-w-0 truncate text-xs">
                    {item.engines}
                  </span>
                  {value?.id === item.id && <Check className="text-primary h-3.5 w-3.5 shrink-0" />}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
