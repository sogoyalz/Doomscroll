// Acting on a detection: the storage, permissions, and messaging around the
// pure escalation rules in shared/intervene.ts.
//
// Kept separate from detect.ts because detection must keep working, and keep
// logging, whether or not anything is ever allowed to interrupt. That
// separation is what made a log-only phase possible, and it is worth
// preserving now that acting is wired up.

import { getInterventionById, getInterventionLog, putInterventionLog } from './db.js';
import { showDesktopNotification, type NotificationResult } from '@shared/desktop-notification.js';
import {
  isAnswerable,
  noteDecision,
  noteDelivery,
  settleHealth,
  staleEnding,
  type DeliveryChannel,
  type DeliveryReason,
} from '@shared/notification-health.js';
import {
  BREAK_DESTINATION,
  BREAK_KEY,
  isBreakActive,
  isBreakState,
  newBreak,
  type BreakState,
} from '@shared/break.js';
import {
  couldIntervene,
  levelFor,
  decideIntervention,
  EMPTY_STATE,
  recordFired,
  type InterventionState,
} from '@shared/intervene.js';
import type { PatternDetection } from '@shared/patterns.js';

type ReminderEvidence = Pick<PatternDetection,
  'detected' | 'streak' | 'windowCount' | 'recentCount' | 'category' | 'share' | 'ratio'>;
import type { InterventionLevel, InterventionLogEntry, UserSettings } from '@shared/types.js';

import { reserve } from './coordination.js';
const RETRY_KEY = 'doomscroll:interventionRetryAfter';
export const DELIVERY_RETRY_MS = 60_000;

const STATE_KEY = 'doomscroll:interventionState';

/**
 * Cooldown state lives in chrome.storage.local rather than IndexedDB.
 *
 * It is a single small record read on every reel and written rarely, which is
 * what chrome.storage is good at, and unlike the logs it is not history — it
 * is the worker's memory of what it has already said.
 */
export async function readState(): Promise<InterventionState> {
  try {
    const { [STATE_KEY]: stored } = await chrome.storage.local.get(STATE_KEY);
    if (!stored || typeof stored !== 'object') return { ...EMPTY_STATE };
    const state = stored as Partial<InterventionState>;
    return {
      lastFiredAt: Object.fromEntries(
        Object.entries(state.lastFiredAt ?? {}).filter(
          ([level, at]) =>
            ['notify', 'overlay', 'block'].includes(level) &&
            typeof at === 'number' &&
            Number.isFinite(at),
        ),
      ),
      sessionId: typeof state.sessionId === 'string' ? state.sessionId : null,
      firedInSession: Array.isArray(state.firedInSession)
        ? state.firedInSession.filter((level) => ['notify', 'overlay', 'block'].includes(level))
        : [],
    };
  } catch {
    return { ...EMPTY_STATE };
  }
}

async function writeState(state: InterventionState): Promise<void> {
  try {
    await chrome.storage.local.set({ [STATE_KEY]: state });
  } catch {
    // A cooldown that fails to persist re-allows an interruption sooner than
    // intended. Annoying, but not a reason to break the write path that
    // brought us here.
  }
}

/**
 * Considers interrupting, and does so if the rules allow.
 *
 * Returns the level actually shown, or null. Callers must not treat null as an
 * error: most reels produce null, and that is the system working.
 */
