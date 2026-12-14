// What happened to the most recent reminder, step by step.
//
// "Notifications don't work" covers half a dozen different failures: the
// feature is off, the rules said not yet, the tab was not in front, Chrome
// refused the permission, the operating system silenced an accepted
// notification. Each needs a different fix, and none is visible from the
// outside. This record keeps the last decision and the last delivery attempt
// so the dashboard can say which one it was.
//
// Privacy: enums, timestamps and counts only. No category of the reel, no
// text, no tab URL. Cleared with the rest of the history.

export const NOTIFICATION_HEALTH_KEY = 'doomscroll:notificationHealth';

/**
 * A dashboard request to show one sample reminder on open Instagram pages.
 * Passed through storage, which content scripts already watch, so the
 * dashboard never has to look up tabs (the extension declares no tabs access).
 */
export const TEST_NOTICE_KEY = 'doomscroll:testNotice';
export const TEST_NOTICE_MAX_AGE_MS = 10_000;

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

export type ReminderKind = 'time' | 'pattern' | 'test';
export type DeliveryChannel = 'page' | 'desktop';

/**
 * Delivery states, in the order a reminder passes through them.
 *
 * `api-accepted` is as far as a desktop notification can be followed: Chrome
 * took it, and the operating system may still have hidden it. `rendered` is
 * the page confirming the card is in its document. Neither means the person
 * read it; only `interacted` is a response from them.
 */
export type DeliveryState =
  | 'requested'
  | 'api-accepted'
  | 'rendered'
  | 'interacted'
  | 'failed'
  | 'expired';

/** Why a delivery attempt failed, as a fixed vocabulary. */
export type DeliveryError =
  | 'permission-required'
  | 'blocked'
  | 'api-failed'
  | 'tab-not-ready'
  | 'tab-unreachable'
  | 'no-instagram-tab';

export interface DecisionRecord {
  kind: ReminderKind;
  at: number;
  outcome: 'eligible' | 'suppressed';
  /** A suppression reason from the rules, or null when eligible. */
  reason: string | null;
}

export interface DeliveryRecord {
  kind: ReminderKind;
  at: number;
  channel: DeliveryChannel;
  state: DeliveryState;
  error: DeliveryError | null;
}

export interface NotificationHealth {
  lastDecision: DecisionRecord | null;
  lastDelivery: DeliveryRecord | null;
  /** Running totals since the last delete, per final state. */
  totals: Partial<Record<DeliveryState, number>>;
}

export const EMPTY_NOTIFICATION_HEALTH: NotificationHealth = {
  lastDecision: null,
  lastDelivery: null,
  totals: {},
};

const KINDS = new Set(['time', 'pattern', 'test']);
const CHANNELS = new Set(['page', 'desktop']);
const STATES = new Set(['requested', 'api-accepted', 'rendered', 'interacted', 'failed', 'expired']);
const ERRORS = new Set([
  'permission-required',
  'blocked',
  'api-failed',
  'tab-not-ready',
  'tab-unreachable',
  'no-instagram-tab',
]);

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

function readDelivery(value: unknown): DeliveryRecord | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<DeliveryRecord>;
  if (!KINDS.has(v.kind as string) || !finite(v.at)) return null;
  if (!CHANNELS.has(v.channel as string) || !STATES.has(v.state as string)) return null;
  if (!(v.error === null || ERRORS.has(v.error as string))) return null;
  return { kind: v.kind!, at: v.at, channel: v.channel!, state: v.state!, error: v.error ?? null };
}

/** Validates a stored record; anything malformed reads as empty. */
export function parseNotificationHealth(value: unknown): NotificationHealth {
  if (!value || typeof value !== 'object') return { ...EMPTY_NOTIFICATION_HEALTH, totals: {} };
  const v = value as Partial<NotificationHealth>;
  const totals: Partial<Record<DeliveryState, number>> = {};
  if (v.totals && typeof v.totals === 'object') {
    for (const [state, count] of Object.entries(v.totals)) {
      if (STATES.has(state) && finite(count) && count >= 0) totals[state as DeliveryState] = count;
    }
  }
  return { lastDecision: readDecision(v.lastDecision), lastDelivery: readDelivery(v.lastDelivery), totals };
}

export async function readNotificationHealth(): Promise<NotificationHealth> {
  try {
    const { [NOTIFICATION_HEALTH_KEY]: stored } = await chrome.storage.local.get(NOTIFICATION_HEALTH_KEY);
    return parseNotificationHealth(stored);
  } catch {
    return { ...EMPTY_NOTIFICATION_HEALTH, totals: {} };
  }
}

async function write(update: (current: NotificationHealth) => NotificationHealth): Promise<void> {
  try {
    const next = update(await readNotificationHealth());
    await chrome.storage.local.set({ [NOTIFICATION_HEALTH_KEY]: next });
  } catch {
    // Diagnostics must never break the reminder they describe.
  }
}

/**
 * Records a decision. An identical outcome and reason to the last one only
 * refreshes nothing: decisions repeat on every reel, and rewriting storage a
 * dozen times a minute to say the same thing is waste.
 */
export function noteDecision(record: DecisionRecord): Promise<void> {
  return write((current) => {
    const last = current.lastDecision;
    if (
      last &&
      last.kind === record.kind &&
      last.outcome === record.outcome &&
      last.reason === record.reason &&
      record.at - last.at < 60_000
    ) {
      return current;
    }
    return { ...current, lastDecision: record };
  });
}

/** Records a delivery step and counts it. */
export function noteDelivery(record: DeliveryRecord): Promise<void> {
  return write((current) => ({
    ...current,
    lastDelivery: record,
    totals: { ...current.totals, [record.state]: (current.totals[record.state] ?? 0) + 1 },
  }));
}

/** Plain-language delivery states for the dashboard. */
export const DELIVERY_STATE_LABELS: Record<DeliveryState, string> = {
  requested: 'Requested',
  'api-accepted': 'Accepted by Chrome (the system may still hide it)',
  rendered: 'Shown on the Instagram page',
  interacted: 'You responded',
  failed: 'Not delivered',
  expired: 'Expired before it could be shown',
};

export const DELIVERY_ERROR_LABELS: Record<DeliveryError, string> = {
  'permission-required': 'Notification permission has not been granted',
  blocked: 'Chrome reports notifications are blocked',
  'api-failed': 'Chrome could not create the notification',
  'tab-not-ready': 'The Instagram tab was not in front or not on a Reel',
  'tab-unreachable': 'The Instagram tab could not be reached',
  'no-instagram-tab': 'No open Instagram page answered',
};
