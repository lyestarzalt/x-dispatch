import { useMemo } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import type { WeatherRadarControls } from '@/components/Map/hooks/useWeatherRadar';
import { Button } from '@/components/ui/button';

/** Weather radar playback controls (no toggle, controls only). */
export function WeatherRadarPlayback({ controls }: { controls: WeatherRadarControls }) {
  const {
    isPlaying,
    currentTimestamp,
    frameIndex,
    frameCount,
    play,
    pause,
    stepForward,
    stepBack,
  } = controls;

  const timeDisplay = useMemo(() => {
    if (currentTimestamp === null) return '--:--';
    const date = new Date(currentTimestamp * 1000);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }, [currentTimestamp]);

  if (frameCount === 0) return null;

  return (
    <div className="border-border/60 flex h-8 shrink-0 items-center gap-0.5 border-l pl-1">
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={stepBack}
        className="text-foreground/60 hover:bg-foreground/10 hover:text-foreground"
        aria-label="Previous frame"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
      </Button>

      <Button
        variant="ghost"
        size="icon-xs"
        onClick={isPlaying ? pause : play}
        className="text-primary hover:bg-foreground/10 hover:text-xp-cyan-light"
        aria-label={isPlaying ? 'Pause' : 'Play'}
      >
        {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      </Button>

      <Button
        variant="ghost"
        size="icon-xs"
        onClick={stepForward}
        className="text-foreground/60 hover:bg-foreground/10 hover:text-foreground"
        aria-label="Next frame"
      >
        <ChevronRight className="h-3.5 w-3.5" />
      </Button>

      <span className="text-primary ml-1 hidden font-mono text-xs tabular-nums 2xl:inline">
        {timeDisplay}
      </span>
      <span className="text-muted-foreground text-2xs ml-0.5 hidden tabular-nums 2xl:inline">
        {frameIndex + 1}/{frameCount}
      </span>
    </div>
  );
}
