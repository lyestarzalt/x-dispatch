/** Stable keys: they are written to disk, so a medal is renamed in the locale files, never here. */
export type AchievementId =
  | 'stripes'
  | 'clearedToLand'
  | 'greatCircle'
  | 'stayCurrent'
  | 'greaser'
  | 'inTheGroove'
  | 'deadCentre'
  | 'onTheNumbers'
  | 'captainsOnly'
  | 'thinAir'
  | 'passport'
  | 'pinsOnTheMap'
  | 'typeRatings'
  | 'nightRating'
  | 'longHaul'
  | 'returnToField'
  | 'touchAndGo'
  | 'arcticChristmas';

export type AchievementGroup = 'milestones' | 'skill' | 'places' | 'feats';

/**
 * What an achievement's value and levels are counted in: a plain count, `Seconds` of air time
 * (`airTime` summed over flights, `duration` for one flight), `NauticalMiles` or `Feet`.
 */
export type AchievementMeasure = 'count' | 'airTime' | 'duration' | 'distance' | 'elevation';

/** One level of one achievement, as written to disk the day it was earned. */
export interface EarnedLevel {
  id: string;
  /** 1 is the first level. */
  level: number;
  /** When the flight that earned it ended, epoch ms. */
  at: number;
  /** The flight that earned it; it may since have been deleted from the logbook. */
  flightId: string | null;
}

export interface AchievementState {
  id: AchievementId;
  group: AchievementGroup;
  measure: AchievementMeasure;
  /** Thresholds in the measure's unit, lowest first. */
  levels: readonly number[];
  /** Where the logbook stands today, in the measure's unit. */
  value: number;
  /** Levels held, 0 when none. Never drops, whatever happens to the logbook. */
  level: number;
  /** One entry per level held, lowest first. */
  earned: EarnedLevel[];
  /** Shown only once earned. */
  hidden: boolean;
}

export interface AchievementsSnapshot {
  /** Every achievement that may be shown: all the open ones, and the hidden ones already earned. */
  achievements: AchievementState[];
  /** Hidden achievements not yet earned. */
  hiddenLeft: number;
}
