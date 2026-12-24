// What happened to each kind of reminder, from decision to its end.
//
// "Notifications don't work" covers half a dozen different failures: the
// feature is off, the rules said not yet, the tab was not in front, Chrome
// refused the permission, the operating system silenced an accepted
// notification. Each needs a different fix, and none is visible from the
// outside. This record keeps, per reminder kind, the last decision and the
// last delivery step, so the dashboard can say which one it was.
//
// Every delivered reminder ends in exactly one terminal state. The page and
// Chrome report most endings; the worker's settle pass closes the rest (a
// worker stopped mid-delivery, a tab closed under a card) after a timeout.
//
// Privacy: enums, timestamps, counts and random reminder ids only. No category
// of the reel, no text, no tab URL. Cleared with the rest of the history.

import { createSerialQueue } from './serial.js';

export const NOTIFICATION_HEALTH_KEY = 'doomscroll:notificationHealth';

/**
 * A dashboard request to show one sample reminder on open Instagram pages.
 * Passed through storage, which content scripts already watch, so the
 * dashboard never has to look up tabs (the extension declares no tabs access).
 */
export const TEST_NOTICE_KEY = 'doomscroll:testNotice';
export const TEST_NOTICE_MAX_AGE_MS = 10_000;

/**
 * Written by the tab where a test sample was answered or timed out, so other
 * Instagram tabs showing the same sample take theirs down without recording
 * anything. Value: { id, at }.
 */
export const TEST_NOTICE_ENDED_KEY = 'doomscroll:testNoticeEnded';

export interface TestNoticeRequest {
  id: string;
  at: number;
}

/** A request fresh enough to act on, or null. Old requests are never replayed. */
export function readTestNoticeRequest(value: unknown, now = Date.now()): TestNoticeRequest | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<TestNoticeRequest>;
  if (typeof v.id !== 'string' || v.id.length === 0 || v.id.length > 64) return null;
  if (typeof v.at !== 'number' || !Number.isFinite(v.at)) return null;
  if (now - v.at > TEST_NOTICE_MAX_AGE_MS || v.at - now > TEST_NOTICE_MAX_AGE_MS) return null;
  return { id: v.id, at: v.at };
}

export type ReminderKind = 'time' | 'count' | 'daily-time' | 'daily-count' | 'pattern' | 'repetition' | 'test';
export type DeliveryChannel = 'page' | 'desktop';

/**
 * Delivery states, in the order a reminder passes through them.
 *
 * `requested`: the decision was made and delivery started.
 * `api-accepted`: Chrome took a desktop notification. The operating system
 *   may still have hidden it; this is never reported as seen.
 * `rendered`: the page confirmed the reminder is in its document.
 * Terminal: the person `dismissed`, `snoozed` or `break-taken`; it `expired`
 * with no response; it `failed` to be shown; or it was `cancelled` because the
 * situation it was about ended (tracking paused, the feed left, reminders
 * switched off, another reminder took its place).
 */
export type DeliveryState =
  | 'requested'
  | 'api-accepted'
  | 'rendered'
  | 'dismissed'
  | 'snoozed'
  | 'break-taken'
  | 'expired'
  | 'failed'
  | 'cancelled';

export const DELIVERY_STATES: readonly DeliveryState[] = [
  'requested',
  'api-accepted',
  'rendered',
  'dismissed',
  'snoozed',
  'break-taken',
  'expired',
  'failed',
  'cancelled',
];

export const TERMINAL_STATES: ReadonlySet<DeliveryState> = new Set<DeliveryState>([
  'dismissed',
  'snoozed',
  'break-taken',
  'expired',
  'failed',
  'cancelled',
]);

/** Why a reminder failed, was cancelled or ended without an answer. */
export type DeliveryReason =
  // failed
  | 'permission-required'
  | 'blocked'
  | 'api-failed'
  | 'tab-not-ready'
  | 'tab-unreachable'
  | 'no-instagram-tab'
  | 'another-reminder'
  | 'interrupted'
  // cancelled
  | 'tracking-paused'
  | 'left-feed'
  | 'reminders-off'
  | 'superseded'
  // expired / dismissed details
  | 'timed-out'
  | 'closed-by-system'
  | 'no-response'
  | 'opened-dashboard';