export async function maybeIntervene(
  detection: ReminderEvidence,
  settings: UserSettings,
  sessionId: string,
  tabId: number | undefined,
  now: number = Date.now(),
  documentId?: string,
  immediate = false,
): Promise<InterventionLevel | null> {
  // Nothing is read until it can matter. Two storage round trips per reel, at
  // a dozen reels a minute, for a feature that ships off and stays off for
  // anyone who never turns it on.
  const repetition = immediate && settings.repetitionEnabled &&
    !(couldIntervene(detection.detected, settings) &&
      levelFor(detection.streak, detection.windowCount, settings.interventionLevels, detection.recentCount));
  const kind = repetition ? 'repetition' : 'pattern';
  if (repetition) detection = { ...detection, category: null, streak: 0, share: 0, ratio: 0 };
  if (!repetition && !couldIntervene(detection.detected, settings)) {
    // Only a detection is worth a diagnostic row: "the rules found a pattern
    // but reminders are off" is the answer to "why did nothing appear".
    if (detection.detected) {
      await noteDecision({ kind: 'pattern', at: now, outcome: 'suppressed', reason: 'disabled' });
    }
    return null;
  }

  const [state, currentBreak] = await Promise.all([readState(), readBreak()]);
  const decision = decideIntervention({
    repetition,
    detected: detection.detected,
    streak: detection.streak,
    windowCount: detection.windowCount,
    recentCount: detection.recentCount,
    settings,
    state,
    sessionId,
    now,
    onBreak: isBreakActive(currentBreak, now),
  });

  await noteDecision({
    kind,
    at: now,
    outcome: decision.act ? 'eligible' : 'suppressed',
    reason: decision.reason,
  });
  if (!decision.act || !decision.level) return null;

  const level = decision.level;
  const { [RETRY_KEY]: storedRetry } = await chrome.storage.local.get(RETRY_KEY);
  const retryAfter: Partial<Record<InterventionLevel, number>> =
    storedRetry && typeof storedRetry === 'object' ? storedRetry : {};
  if (
    typeof retryAfter?.[level] === 'number' &&
    Number.isFinite(retryAfter[level]) &&
    now < retryAfter[level]! &&
    retryAfter[level]! - now <= DELIVERY_RETRY_MS
  ) {
    return null;
  }
  // Recorded before it is shown, and before the state is updated. If the
  // worker stops mid-delivery the row is left 'requested', and the settle
  // pass turns it into 'failed' (interrupted) rather than losing it. Writing
  // it afterwards would silently lose exactly the failures worth counting.
  const id = level === 'notify' ? `notify-${sessionId}` : crypto.randomUUID();
  const prior = level === 'notify' ? await getInterventionById(id) : undefined;
  if (prior?.deliveredAt != null) {
    await writeState(recordFired(state, level, sessionId, prior.deliveredAt));
    return null;
  }
  // A retry after a failed delivery reuses the row, but the evidence is the
  // detection being acted on now: the card describes it, so the log must too.
  // Keeping the first attempt's numbers would record one category while the
  // person was shown another.
  const entry: InterventionLogEntry = {
    ...(prior ?? {
      id,
      at: now,
      sessionId,
      level,
      deliveredAt: null,
      outcome: 'pending',
      respondedAt: null,
      breakStartedAt: null,
      breakEndedEarlyAt: null,
    }),
    // This attempt's start: the in-flight timeout is measured from it, not
    // from a failed attempt minutes earlier.
    at: now,
    repetition,
    category: detection.category,
    streak: detection.streak,
    share: detection.share,
    ratio: detection.ratio,
    deliveryState: 'requested',
    deliveryReason: null,
  };
  const releaseFailed = await reserve(kind, now, id);
  if (!releaseFailed) {
    await noteDecision({ kind, at: now, outcome: 'suppressed', reason: 'cooling-down' });
    return null;
  }
  // Persist before delivery so worker eviction cannot create a tight retry loop.
  // Failed delivery does not consume the once-per-session allowance.
  await chrome.storage.local.set({
    [RETRY_KEY]: { ...retryAfter, [level]: now + DELIVERY_RETRY_MS },
  });

  await putInterventionLog(entry);
  const channel: DeliveryChannel = level === 'notify' ? settings.reminderChannel : 'page';
  await noteDelivery({ kind, at: now, channel, state: 'requested', reason: null, ref: id });
  const delivery =
    level === 'notify'
      ? await notify(entry.id, tabId, detection, settings.reminderChannel, documentId)
      : await viaPage(tabId, entry.id, level, detection, documentId);
  await noteDelivery({
    kind,
    at: Date.now(),
    channel: delivery.channel,
    state: delivery.state,
    reason: delivery.reason,
    ref: id,
  });
  if (delivery.state === 'failed') {
    await releaseFailed();
    await putInterventionLog({
      ...entry,
      channel: delivery.channel,
      deliveryState: 'failed',
      deliveryReason: delivery.reason,
    });
    return null;
  }
  await putInterventionLog({
    ...entry,
    deliveredAt: now,
    channel: delivery.channel,
    deliveryState: delivery.state,
    deliveryReason: delivery.reason,
  });
  await writeState(recordFired(state, level, sessionId, now));
  await chrome.storage.local.set({ [RETRY_KEY]: { ...retryAfter, [level]: 0 } });

  return level;
}

