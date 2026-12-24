// Daily limits: the same viewing time and saved views as everything else,
// added up over the day the computer shows. Call under serializeTimer.

import {
  addDailyTime,
  DAILY_LIMIT_KEY,
  dueNow,
  markFor,
  newDay,
  readDailyDays,
  splitAtMidnight,
  withDay,
  type DailyDay,
  type DailyMark,
  type DailyUnit,
} from '@shared/daily-limit.js';
import { formatDuration } from '@shared/format.js';
import { remindersPaused } from '@shared/intervene.js';
import type { DeliveryReason } from '@shared/notification-health.js';
import { SNOOZE_REELS } from '@shared/count-reminder.js';
import { SAMPLE_MS, SNOOZE_MS } from '@shared/time-reminder.js';
import { localDateKey } from '@shared/time.js';
import type { UserSettings } from '@shared/types.js';

import { savedOnDay } from './db.js';
import { beginBreak } from './intervene.js';
import { deliverLimit, holdBack, noteLimitEnding, pageReady } from './limit-delivery.js';

interface Tab { tabId: number; documentId?: string }

const read = async () => readDailyDays((await chrome.storage.local.get(DAILY_LIMIT_KEY))[DAILY_LIMIT_KEY]);
const write = (days: DailyDay[]) => chrome.storage.local.set({ [DAILY_LIMIT_KEY]: { days } });

/** Adds one report to the day, or to both days when it runs over midnight. */
export async function tickDay(start: number, end: number, now: number): Promise<void> {
  let days = await read();
  for (const part of splitAtMidnight(start, end)) {
    let day = days.find((d) => d.date === part.date);
    // The evening before matters only if it was being counted.
    if (!day && part.end < end) continue;
    day ??= newDay(part.date, await savedOnDay(part.date), part.start);
    days = withDay(days, addDailyTime(day, part.start, part.end, now));
  }
  await write(days);
}

/**
 * Brings today's totals up to what is saved. The Reel count is always read
 * from the views, so a view delivered twice cannot count twice.
 */
export async function readDay(at: number, now: number): Promise<void> {
  const days = await read();
  const date = localDateKey(now);
  const saved = await savedOnDay(date);
  const day = days.find((d) => d.date === date) ?? newDay(date, saved, at);
  await write(withDay(days, { ...day, reels: saved.reels, spentMs: Math.max(day.spentMs, saved.watchMs) }));
}

const limitOf = (unit: DailyUnit, settings: UserSettings) =>
  unit === 'time' ? settings.dailyMinutes * 60_000 : settings.dailyReels;
const usedOf = (unit: DailyUnit, day: DailyDay) => (unit === 'time' ? day.spentMs : day.reels);
const amount = (unit: DailyUnit, n: number) => (unit === 'time' ? formatDuration(n) : `${n} Reels`);

async function show(
  what: 'limit' | 'warning', unit: DailyUnit, settings: UserSettings, { tabId, documentId }: Tab,
): Promise<boolean> {
  const now = Date.now();
  const days = await read();
  const day = days.find((d) => d.date === localDateKey(now));
  if (!day) return false;
  const limit = limitOf(unit, settings);
  const mark = markFor(day[unit], limit);
  if (dueNow(usedOf(unit, day), mark, settings.dailyWarnPercent) !== what) return false;
  const kind = `daily-${unit}` as const;
  // Kept before asking, so a worker stopped in between asks again under the same id.
  const warning = what === 'warning';
  const id = (warning ? mark.warningId : mark.reminderId) ?? crypto.randomUUID();
  const save = (change: Partial<DailyMark>) =>
    write(withDay(days, { ...day, [unit]: { ...mark, ...(warning ? { warningId: id } : { reminderId: id }), ...change } }));
  await save({});
  if (remindersPaused(settings, now)) return holdBack(kind, 'reminders-paused').then(() => false);
  if (!(await pageReady(tabId, documentId, unit === 'time' ? 'TIME_REMINDER_READY' : 'PATTERN_REMINDER_READY')))
    return holdBack(kind, 'page-not-ready').then(() => false);
  const reached = warning ? usedOf(unit, day) : mark.target;
  const total = unit === 'time' ? { minutes: Math.max(1, Math.round(reached / 60_000)) } : { reels: reached };
  const delivered = await deliverLimit({
    kind, id, now, tabId, documentId, channel: settings.reminderChannel,
    title: warning ? 'Close to your daily limit' : 'Your daily Reels limit',
    message: warning
      ? `You have used ${amount(unit, reached)} of ${amount(unit, limit)} today.`
      : `You reached ${amount(unit, reached)} today. Open Doomscroll to snooze.`,
    show: { ...total, day: { limit: unit === 'time' ? settings.dailyMinutes : limit, firm: settings.dailyFirm, warning } },
  });
  if (!delivered) return false;
  const done: Partial<DailyMark> = warning ? { warned: true } : { delivered: true };
  await save(done).catch(() => save(done));
  return true;
}

