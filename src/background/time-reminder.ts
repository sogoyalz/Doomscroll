import {
  addActiveTime,
  readTimeBudget,
  SAMPLE_MS,
  type TimeBudget,
  SNOOZE_MS,
  TIME_REMINDER_KEY,
} from '@shared/time-reminder.js';
import { showDesktopNotification } from '@shared/desktop-notification.js';
import {
  noteDecision,
  noteDelivery,
  readNotificationHealth,
  type DeliveryChannel,
  type DeliveryReason,
  type DeliveryState,
} from '@shared/notification-health.js';
import { isBreakActive } from '@shared/break.js';
import { remindersPaused } from '@shared/intervene.js';
import { DISCARD_VIEWS_BEFORE_KEY } from '@shared/pending-views.js';
import { LIMIT_TRACE_KEY, noteCounted, noteHeld, noteRefused, readLimitTrace, updateLimitTrace, type HeldBack, type RefusedReport } from '@shared/limit-trace.js';
import { getSettings } from '@shared/settings.js';
import { beginBreak, readBreak } from './intervene.js';

import { reserve } from './coordination.js';

export type LimitKind = 'time' | 'count';

/** Written down for the status page: a due reminder was not shown, and why. */
export const holdBack = (kind: LimitKind, reason: HeldBack, now = Date.now()): Promise<void> =>
  updateLimitTrace((trace) => noteHeld(trace, kind, reason, now));

/**
 * Shows a reminder for a limit the person set themselves. False means nothing
 * was shown and it is still due, so the caller tries again later.
 */
export async function deliverLimit(reminder: {
  kind: LimitKind;
  id: string;
  now: number;
  tabId: number;
  documentId?: string;
  channel: DeliveryChannel;
  message: string;
  show: { minutes: number } | { reels: number };
}): Promise<boolean> {
  const { kind, id, now, tabId, documentId } = reminder;
  const releaseFailed = await reserve(kind, now, id);
  if (!releaseFailed) {
    await noteDecision({ kind, at: now, outcome: 'suppressed', reason: 'cooling-down' });
    await holdBack(kind, 'too-soon');
    return false;
  }
  await noteDecision({ kind, at: Date.now(), outcome: 'eligible', reason: null });
  await noteDelivery({ kind, at: Date.now(), channel: reminder.channel, state: 'requested', reason: null, ref: id });
  // The page is the default and the only channel with snooze and break
  // buttons. Desktop is used when chosen; when Chrome refuses it, the page
  // is tried rather than letting the reminder silently vanish. Never both.
  let channel: DeliveryChannel = 'page';
  let desktopRefused: DeliveryReason | null = null;
  if (reminder.channel === 'desktop') {
    const result = await showDesktopNotification('Time for your Reels break?', reminder.message, id);
    if (result === 'accepted') channel = 'desktop';
    else desktopRefused = result === 'failed' ? 'api-failed' : result;
  }
  if (channel === 'page') {
    const shown = await chrome.tabs
      .sendMessage(tabId, { type: 'SHOW_TIME_REMINDER', id, ...reminder.show }, ...(documentId ? [{ documentId }] : []))
      .catch(() => false);
    if (shown !== true) {
      await releaseFailed();
      await noteDelivery({ kind, at: Date.now(), channel: 'page', state: 'failed', reason: 'tab-not-ready', ref: id });
      await holdBack(kind, 'not-shown');
      return false;
    }
  }
  await noteDelivery({
    kind,
    at: Date.now(),
    channel,
    state: channel === 'desktop' ? 'api-accepted' : 'rendered',
    reason: desktopRefused,
    ref: id,
  });
  return true;
}

/** Records how a delivered reminder ended, on the channel it was shown on. */
export async function noteLimitEnding(
  kind: LimitKind, id: string, state: DeliveryState, reason: DeliveryReason | null,
): Promise<void> {
  const last = (await readNotificationHealth()).deliveries[kind];
  await noteDelivery({ kind, at: Date.now(), channel: last?.ref === id ? last.channel : 'page', state, reason, ref: id });
}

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
  if (!settings.timeReminderMinutes) return;
  if (isBreakActive(await readBreak(), now)) return refuse('break');
  const data = await chrome.storage.local.get([TIME_REMINDER_KEY, DISCARD_VIEWS_BEFORE_KEY, LIMIT_TRACE_KEY]);
  const cutoff = data[DISCARD_VIEWS_BEFORE_KEY];
  if (cutoff !== undefined && (typeof cutoff !== 'number' || !Number.isFinite(cutoff) || start <= cutoff)) return refuse('before-delete');
  const state = addActiveTime(
    readTimeBudget(data[TIME_REMINDER_KEY]),
    settings.timeReminderMinutes,
    settings.sessionGapThresholdMs,
    start,
    end,
  );
  const due = state.spentMs >= state.targetMs && !state.delivered;
  if (due) state.reminderId ??= crypto.randomUUID();
  await chrome.storage.local.set({
    [TIME_REMINDER_KEY]: state,
    [LIMIT_TRACE_KEY]: noteCounted(readLimitTrace(data[LIMIT_TRACE_KEY], now), now),
  });
  if (!due || !state.reminderId) return;
  if (Date.now() - end > SAMPLE_MS * 2) return holdBack('time', 'late');
  // Paused: time keeps counting and the reminder stays due, so the first
  // sample after the pause ends delivers it.
  if (remindersPaused(settings, Date.now())) return holdBack('time', 'reminders-paused');
  // Recheck the originating document before presenting a reminder.
  const ready = await chrome.tabs
    .sendMessage(tabId, { type: 'TIME_REMINDER_READY' }, ...(documentId ? [{ documentId }] : []))
    .catch(() => false);
  if (ready !== true) return holdBack('time', 'page-not-ready');
  const minutes = Math.round(state.targetMs / 60000);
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
