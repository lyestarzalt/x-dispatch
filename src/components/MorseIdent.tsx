import { useTranslation } from 'react-i18next';
import { Square, Volume2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useMorsePlayer } from '@/hooks/useMorsePlayer';
import { morsePattern } from '@/lib/morse/morse';
import { cn } from '@/lib/utils/helpers';

interface MorseIdentProps {
  /** The station ident, as keyed: `SFO`, `IBH`. */
  ident: string;
  /** The station type (`VOR`, `NDB`, `ILS`, ...), which sets the tone. */
  kind: string;
  className?: string;
}

/**
 * A navaid's ident as the dots and dashes a chart prints beside it, with a button
 * that keys it on the station's tone. The dot or dash sounding now lights up, so
 * the eye follows what the ear hears, as it does when tuning a real station.
 */
export function MorseIdent({ ident, kind, className }: MorseIdentProps) {
  const { t } = useTranslation();
  const player = useMorsePlayer(ident, kind);
  if (player.chars.length === 0) return null;
  const pattern = morsePattern(player.chars);

  return (
    <span className={cn('inline-flex max-w-full min-w-0 items-center gap-1.5', className)}>
      {player.canPlay && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={cn('shrink-0', player.playing && 'text-primary')}
          tooltip={player.playing ? t('morse.stop') : t('morse.play')}
          aria-pressed={player.playing}
          onClick={player.toggle}
        >
          {player.playing ? (
            <Square className="h-3 w-3 fill-current" />
          ) : (
            <Volume2 className="h-3.5 w-3.5" />
          )}
        </Button>
      )}
      {/* Sized so the widest idents in the nav data (YYQ, IJOY) fit the 200 px of the navaid
          card on one line; letters wrap whole if a container is narrower still. */}
      <span
        className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1.5"
        role="img"
        aria-label={t('morse.pattern', { ident, pattern })}
        title={pattern}
      >
        {player.chars.map((char, charIndex) => (
          <span key={charIndex} className="inline-flex shrink-0 items-center gap-0.5">
            {char.symbols.map((symbol, symbolIndex) => {
              const lit =
                player.active?.charIndex === charIndex && player.active.symbolIndex === symbolIndex;
              return (
                <span
                  key={symbolIndex}
                  className={cn(
                    'inline-block h-1.5 rounded-full transition-colors duration-75',
                    symbol === '-' ? 'w-3' : 'w-1.5',
                    lit ? 'bg-primary' : 'bg-foreground/60'
                  )}
                />
              );
            })}
          </span>
        ))}
      </span>
    </span>
  );
}
