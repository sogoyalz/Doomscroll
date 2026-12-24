// The session's time budget, shared by all Reel tabs, and the clock that the
// daily limit uses as well. Intervals can overlap on focus changes.
export const TIME_REMINDER_KEY = 'doomscroll:timeReminder';
export const SAMPLE_MS = 5000;
export const SNOOZE_MS = 5 * 60000;

/** Time in front of Reels, merged from reports that may overlap or arrive out of order. */
export interface ViewingClock {
  spentMs: number;
  lastEnd: number;
  // Before this boundary, the total is final. Older budgets only stored lastEnd.
  finalizedBefore?: number;
  recentIntervals?: [number, number][];
}

export interface TimeBudget extends ViewingClock {
  limitMinutes: number;
  targetMs: number;
  reminderId: string | null;
  delivered: boolean;
}

/** Checks the clock part of anything stored. */
export function isViewingClock(state: Partial<ViewingClock>): state is ViewingClock {
  if (![state.spentMs, state.lastEnd].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) return false;
  return (state.finalizedBefore === undefined) === (state.recentIntervals === undefined) && !(
    state.recentIntervals !== undefined &&
    (!Array.isArray(state.recentIntervals) ||
      !Number.isFinite(state.finalizedBefore) ||
      !state.recentIntervals.every(
        (pair, index, pairs) => Array.isArray(pair) && pair.length === 2 &&
          pair.every(Number.isFinite) && pair[0] < pair[1] && pair[0] >= state.finalizedBefore! &&
          pair[1] <= state.lastEnd! && (!index || pairs[index - 1]![1] < pair[0]),
      ))
  );
}

export function readTimeBudget(value: unknown): TimeBudget | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const state = value as Partial<TimeBudget>;
  if (
    ![state.limitMinutes, state.targetMs].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0) ||
    typeof state.delivered !== 'boolean' ||
    !(state.reminderId === null || typeof state.reminderId === 'string') ||
    !isViewingClock(state)
  )
    return undefined;
  return state as TimeBudget;
}

/**
 * Adds one report, received at `now`. Time already covered by another tab's
 * report is not added again.
 */
export function addInterval<T extends ViewingClock>(clock: T, start: number, end: number, now = Infinity): T {
  // Saved time that ends in the future means the computer's clock was set
  // back. The boundary below would refuse all new time until it caught up, so
  // it starts again from this report. What was already counted stays.
  const state = clock.lastEnd > now
    ? { ...clock, lastEnd: start, finalizedBefore: start, recentIntervals: [] }
    : clock;
  const lastEnd = Math.max(end, state.lastEnd);
  // A report is at most two periods late and two periods long.
  const finalizedBefore = Math.max(state.finalizedBefore ?? state.lastEnd, lastEnd - 4 * SAMPLE_MS);
  const intervals: [number, number][] = [];
  let left = Math.max(start, finalizedBefore);
  let right = end;
  let added = Math.max(0, right - left);
  for (const [from, to] of state.recentIntervals ?? []) {
    if (to <= finalizedBefore) continue;
    const begin = Math.max(from, finalizedBefore);
    if (end <= finalizedBefore || to < left || begin > right) {
      intervals.push([begin, to]);
    } else {
      added -= Math.max(0, Math.min(end, to) - Math.max(start, begin));
      left = Math.min(left, begin);
      right = Math.max(right, to);
    }
  }
  if (right > left && end > finalizedBefore) intervals.push([left, right]);
  return {
    ...state,
    spentMs: state.spentMs + added,
    lastEnd,
    finalizedBefore,
    recentIntervals: intervals.sort((a, b) => a[0] - b[0]),
  };
}

export function addActiveTime(
  previous: TimeBudget | undefined,
  limitMinutes: number,
  gapMs: number,
  start: number,
  end: number,
  now = Infinity,
): TimeBudget {
  return addInterval(
    previous && previous.limitMinutes === limitMinutes && start - previous.lastEnd <= gapMs
      ? previous
      : {
          limitMinutes,
          spentMs: 0,
          targetMs: limitMinutes * 60000,
          lastEnd: start,
          finalizedBefore: 0,
          recentIntervals: [],
          reminderId: null,
          delivered: false,
        },
    start,
    end,
    now,
  );
}
