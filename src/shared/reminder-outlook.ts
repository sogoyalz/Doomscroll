// Can the personalized reminder work for this person? Said plainly.
//
// It needs a history of reliable emotional labels, and many feeds never give
// enough of them. "Waiting for more history" was true of the first week and
// misleading for ever after. This looks at what the last two weeks really
// produced. It changes nothing about when a reminder fires.

import { BASELINE_WINDOW_DAYS, MIN_BASELINE_DAYS, MIN_BASELINE_SAMPLE, baselineStatus } from './patterns.js';
import { LEXICON_VERSION } from './lexicon.js';
import { evidenceDays } from './reminder-evidence.js';
import { localDateKey, startOfLocalDayBefore } from './time.js';
import type { DailyAggregate } from './types.js';

export type OutlookState =
  /** Enough history to compare with. */
  | 'ready'
  /** Too early to tell, or on the way. */
  | 'learning'
  /** Watched often enough, but too few clear labels to get there at this pace. */
  | 'unlikely'
  /** Two weeks of history with Reels on fewer days than it needs. */
  | 'few-days';

export interface ReminderOutlook {
  state: OutlookState;
  /** Days with at least one reliable label, of MIN_BASELINE_DAYS. */
  days: number;
  /** Reliable emotional labels, of MIN_BASELINE_SAMPLE. */
  sample: number;
  /** Days with any saved Reel, and the Reel views on them. */
  activeDays: number;
  viewed: number;
}

/**
 * `history` is the stored daily totals, at least the last BASELINE_WINDOW_DAYS.
 *
 * Today is left out, as in the detector. Days whose labels are still being
 * re-read after an update say nothing yet, so they count neither as history
 * nor as time that passed without labels.
 */
export function reminderOutlook(history: DailyAggregate[], now = Date.now()): ReminderOutlook {
  const { days, sample, ready } = baselineStatus(evidenceDays(history), now);
  const today = localDateKey(now);
  const watched = history.filter((day) => day.totalReels > 0 && day.date < today);
  const first = watched.reduce((earliest, day) => (day.date < earliest ? day.date : earliest), today);
  const window = Array.from({ length: BASELINE_WINDOW_DAYS }, (_, i) => localDateKey(startOfLocalDayBefore(now, i + 1)));
  const inWindow = watched.filter((day) => window.includes(day.date));
  const read = inWindow.filter((day) => day.evidence?.version === LEXICON_VERSION);
  const elapsed = window.filter((date) => date >= first).length - (inWindow.length - read.length);
  const facts = { days, sample, activeDays: read.length, viewed: read.reduce((sum, day) => sum + day.totalReels, 0) };

  if (ready) return { state: 'ready', ...facts };
  if (read.length < MIN_BASELINE_DAYS) {
    return { state: elapsed >= BASELINE_WINDOW_DAYS ? 'few-days' : 'learning', ...facts };
  }
  const inFullWindow = (count: number) => (count / elapsed) * BASELINE_WINDOW_DAYS;
  const onTheWay = inFullWindow(sample) >= MIN_BASELINE_SAMPLE && inFullWindow(days) >= MIN_BASELINE_DAYS;
  return { state: onTheWay ? 'learning' : 'unlikely', ...facts };
}

/** True when waiting is not the answer. */
export const mayNeverStart = ({ state }: Pick<ReminderOutlook, 'state'>): boolean =>
  state === 'unlikely' || state === 'few-days';

const views = (n: number) => `${n} Reel view${n === 1 ? '' : 's'}`;

/** What it needs and what it has, in the same words everywhere. */
export function outlookProgress({ days, sample }: Pick<ReminderOutlook, 'days' | 'sample'>): string {
  return (
    `Uses your previous ${BASELINE_WINDOW_DAYS} days. Counted ${Math.min(days, MIN_BASELINE_DAYS)} of ${MIN_BASELINE_DAYS} active days and ` +
    `${sample} of ${MIN_BASELINE_SAMPLE} clearly emotional Reels. A day counts only if a Reel on it had a clear label.`
  );
}

/**
 * Why it may never start, to follow words that say so. Null while waiting is a
 * fair answer.
 *
 * Never suggests watching more: the point is a limit that works today.
 */
export function outlookReason(outlook: ReminderOutlook): string | null {
  if (outlook.state === 'few-days') {
    return (
      `It needs Reels on ${MIN_BASELINE_DAYS} of the last ${BASELINE_WINDOW_DAYS} days, and you watched on ${outlook.activeDays}. ` +
      'There is no reason to watch more.'
    );
  }
  if (outlook.state === 'unlikely') {
    return (
      `Of ${views(outlook.viewed)} in the last ${BASELINE_WINDOW_DAYS} days, ${outlook.sample} had a clear emotional tone. ` +
      (outlook.sample < MIN_BASELINE_SAMPLE
        ? `It needs ${MIN_BASELINE_SAMPLE}. Labels Doomscroll is not sure of do not count.`
        : `They came on ${outlook.days} days, and ${MIN_BASELINE_DAYS} are needed.`)
    );
  }
  return null;
}

/** What to do instead, given whether a time or Reel limit is already set. */
export function outlookAdvice(hasLimit: boolean): string {
  return hasLimit
    ? 'Your time or Reel limit needs no history.'
    : 'Use a time or Reel limit instead: it needs no history.';
}