/** Shows the reminder if today's limit is reached and it was not given yet. True when it was shown. */
export async function remindDay(unit: DailyUnit, settings: UserSettings, tab: Tab, end: number): Promise<boolean> {
  if (unit === 'time' && Date.now() - end > SAMPLE_MS * 2) return false;
  return show('limit', unit, settings, tab);
}

export async function warnDay(unit: DailyUnit, settings: UserSettings, tab: Tab): Promise<void> {
  if (settings.dailyWarnPercent) await show('warning', unit, settings, tab);
}

/** The limit or warning with this id, on whichever day it was given. */
async function find(id: string): Promise<{ days: DailyDay[]; day: DailyDay; unit: DailyUnit; mark: DailyMark; warning: boolean } | null> {
  const days = await read();
  for (const day of days) {
    for (const unit of ['time', 'count'] as const) {
      const mark = day[unit];
      if (mark && (mark.reminderId === id || mark.warningId === id)) return { days, day, unit, mark, warning: mark.warningId === id };
    }
  }
  return null;
}

/** Keeps the order of the days: answering an old reminder does not make its day current. */
const replace = (days: DailyDay[], day: DailyDay) => days.map((d) => (d.date === day.date ? day : d));

export async function respondToDay(id: string, action: 'snooze' | 'break' | 'dismiss', settings: UserSettings): Promise<boolean> {
  const found = await find(id);
  if (!found || !settings.trackingEnabled) return false;
  const { days, day, unit, mark, warning } = found;
  if (!warning && mark.limit !== limitOf(unit, settings)) return false;
  await noteLimitEnding(`daily-${unit}`, id, action === 'break' ? 'break-taken' : action === 'snooze' ? 'snoozed' : 'dismissed', null);
  if (action === 'break') await beginBreak(id);
  if (warning) {
    await write(replace(days, { ...day, [unit]: { ...mark, warned: true } }));
    return true;
  }
  // Answered is done for the day, unless the person chose to be asked again.
  const again = action === 'snooze' || settings.dailyFirm;
  const later = usedOf(unit, day) + (unit === 'time' ? SNOOZE_MS : SNOOZE_REELS);
  await write(replace(days, {
    ...day,
    [unit]: again ? { ...mark, target: Math.max(mark.target, later), reminderId: null, delivered: false } : { ...mark, delivered: true },
  }));
  return true;
}

/** Ends a daily reminder without an answer. It was shown, so it does not return today. */
export async function endDay(id: string, state: 'expired' | 'cancelled' | 'dismissed', reason: DeliveryReason | null): Promise<boolean> {
  const found = await find(id);
  if (!found) return false;
  const { days, day, unit, mark, warning } = found;
  await write(replace(days, { ...day, [unit]: { ...mark, ...(warning ? { warned: true } : { delivered: true }) } }));
  await noteLimitEnding(`daily-${unit}`, id, state, reason);
  return true;
}
