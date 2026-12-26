import { createElement } from 'react';
import {
  MEDAL_CENTRE,
  MEDAL_GROUP_HUE,
  MEDAL_RIBBON,
  MEDAL_VIEWBOX,
  type MedalMark,
  type MedalMetal,
  medalEmblem,
  medalMetal,
  medalOutline,
  medalRibbonStripes,
} from '@/lib/achievements/medalArt';
import type { AchievementGroup, AchievementId } from '@/types/achievements';

interface MedalProps {
  /** null draws the question mark of an achievement still hidden. */
  id: AchievementId | null;
  group: AchievementGroup;
  /** Level held, 0 when not earned. */
  level: number;
  levelCount: number;
  /** Picks the ribbon's stripe pattern, so neighbours differ. */
  variant: number;
  /** Width in px; the height follows. */
  width?: number;
  className?: string;
}

function mark(m: MedalMark, metal: MedalMetal, key: number) {
  const paint =
    m.paint === 'fill'
      ? { fill: metal.ink }
      : {
          fill: 'none',
          stroke: metal.ink,
          strokeWidth: m.width ?? 2.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        };
  return createElement(m.tag, { key, ...m.attrs, ...paint }, m.text);
}

/** A medal on its ribbon: bronze, silver or gold by level, a dark blank until earned. */
export function Medal({
  id,
  group,
  level,
  levelCount,
  variant,
  width = 72,
  className,
}: MedalProps) {
  const metal = medalMetal(level, levelCount);
  const earned = level > 0;
  const hue = MEDAL_GROUP_HUE[group];
  const cloth = earned ? `oklch(0.56 0.13 ${hue})` : metal.face;
  const stripe = earned ? `oklch(0.9 0.04 ${hue})` : metal.edge;
  const outline = medalOutline(group);

  return (
    <svg
      width={width}
      height={(width * MEDAL_VIEWBOX.height) / MEDAL_VIEWBOX.width}
      viewBox={`0 0 ${MEDAL_VIEWBOX.width} ${MEDAL_VIEWBOX.height}`}
      className={className}
      aria-hidden
    >
      <path d={MEDAL_RIBBON} fill={cloth} />
      {medalRibbonStripes(variant).map((d) => (
        <path key={d} d={d} fill={stripe} />
      ))}
      <g transform={`translate(${MEDAL_CENTRE.x} ${MEDAL_CENTRE.y})`}>
        {createElement(outline.tag, { ...outline.attrs, fill: metal.edge })}
        {createElement(outline.tag, {
          ...outline.attrs,
          fill: metal.face,
          transform: `scale(0.86)`,
        })}
        {medalEmblem(id).map((m, i) => mark(m, metal, i))}
      </g>
    </svg>
  );
}
