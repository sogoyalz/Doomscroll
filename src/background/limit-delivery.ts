// Showing a reminder for a limit the person set, for a session or for a day.

import { showDesktopNotification } from '@shared/desktop-notification.js';
import { noteHeld, updateLimitTrace, type HeldBack } from '@shared/limit-trace.js';
import {
  noteDecision,
  noteDelivery,
  readNotificationHealth,
  type DeliveryChannel,
  type DeliveryReason,
  type DeliveryState,
} from '@shared/notification-health.js';
import { reserve, type LimitKind } from './coordination.js';

/** What the page is told to show (checked there by reminder-message.ts). */
export type ReminderShown = ({ minutes: number } | { reels: number }) & { day?: { limit: number; firm: boolean; warning: boolean } };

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
  title?: string;
  message: string;
  show: ReminderShown;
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
    const result = await showDesktopNotification(reminder.title ?? 'Time for your Reels break?', reminder.message, id);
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

/** Asks the page whether a Reel is in front there right now. */
export async function pageReady(tabId: number, documentId: string | undefined, probe: 'TIME_REMINDER_READY' | 'PATTERN_REMINDER_READY'): Promise<boolean> {
  return (await chrome.tabs
    .sendMessage(tabId, { type: probe }, ...(documentId ? [{ documentId }] : []))
    .catch(() => false)) === true;
}

/** Records how a delivered reminder ended, on the channel it was shown on. */
export async function noteLimitEnding(
  kind: LimitKind, id: string, state: DeliveryState, reason: DeliveryReason | null,
): Promise<void> {
  const last = (await readNotificationHealth()).deliveries[kind];
  await noteDelivery({ kind, at: Date.now(), channel: last?.ref === id ? last.channel : 'page', state, reason, ref: id });
}