export const DELIVERY_REASONS: readonly DeliveryReason[] = [
  'permission-required',
  'blocked',
  'api-failed',
  'tab-not-ready',
  'tab-unreachable',
  'no-instagram-tab',
  'another-reminder',
  'interrupted',
  'tracking-paused',
  'left-feed',
  'reminders-off',
  'superseded',
  'timed-out',
  'closed-by-system',
  'no-response',
  'opened-dashboard',
];

/** Endings the page may report on its own, with the reasons each allows. */
export const PAGE_ENDINGS = {
  expired: new Set<DeliveryReason>(['timed-out']),
  cancelled: new Set<DeliveryReason>(['tracking-paused', 'left-feed', 'reminders-off', 'superseded']),
} as const;

export interface DecisionRecord {
  kind: ReminderKind;
  at: number;
  outcome: 'eligible' | 'suppressed';
  /** A fixed vocabulary (see decideIntervention), never free text. */
  reason: string | null;
}

export interface DeliveryRecord {
  kind: ReminderKind;
  at: number;
  channel: DeliveryChannel;
  state: DeliveryState;
  reason: DeliveryReason | null;
  /** The reminder's own random id, so late or repeated reports can be recognised. */
  ref?: string;
}

export interface NotificationHealth {
  decisions: Partial<Record<ReminderKind, DecisionRecord>>;
  deliveries: Partial<Record<ReminderKind, DeliveryRecord>>;
  /** Running totals since the last delete, per state reached. */
  totals: Partial<Record<DeliveryState, number>>;
}

export function emptyNotificationHealth(): NotificationHealth {
  return { decisions: {}, deliveries: {}, totals: {} };
}

const KINDS = new Set<string>(['time', 'count', 'daily-time', 'daily-count', 'pattern', 'repetition', 'test']);
const CHANNELS = new Set<string>(['page', 'desktop']);
const STATES = new Set<string>(DELIVERY_STATES);
const REASONS = new Set<string>(DELIVERY_REASONS);

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function readDecision(value: unknown): DecisionRecord | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<DecisionRecord>;
  if (!KINDS.has(v.kind as string) || !finite(v.at)) return null;
  if (v.outcome !== 'eligible' && v.outcome !== 'suppressed') return null;
  if (!(v.reason === null || (typeof v.reason === 'string' && v.reason.length <= 64))) return null;
  return { kind: v.kind!, at: v.at, outcome: v.outcome, reason: v.reason };
}

export function readDelivery(value: unknown): DeliveryRecord | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<DeliveryRecord>;
  if (!KINDS.has(v.kind as string) || !finite(v.at)) return null;
  if (!CHANNELS.has(v.channel as string) || !STATES.has(v.state as string)) return null;
  if (!(v.reason === null || REASONS.has(v.reason as string))) return null;
  if (v.ref !== undefined && !(typeof v.ref === 'string' && v.ref.length > 0 && v.ref.length <= 128)) {
    return null;
  }
  const record: DeliveryRecord = {
    kind: v.kind!,
    at: v.at,
    channel: v.channel!,
    state: v.state!,
    reason: v.reason ?? null,
  };
  if (v.ref !== undefined) record.ref = v.ref;
  return record;
}

function perKind<T extends { kind: ReminderKind }>(
  value: unknown,
  read: (item: unknown) => T | null,
): Partial<Record<ReminderKind, T>> {
  const out: Partial<Record<ReminderKind, T>> = {};
  if (!value || typeof value !== 'object') return out;
  for (const [kind, item] of Object.entries(value)) {
    const record = read(item);
    if (record && record.kind === kind) out[record.kind] = record;
  }
  return out;
}

/** Validates a stored record; anything malformed reads as empty. */
export function parseNotificationHealth(value: unknown): NotificationHealth {
  if (!value || typeof value !== 'object') return emptyNotificationHealth();
  const v = value as Partial<NotificationHealth>;
  const totals: Partial<Record<DeliveryState, number>> = {};
  if (v.totals && typeof v.totals === 'object') {
    for (const [state, count] of Object.entries(v.totals)) {
      if (STATES.has(state) && finite(count) && count >= 0) totals[state as DeliveryState] = count;
    }
  }
  return {
    decisions: perKind(v.decisions, readDecision),
    deliveries: perKind(v.deliveries, readDelivery),
    totals,
  };
}

