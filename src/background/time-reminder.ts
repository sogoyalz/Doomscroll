import {
  addActiveTime,
  readTimeBudget,
  SAMPLE_MS,
  type TimeBudget,
  SNOOZE_MS,
  TIME_REMINDER_KEY,
} from '@shared/time-reminder.js';
import type { DeliveryReason } from '@shared/notification-health.js';
import { isBreakActive } from '@shared/break.js';
import { remindersPaused } from '@shared/intervene.js';
import { DISCARD_VIEWS_BEFORE_KEY } from '@shared/pending-views.js';
import { LIMIT_TRACE_KEY, noteCounted, noteRefused, readLimitTrace, updateLimitTrace, type RefusedReport } from '@shared/limit-trace.js';
import { getSettings } from '@shared/settings.js';
import type { UserSettings } from '@shared/types.js';
import { beginBreak, readBreak } from './intervene.js';

import { remindDay, tickDay, warnDay } from './daily-limit.js';
import { deliverLimit, holdBack, noteLimitEnding, pageReady } from './limit-delivery.js';

/**
 * One report of viewing time from a page, for the session's limit and the
 * day's. A daily reminder shown now also answers a session limit that is due
 * in the same moment: two dialogs about the same minutes would say it twice.
 */
export async function tickBudget(tabId: number, start: number, end: number, now = Date.now(), documentId?: string): Promise<void> {
  const refuse = (reason: RefusedReport) => updateLimitTrace((trace) => noteRefused(trace, reason, now));
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start ||
    end - start > SAMPLE_MS * 2 ||
    end > now
  )
    return refuse('invalid');
  if (now - end > SAMPLE_MS * 2) return refuse('late');
  const settings = await getSettings();
  if (!settings.trackingEnabled) return refuse('tracking-off');
  if (!settings.timeReminderMinutes && !settings.dailyMinutes) return;
  if (isBreakActive(await readBreak(), now)) return refuse('break');
  const data = await chrome.storage.local.get([TIME_REMINDER_KEY, DISCARD_VIEWS_BEFORE_KEY, LIMIT_TRACE_KEY]);
  const cutoff = data[DISCARD_VIEWS_BEFORE_KEY];
  if (cutoff !== undefined && (typeof cutoff !== 'number' || !Number.isFinite(cutoff) || start <= cutoff)) return refuse('before-delete');
  const counted = { [LIMIT_TRACE_KEY]: noteCounted(readLimitTrace(data[LIMIT_TRACE_KEY], now), now) };
  const tab = { tabId, documentId };

  if (settings.dailyMinutes) await tickDay(start, end, now);
  const state = settings.timeReminderMinutes
    ? addActiveTime(readTimeBudget(data[TIME_REMINDER_KEY]), settings.timeReminderMinutes, settings.sessionGapThresholdMs, start, end, now)
    : undefined;
  const due = !!state && state.spentMs >= state.targetMs && !state.delivered;
  if (due) state.reminderId ??= crypto.randomUUID();
  await chrome.storage.local.set({ ...(state && { [TIME_REMINDER_KEY]: state }), ...counted });

  if (settings.dailyMinutes && (await remindDay('time', settings, tab, end))) {
    if (due) await chrome.storage.local.set({ [TIME_REMINDER_KEY]: { ...state, delivered: true } });
    return;
  }
  if (due) await remindSession(state, settings, tab, now, end);
  else if (settings.dailyMinutes) await warnDay('time', settings, tab);
}

async function remindSession(
  state: TimeBudget, settings: UserSettings, { tabId, documentId }: { tabId: number; documentId?: string }, now: number, end: number,
): Promise<void> {
  if (!state.reminderId) return;
  if (Date.now() - end > SAMPLE_MS * 2) return holdBack('time', 'late');
  // Paused: time keeps counting and the reminder stays due, so the first
  // sample after the pause ends delivers it.
  if (remindersPaused(settings, Date.now())) return holdBack('time', 'reminders-paused');
  // Recheck the originating document before presenting a reminder.
  if (!(await pageReady(tabId, documentId, 'TIME_REMINDER_READY'))) return holdBack('time', 'page-not-ready');
  // The page refuses more. Snoozed past it, "you reached 180 minutes" is still true, and it still appears.
  const minutes = Math.min(180, Math.round(state.targetMs / 60000));
  if (!(await deliverLimit({
    kind: 'time', id: state.reminderId, now, tabId, documentId, channel: settings.reminderChannel,
    message: `You reached ${minutes} minute${minutes === 1 ? '' : 's'} of active Reel time. Open Doomscroll to snooze for five minutes.`,
    show: { minutes },
  }))) return;
  const delivered = { [TIME_REMINDER_KEY]: { ...state, delivered: true } };
  await chrome.storage.local.set(delivered).catch(() => chrome.storage.local.set(delivered));
}

/**
 * The reminder still in force, if this is its id. A report about it proves the
 * page showed it, even when the worker stopped before writing that down.
 */
async function currentReminder(id: string): Promise<TimeBudget | null> {
  const data = await chrome.storage.local.get(TIME_REMINDER_KEY);
  const state = readTimeBudget(data[TIME_REMINDER_KEY]);
  if (!state || state.reminderId !== id) return null;
  if (state.delivered) return state;
  const delivered = { ...state, delivered: true };
  await chrome.storage.local.set({ [TIME_REMINDER_KEY]: delivered });
  return delivered;
}

export async function respondToTimer(id: string, action: 'snooze' | 'break' | 'dismiss'): Promise<boolean> {
  if (action !== 'break' && action !== 'snooze' && action !== 'dismiss') return false;
  const state = await currentReminder(id);
  if (!state) return false;
  const settings = await getSettings();
  if (!settings.trackingEnabled || settings.timeReminderMinutes !== state.limitMinutes) return false;
  // Nothing is left to snooze once the session is over. A break or a dismissal
  // is honoured however late it comes: the dialog can stay up for hours.
  if (action === 'snooze' && Date.now() - state.lastEnd > settings.sessionGapThresholdMs) return false;
  await noteLimitEnding('time', id, action === 'break' ? 'break-taken' : action === 'snooze' ? 'snoozed' : 'dismissed', null);
  if (action === 'break') {
    await beginBreak(id);
    await chrome.storage.local.remove(TIME_REMINDER_KEY);
  } else if (action === 'snooze') {
    await chrome.storage.local.set({
      [TIME_REMINDER_KEY]: {
        ...state,
        targetMs: state.spentMs + SNOOZE_MS,
        reminderId: null,
        delivered: false,
      },
    });
  }
  // Dismissed: the reminder stays delivered, so it does not return this session.
  return true;
}

/**
 * Ends the current time reminder without an answer (the page timed it out or
 * withdrew it, or Chrome closed the desktop notification). Reports about any
 * other reminder are ignored, which also covers history deleted meanwhile.
 */
export async function endTimeReminder(
  id: string,
  state: 'expired' | 'cancelled' | 'dismissed',
  reason: DeliveryReason | null,
): Promise<boolean> {
  if (!(await currentReminder(id))) return false;
  await noteLimitEnding('time', id, state, reason);
  return true;
}
