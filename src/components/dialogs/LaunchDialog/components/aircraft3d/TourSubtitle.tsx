import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { subtitleFade } from '@/lib/motionPresets';

/** The least height the subtitle band takes when the film's bar is thinner than a line of text. */
const LEAST_BAND_PX = 56;
/** One line leaves before the next comes in, so two never overlap. */
const ONE_AT_A_TIME = 'wait' as const;

interface TourSubtitleProps {
  /** The film's voice, as `TourScript.voice` names it. */
  voice: string | undefined;
  /** The line being spoken; none between lines. */
  line: string | null;
  /** The height of the film's bottom bar, which the subtitle sits in. */
  barPx: number;
}

/** The narrator's line, in the pilot's language, centred in the film's bottom bar as in a cinema. */
export function TourSubtitle({ voice, line, barPx }: TourSubtitleProps) {
  const { t } = useTranslation();
  const shown = voice && line ? `launcher.preview.tour.lines.${voice}.${line}` : null;
  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center px-36"
      style={{ height: Math.max(barPx, LEAST_BAND_PX) }}
    >
      <AnimatePresence mode={ONE_AT_A_TIME}>
        {shown && (
          <motion.p
            key={shown}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={subtitleFade}
            className="max-w-3xl min-w-0 text-center text-sm leading-snug font-light text-balance text-white/80"
          >
            {t(shown)}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