export async function readNotificationHealth(): Promise<NotificationHealth> {
  try {
    const { [NOTIFICATION_HEALTH_KEY]: stored } = await chrome.storage.local.get(NOTIFICATION_HEALTH_KEY);
    return parseNotificationHealth(stored);
  } catch {
    return emptyNotificationHealth();
  }
}

const serializeWrite = createSerialQueue();

/** One at a time: two kinds of reminder can report together, and the second would erase the first. */
function write(update: (current: NotificationHealth) => NotificationHealth | null): Promise<void> {
  return serializeWrite(async () => {
    try {
      const next = update(await readNotificationHealth());
      if (next) await chrome.storage.local.set({ [NOTIFICATION_HEALTH_KEY]: next });
    } catch {
      // Diagnostics must never break the reminder they describe.
    }
  });
}

/**
 * Records a decision. An identical outcome and reason within a minute is not
 * rewritten: decisions repeat on every reel, and rewriting storage a dozen
 * times a minute to say the same thing is waste.
 */
export function noteDecision(record: DecisionRecord): Promise<void> {
  return write((current) => {
    const last = current.decisions[record.kind];
    if (
      last &&
      last.outcome === record.outcome &&
      last.reason === record.reason &&
      record.at - last.at < 60_000
    ) {
      return null;
    }
    return { ...current, decisions: { ...current.decisions, [record.kind]: record } };
  });
}

export function isAnswer(state: DeliveryState): boolean {
  return state === 'dismissed' || state === 'snoozed' || state === 'break-taken';
}

/**
 * Whether the state a reminder is in can still take an answer from the
 * person: anything not yet ended, plus an inferred expiry, because a real
 * answer that arrives late is better evidence than a timeout.
 */
export function isAnswerable(state: DeliveryState | undefined): boolean {
  return state === undefined || !TERMINAL_STATES.has(state) || state === 'expired';
}

/**
 * Whether a report about the reminder `next.ref` may replace `last`.
 *
 * A different reminder may, unless it is a late ending for an older reminder
 * while the current one is still open. For the same reminder a terminal state
 * is final (except that an answer replaces an expiry, a failed attempt may be
 * retried, and a sample shown in one tab outranks another tab's refusal), a
 * state is never repeated, and delivery never moves backwards. This is what
 * makes duplicate acknowledgements, late timeouts and several open Instagram
 * tabs harmless.
 */
export function mayAdvance(last: DeliveryRecord | undefined, next: DeliveryRecord): boolean {
  if (!last || !next.ref || !last.ref) return true;
  if (last.ref !== next.ref) {
    // A new reminder replaces the record. A late ending for an OLDER one
    // (its notification closed after a newer reminder appeared) must not:
    // the record would then describe a reminder that is no longer current,
    // and the open one could never be settled.
    return TERMINAL_STATES.has(last.state) || !TERMINAL_STATES.has(next.state) || next.state === 'failed';
  }
  if (last.state === next.state) return false;
  // A failed attempt is retried under the same id (one gentle reminder per session).
  if (last.state === 'failed' && next.state === 'requested') return true;
  // Several Instagram tabs answer one test: one may be busy (failed) while
  // another shows it. Shown wins, whichever report arrives first.
  // Only those two refusals: any other failure is retried through 'requested'.
  if (
    last.state === 'failed' &&
    (last.reason === 'another-reminder' || last.reason === 'no-instagram-tab') &&
    (next.state === 'rendered' || next.state === 'api-accepted')
  ) {
    return true;
  }
  if (next.state === 'failed' && (last.state === 'rendered' || last.state === 'api-accepted')) return false;
  if (TERMINAL_STATES.has(last.state)) return last.state === 'expired' && isAnswer(next.state);
  if (TERMINAL_STATES.has(next.state)) return true;
  // Only requested → api-accepted / rendered remains.
  return last.state === 'requested';
}

/** Records a delivery step and counts it, unless it repeats or contradicts an earlier report. */
export function noteDelivery(record: DeliveryRecord): Promise<void> {
  return write((current) => {
    if (!mayAdvance(current.deliveries[record.kind], record)) return null;
    return {
      ...current,
      deliveries: { ...current.deliveries, [record.kind]: record },
      totals: { ...current.totals, [record.state]: (current.totals[record.state] ?? 0) + 1 },
    };
  });
}