interface Delivery {
  channel: DeliveryChannel;
  state: 'api-accepted' | 'rendered' | 'failed';
  /** For failures, why; for a page delivery after a refused desktop one, why desktop was not used. */
  reason: DeliveryReason | null;
}

const DESKTOP_REASONS: Record<Exclude<NotificationResult, 'accepted'>, DeliveryReason> = {
  'permission-required': 'permission-required',
  blocked: 'blocked',
  failed: 'api-failed',
};

/**
 * Desktop first when the user chose it, otherwise (or when Chrome refuses
 * it) on the page. Either way only after the originating tab confirms it is
 * still in front on a reel: a reminder about a feed the person has left is
 * noise.
 *
 * Exactly one channel ever shows a given reminder. Desktop and page are
 * tried in sequence, never together, and the page is tried only when Chrome
 * refused the desktop notification outright; an accepted desktop notification
 * that the system then hides is not retried on the page (it cannot be
 * detected, and guessing would mean two reminders).
 */
async function notify(
  id: string,
  tabId: number | undefined,
  detection: ReminderEvidence,
  channel: DeliveryChannel,
  documentId?: string,
): Promise<Delivery> {
  if (tabId === undefined) return { channel: 'page', state: 'failed', reason: 'tab-unreachable' };
  const eligible = await chrome.tabs
    .sendMessage(tabId, { type: 'PATTERN_REMINDER_READY' }, documentId ? { documentId } : {})
    .catch(() => false);
  if (eligible !== true) return { channel, state: 'failed', reason: 'tab-not-ready' };
  if (channel === 'desktop') {
    const result = await showDesktopNotification(
      'Ready for a pause?',
      detection.category === null ? 'Several recent Reels used similar wording. Would you like a short break?' :
      'Your recent Reels have leaned toward one kind of content much more than usual. Open Doomscroll to review your session.',
      id,
    );
    if (result === 'accepted') return { channel: 'desktop', state: 'api-accepted', reason: null };
    // A refused desktop notification must not mean the reminder silently
    // never appears: the page is tried, and the record says why.
    const page = await viaPage(tabId, id, 'notify', detection, documentId);
    return page.state === 'failed' ? page : { ...page, reason: DESKTOP_REASONS[result] };
  }
  return viaPage(tabId, id, 'notify', detection, documentId);
}

async function viaPage(
  tabId: number | undefined,
  id: string,
  level: InterventionLevel,
  detection: ReminderEvidence,
  documentId?: string,
): Promise<Delivery> {
  if (tabId === undefined) return { channel: 'page', state: 'failed', reason: 'tab-unreachable' };
  try {
    const reply = await chrome.tabs.sendMessage(tabId, {
      type: 'INTERVENE',
      payload: { id, level, category: detection.category, streak: detection.streak },
    }, documentId ? { documentId } : {});
    if (reply?.ok === true && reply.data?.shown === true) {
      return { channel: 'page', state: 'rendered', reason: null };
    }
    return {
      channel: 'page',
      state: 'failed',
      reason: reply?.data?.reason === 'another-reminder' ? 'another-reminder' : 'tab-not-ready',
    };
  } catch {
    // The tab closed or navigated between the reel being reported and this
    // being sent.
    return { channel: 'page', state: 'failed', reason: 'tab-unreachable' };
  }
}

/** Whether a row is still waiting for delivery or an answer. */
function isOpen(entry: InterventionLogEntry): boolean {
  return entry.outcome === 'pending' && isAnswerable(entry.deliveryState) && entry.deliveryState !== 'expired';
}

/**
 * Records what the user did about a specific interruption.
 *
 * Correlated by the record's own id, carried out to the overlay and echoed
 * back. Resolving "the most recent pending one" instead would mis-attribute a
 * dismissal to a stale row left behind when a tab was closed on an earlier
 * interruption without answering it.
 *
 * A row that already has an outcome is left alone: the first answer is the
 * real one, and a duplicate message must not rewrite it. An answer does
 * replace an inferred expiry: it is better evidence than a timeout.
 */
