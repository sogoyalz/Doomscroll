import { isBreakActive } from '@shared/break.js';
import { COUNT_REMINDER_KEY, newReelCount, readReelCount, SNOOZE_REELS, type ReelCount } from '@shared/count-reminder.js';
import { remindersPaused } from '@shared/intervene.js';
import type { DeliveryReason } from '@shared/notification-health.js';
import { noteView, updateLimitTrace } from '@shared/limit-trace.js';
import { getSettings } from '@shared/settings.js';

import { countSessionViews } from './db.js';
import { beginBreak, readBreak } from './intervene.js';
import { deliverLimit, holdBack, noteLimitEnding } from './time-reminder.js';

/** Older views say nothing about now. Longer than a slow analysis; the page is asked as well. */
const FRESH_MS = 60_000;

async function read(): Promise<ReelCount | undefined> {
  return readReelCount((await chrome.storage.local.get(COUNT_REMINDER_KEY))[COUNT_REMINDER_KEY]);
}

const write = (state: ReelCount) => chrome.storage.local.set({ [COUNT_REMINDER_KEY]: state });

/** The limit changed: count from now, or not at all. */
export async function resetReelCount(limit: number, now = Date.now()): Promise<void> {
  if (limit) await write(newReelCount(limit, now));
  else await chrome.storage.local.remove(COUNT_REMINDER_KEY);
}

/** After a view is saved. The total is read from saved views, so a repeated delivery cannot count twice. */
export async function checkReelCount(
  view: { sessionId: string; endedAt: number },
  tabId: number,
  documentId?: string,
  now = Date.now(),
): Promise<void> {
  if (view.endedAt > now || now - view.endedAt > FRESH_MS) return;
  const settings = await getSettings();
  const limit = settings.reelReminderCount;
  if (!settings.trackingEnabled || !limit) return;
  if (isBreakActive(await readBreak(), now)) return;
  const stored = await read();
  const previous = stored?.limit === limit ? stored : undefined;
  const state = previous?.sessionId === view.sessionId
    ? previous
    : newReelCount(limit, previous?.since ?? 0, view.sessionId);
  state.seen = await countSessionViews(view.sessionId, state.since);
  state.lastEnd = Math.max(state.lastEnd, view.endedAt);
  const due = state.seen >= state.target && !state.delivered;
  if (due) state.reminderId ??= crypto.randomUUID();
  await write(state);
  await updateLimitTrace((trace) => noteView(trace, now));
  // Held back while paused; the next view after the pause delivers it.
  if (!due || !state.reminderId) return;
  if (remindersPaused(settings, now)) return holdBack('count', 'reminders-paused');
  const ready = await chrome.tabs
    .sendMessage(tabId, { type: 'PATTERN_REMINDER_READY' }, ...(documentId ? [{ documentId }] : []))
    .catch(() => false);
  if (ready !== true) return holdBack('count', 'page-not-ready');
  const delivered = await deliverLimit({
    kind: 'count', id: state.reminderId, now, tabId, documentId, channel: settings.reminderChannel,
    message: `You reached ${state.target} Reels. Open Doomscroll to snooze for ${SNOOZE_REELS} more.`,
    show: { reels: state.target },
  });
  if (!delivered) return;
  await write({ ...state, delivered: true }).catch(() => write({ ...state, delivered: true }));
}

/** As for the time reminder: a report about it proves the page showed it. */
async function currentCount(id: string): Promise<ReelCount | null> {
  const state = await read();
  if (!state || state.reminderId !== id) return null;
  if (state.delivered) return state;
  const delivered = { ...state, delivered: true };
  await write(delivered);
  return delivered;
}

export async function respondToCount(id: string, action: 'snooze' | 'break' | 'dismiss'): Promise<boolean> {
  const state = await currentCount(id);
  if (!state) return false;
  const settings = await getSettings();
  if (!settings.trackingEnabled || settings.reelReminderCount !== state.limit) return false;
  // Nothing is left to snooze once the session is over. A break or a dismissal is honoured however late it comes.
  if (action === 'snooze' && Date.now() - state.lastEnd > settings.sessionGapThresholdMs) return false;
  await noteLimitEnding('count', id, action === 'break' ? 'break-taken' : action === 'snooze' ? 'snoozed' : 'dismissed', null);
  if (action === 'break') {
    await beginBreak(id);
    await write(newReelCount(state.limit, Date.now()));
  } else if (action === 'snooze') {
    await write({ ...state, target: state.seen + SNOOZE_REELS, reminderId: null, delivered: false });
  }
  return true;
}

export async function endCountReminder(
  id: string, state: 'expired' | 'cancelled' | 'dismissed', reason: DeliveryReason | null,
): Promise<boolean> {
  if (!(await currentCount(id))) return false;
  await noteLimitEnding('count', id, state, reason);
  return true;
}