/** How long a reminder may stay in delivery before the worker calls it interrupted. */
export const REQUEST_TIMEOUT_MS = 2 * 60_000;
/** How long a shown reminder may go unanswered before it is counted as expired. */
export const UNANSWERED_TIMEOUT_MS = 30 * 60_000;

/**
 * The terminal state a reminder still open at `now` should be given, or null
 * while it may still legitimately end on its own.
 */
export function staleEnding(
  state: DeliveryState,
  since: number,
  now: number,
): { state: DeliveryState; reason: DeliveryReason } | null {
  if (state === 'requested' && now - since >= REQUEST_TIMEOUT_MS) {
    return { state: 'failed', reason: 'interrupted' };
  }
  if ((state === 'rendered' || state === 'api-accepted') && now - since >= UNANSWERED_TIMEOUT_MS) {
    return { state: 'expired', reason: 'no-response' };
  }
  return null;
}

/** Closes per-kind records left open by a worker or tab that went away. */
export function settleHealth(now: number = Date.now()): Promise<void> {
  return write((current) => {
    let changed = false;
    const deliveries = { ...current.deliveries };
    const totals = { ...current.totals };
    for (const record of Object.values(current.deliveries)) {
      const ending = staleEnding(record.state, record.at, now);
      if (!ending) continue;
      changed = true;
      deliveries[record.kind] = { ...record, at: now, ...ending };
      totals[ending.state] = (totals[ending.state] ?? 0) + 1;
    }
    return changed ? { ...current, deliveries, totals } : null;
  });
}

/** Plain-language delivery states for the dashboard. */
export const DELIVERY_STATE_LABELS: Record<DeliveryState, string> = {
  requested: 'being delivered',
  'api-accepted':
    'sent as a desktop notification. Your system may have hidden it, so Doomscroll cannot tell whether you saw it',
  rendered: 'showing on the Instagram page',
  dismissed: 'you dismissed it',
  snoozed: 'you snoozed it',
  'break-taken': 'you took a break',
  expired: 'it went away without a response',
  failed: 'it could not be shown',
  cancelled: 'it was withdrawn',
};

export const DELIVERY_REASON_LABELS: Record<DeliveryReason, string> = {
  'permission-required': 'desktop notifications have not been allowed for Doomscroll',
  blocked: 'Chrome is blocking notifications from Doomscroll',
  'api-failed': 'Chrome could not create the notification',
  'tab-not-ready': 'the Instagram tab was not in front or not on a Reel',
  'tab-unreachable': 'the Instagram tab had closed or moved on',
  'no-instagram-tab': 'no open Instagram page answered',
  'another-reminder': 'another reminder was already on screen',
  interrupted: 'Chrome stopped Doomscroll before it finished',
  'tracking-paused': 'tracking was paused',
  'left-feed': 'you left the Reels feed',
  'reminders-off': 'that reminder was switched off',
  superseded: 'a newer reminder replaced it',
  'timed-out': 'the card closed itself after 30 seconds',
  'closed-by-system': 'your system closed the notification',
  'no-response': 'there was no response for 30 minutes',
  'opened-dashboard': 'you opened Doomscroll from it',
};

/** One sentence for the dashboard: what happened to the latest reminder of a kind. */
export function describeDelivery(record: DeliveryRecord): string {
  const where = record.channel === 'desktop' ? 'Desktop notification' : 'On the Instagram page';
  let reason = '';
  if (record.reason) {
    // On a reminder that was shown, the reason explains why the desktop
    // notification the person chose was not used.
    reason =
      record.state === 'rendered' || isAnswer(record.state)
        ? record.channel === 'page' && DESKTOP_REASONS.has(record.reason)
          ? ` (shown here instead of on the desktop because ${DELIVERY_REASON_LABELS[record.reason]})`
          : ` (${DELIVERY_REASON_LABELS[record.reason]})`
        : ` (${DELIVERY_REASON_LABELS[record.reason]})`;
  }
  return `${where}: ${DELIVERY_STATE_LABELS[record.state]}${reason}.`;
}

/** Reasons a desktop notification can be refused, which send the reminder to the page. */
export const DESKTOP_REASONS: ReadonlySet<DeliveryReason> = new Set<DeliveryReason>([
  'permission-required',
  'blocked',
  'api-failed',
]);
