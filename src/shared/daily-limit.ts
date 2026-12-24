// The person's own limit for a day, across all its sessions.
//
// Two small counters per day, built on what is already measured: the page's
// reports of viewing time (time-reminder.ts) and the saved views. Nothing here
// knows what a Reel was about. A day is the one the computer shows, so it
// follows time zones, and it ends at local midnight whatever the clock did.

import { addInterval, isViewingClock, type ViewingClock } from './time-reminder.js';
import { localDateKey, startOfLocalDayBefore } from './time.js';

export const DAILY_LIMIT_KEY = 'doomscroll:dailyLimit';
export const DAILY_MINUTE_CHOICES = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180] as const;
export const DAILY_REEL_CHOICES = [10, 25, 50, 100, 150, 200, 300, 500] as const;
export const DAILY_WARN_CHOICES = [50, 75, 90] as const;

/**
 * Days kept. More than today, because a flight west or a corrected clock can
 * return to a day whose reminder was already given.
 */
const KEPT_DAYS = 3;

/** One limit on one day. `target` is the limit, or later after a snooze. */
export interface DailyMark {
  limit: number;
  target: number;
  reminderId: string | null;
  delivered: boolean;
  warningId: string | null;
  warned: boolean;
}

export interface DailyDay extends ViewingClock {
  date: string;
  reels: number;
  /** Targets in milliseconds. */
  time?: DailyMark;
  count?: DailyMark;
}

export type DailyUnit = 'time' | 'count';

const whole = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const idOrNull = (id: unknown) => id === null || (typeof id === 'string' && id.length > 0 && id.length <= 128);

function isMark(value: unknown): value is DailyMark {
  const m = value as Partial<DailyMark> | null;
  return !!m && typeof m === 'object' && whole(m.limit) && whole(m.target) && idOrNull(m.reminderId) &&
    idOrNull(m.warningId) && typeof m.delivered === 'boolean' && typeof m.warned === 'boolean';
}

/** The days on record, most recently used first. A damaged day is dropped: it is rebuilt from saved views. */
export function readDailyDays(value: unknown): DailyDay[] {
  const days = (value as { days?: unknown } | undefined)?.days;
  if (!Array.isArray(days)) return [];
  return (days as (Partial<DailyDay> | null)[]).filter((day): day is DailyDay =>
    typeof day?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day.date) && whole(day.reels) &&
    (day.time === undefined || isMark(day.time)) && (day.count === undefined || isMark(day.count)) &&
    isViewingClock(day),
  ).slice(0, KEPT_DAYS);
}

/** Puts `day` first and drops the ones used longest ago. */
export function withDay(days: DailyDay[], day: DailyDay): DailyDay[] {
  return [day, ...days.filter((d) => d.date !== day.date)].slice(0, KEPT_DAYS);
}

/** A day not seen yet starts from the views already saved on it. */
export function newDay(date: string, saved: { reels: number; watchMs: number }, now: number): DailyDay {
  return { date, reels: saved.reels, spentMs: saved.watchMs, lastEnd: now, finalizedBefore: now, recentIntervals: [] };
}

/** One report, cut at local midnight: usually one part, at most two. */
export function splitAtMidnight(start: number, end: number): { date: string; start: number; end: number }[] {
  const midnight = startOfLocalDayBefore(end, 0);
  if (midnight <= start) return [{ date: localDateKey(start), start, end }];
  const before = { date: localDateKey(start), start, end: midnight };
  return midnight >= end ? [before] : [before, { date: localDateKey(end), start: midnight, end }];
}

export const addDailyTime = (day: DailyDay, start: number, end: number, now: number): DailyDay => addInterval(day, start, end, now);

/** The mark for the limit in force. Another limit starts another mark; the same limit keeps its answer. */
export function markFor(mark: DailyMark | undefined, limit: number): DailyMark {
  return mark?.limit === limit
    ? mark
    : { limit, target: limit, reminderId: null, delivered: false, warningId: null, warned: false };
}

export function dueNow(used: number, mark: DailyMark, warnPercent: number): 'limit' | 'warning' | null {
  if (used >= mark.target) return mark.delivered ? null : 'limit';
  // After the limit was reached once, a snooze is running: "close to it" is no longer news.
  if (!warnPercent || mark.warned || mark.delivered || mark.target !== mark.limit) return null;
  return used >= (mark.limit * warnPercent) / 100 ? 'warning' : null;
}

export interface DailyProgress { used: number; limit: number; left: number; reached: boolean; snoozeId: string | null }

/**
 * Today's use of one limit, for the popup. `saved` is what the day's views add
 * up to; the larger number wins, because either can be a moment behind.
 */
export function dailyProgress(
  days: DailyDay[], unit: DailyUnit, limit: number, saved: { reels: number; watchMs: number }, now: number,
): DailyProgress {
  const day = days.find((d) => d.date === localDateKey(now));
  const used = unit === 'time' ? Math.max(saved.watchMs, day?.spentMs ?? 0) : Math.max(saved.reels, day?.reels ?? 0);
  const mark = day?.[unit]?.limit === limit ? day[unit] : undefined;
  return {
    used, limit, left: Math.max(0, limit - used), reached: used >= limit,
    snoozeId: mark?.delivered ? mark.reminderId : null,
  };
}