export async function recordOutcome(
  id: string,
  userAction: 'accepted' | 'bypassed',
  now: number = Date.now(),
  reason: DeliveryReason | null = null,
): Promise<void> {
  const entry = await getInterventionById(id);
  if (!entry || entry.outcome !== 'pending' || !isAnswerable(entry.deliveryState)) return;
  const state = userAction === 'accepted' ? 'break-taken' : 'dismissed';
  await putInterventionLog({
    ...entry,
    outcome: userAction,
    respondedAt: now,
    deliveryState: state,
    deliveryReason: reason,
  });
  await noteDelivery({ kind: entry.repetition ? 'repetition' : 'pattern', at: now, channel: entry.channel ?? 'page', state, reason, ref: id });
}

/**
 * Ends a reminder that got no answer: it expired, or it was withdrawn
 * because what it was about ended. Only an open row is changed, so a late
 * timeout after an answer, or the same report twice, changes nothing.
 */
export async function endReminder(
  id: string,
  state: 'expired' | 'cancelled' | 'failed',
  reason: DeliveryReason,
  now: number = Date.now(),
): Promise<boolean> {
  const entry = await getInterventionById(id);
  if (!entry || !isOpen(entry)) return false;
  await putInterventionLog({ ...entry, deliveryState: state, deliveryReason: reason });
  await noteDelivery({ kind: entry.repetition ? 'repetition' : 'pattern', at: now, channel: entry.channel ?? 'page', state, reason, ref: id });
  return true;
}

/**
 * Gives every reminder left open by a worker or tab that went away its
 * terminal state: still 'requested' after two minutes means delivery was
 * interrupted; shown and unanswered for thirty minutes means it expired.
 * Rows from before delivery states existed are judged by deliveredAt.
 */
export async function settleInterventions(now: number = Date.now()): Promise<number> {
  let settled = 0;
  for (const entry of await getInterventionLog(Infinity)) {
    if (!isOpen(entry)) continue;
    const current = entry.deliveryState ?? (entry.deliveredAt != null ? 'rendered' : 'requested');
    const ending = staleEnding(current, entry.deliveredAt ?? entry.at, now);
    if (!ending) continue;
    await putInterventionLog({ ...entry, deliveryState: ending.state, deliveryReason: ending.reason });
    settled++;
  }
  await settleHealth(now);
  return settled;
}

/**
 * Begins a break, and stamps the record that offered it.
 *
 * The state is written before the destination is returned, so a page that
 * navigates immediately still finds the break in place when it lands.
 */
export async function beginBreak(
  interventionId: string,
  now: number = Date.now(),
): Promise<{ goTo: string }> {
  const state = newBreak(interventionId, now);
  try {
    await chrome.storage.local.set({ [BREAK_KEY]: state });
  } catch {
    // Losing the state costs the reminder and the observation, not the break
    // itself — the page still leaves the feed, which is the substantive half.
  }

  const entry = await getInterventionById(interventionId);
  if (entry) await putInterventionLog({ ...entry, breakStartedAt: now });

  return { goTo: BREAK_DESTINATION };
}

export async function readBreak(): Promise<BreakState | null> {
  try {
    const { [BREAK_KEY]: stored } = await chrome.storage.local.get(BREAK_KEY);
    return isBreakState(stored) ? stored : null;
  } catch {
    return null;
  }
}

/**
 * Ends the current break.
 *
 * `early` distinguishes the user choosing to go back — the one finding here,
 * and the closest the ladder gets to being measured by behaviour rather than
 * by which button was pressed — from ending it for a reason that says nothing
 * about them, which today means their history being deleted underneath it.
 *
 * A break that simply runs out needs neither: it lapses at `endsAt` on its own.
 */
export async function endBreak(early: boolean, now: number = Date.now()): Promise<void> {
  const state = await readBreak();

  try {
    await chrome.storage.local.remove(BREAK_KEY);
  } catch {
    // A break that fails to clear lapses on its own at endsAt.
  }

  if (!early || !state || !isBreakActive(state, now)) return;

  const entry = await getInterventionById(state.interventionId);
  // Left alone if already stamped: the first return is the one that ended it.
  if (entry && entry.breakEndedEarlyAt === null) {
    await putInterventionLog({ ...entry, breakEndedEarlyAt: now });
  }
}
