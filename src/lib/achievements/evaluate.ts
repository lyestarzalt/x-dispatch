import type {
  AchievementId,
  AchievementState,
  AchievementsSnapshot,
  EarnedLevel,
} from '@/types/achievements';
import type { FlightSummary } from '@/types/flightRecorder';
import { ACHIEVEMENTS, type AchievementContext, countsTowardsAchievements } from './definitions';

export interface AchievementEvaluation {
  /** Each achievement's value over the logbook as it stands. */
  values: Record<AchievementId, number>;
  /** Every level the logbook reaches, with the flight that reached it. */
  crossings: EarnedLevel[];
}

/** Reads the whole logbook once, oldest flight first, and notes the flight that reached each level. */
export function evaluateAchievements(
  flights: readonly FlightSummary[],
  context: AchievementContext
): AchievementEvaluation {
  const counted = flights
    .filter(countsTowardsAchievements)
    .sort((a, b) => a.startedAt - b.startedAt);
  const values = {} as Record<AchievementId, number>;
  const crossings: EarnedLevel[] = [];
  for (const definition of ACHIEVEMENTS) {
    const step = definition.track(context);
    let value = 0;
    let reached = 0;
    for (const flight of counted) {
      value = step(flight);
      while (reached < definition.levels.length && value >= definition.levels[reached]!) {
        reached += 1;
        crossings.push({
          id: definition.id,
          level: reached,
          at: flight.endedAt ?? flight.startedAt,
          flightId: flight.id,
        });
      }
    }
    values[definition.id] = value;
  }
  return { values, crossings };
}

/**
 * What the logbook screen shows: today's values beside the levels held on disk. A level held
 * stays held when the logbook no longer reaches it.
 */
export function achievementsSnapshot(
  values: Record<AchievementId, number>,
  earned: readonly EarnedLevel[]
): AchievementsSnapshot {
  const achievements: AchievementState[] = [];
  let hiddenLeft = 0;
  for (const definition of ACHIEVEMENTS) {
    const held = earned
      .filter((e) => e.id === definition.id && e.level >= 1 && e.level <= definition.levels.length)
      .sort((a, b) => a.level - b.level);
    const level = held.length ? held[held.length - 1]!.level : 0;
    if (definition.hidden && level === 0) {
      hiddenLeft += 1;
      continue;
    }
    achievements.push({
      id: definition.id,
      group: definition.group,
      measure: definition.measure,
      levels: definition.levels,
      value: values[definition.id] ?? 0,
      level,
      earned: held,
      hidden: definition.hidden === true,
    });
  }
  return { achievements, hiddenLeft };
}
