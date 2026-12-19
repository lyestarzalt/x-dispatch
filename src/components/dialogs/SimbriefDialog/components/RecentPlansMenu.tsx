import { useTranslation } from 'react-i18next';
import { Check, History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import type { SimbriefFlightSummary } from '@/lib/simbrief/flightList';
import { formatRelativeTime } from '@/lib/utils/format/relativeTime';

interface RecentPlansMenuProps {
  /** The signed-in pilot's recent flight plans, newest first. */
  recent: SimbriefFlightSummary[];
  /** The plan whose briefing is open. */
  currentId: string;
  loading: boolean;
  onPick: (id: string) => void;
}

/** The pilot's recent SimBrief flight plans, in the briefing's header: pick one to read it. */
export function RecentPlansMenu({ recent, currentId, loading, onPick }: RecentPlansMenuProps) {
  const { t, i18n } = useTranslation();
  if (recent.length < 2) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={loading}
          className="text-muted-foreground hover:text-foreground gap-2"
        >
          {loading ? <Spinner /> : <History className="h-4 w-4" />}
          {t('simbriefDialog.desk.recent')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {recent.map((flight) => (
          <DropdownMenuItem key={flight.id} onClick={() => onPick(flight.id)} className="gap-2">
            <span className="font-mono text-sm font-bold">
              {flight.origin} {flight.destination}
            </span>
            <span className="text-muted-foreground min-w-0 truncate font-mono text-xs">
              {flight.aircraft}
            </span>
            <span className="text-muted-foreground ml-auto shrink-0 text-xs">
              {flight.generatedMs === null
                ? ''
                : formatRelativeTime(new Date(flight.generatedMs), i18n.language)}
            </span>
            {flight.id === currentId && <Check className="text-primary h-3.5 w-3.5 shrink-0" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
