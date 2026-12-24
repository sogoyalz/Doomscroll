// Reminder lifecycle records (notification reliability).
//
// The dashboard's "Reminder status" reads these records to say what happened
// to each kind of reminder. They hold enums, timestamps and random ids only,
// must never break the reminder they describe, and every reminder must end in
// one terminal state no matter how many times, or how late, it is reported.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  describeDelivery,
  mayAdvance,
  NOTIFICATION_HEALTH_KEY,
  noteDecision,
  noteDelivery,
  parseNotificationHealth,
  readNotificationHealth,
  REQUEST_TIMEOUT_MS,
  settleHealth,
  staleEnding,
  UNANSWERED_TIMEOUT_MS,
} from '../src/shared/notification-health.ts';

let store;
beforeEach(() => {
  store = {};
  globalThis.chrome = {
    storage: { local: {
      get: vi.fn(async (key) => (key in store ? { [key]: store[key] } : {})),
      set: vi.fn(async (values) => Object.assign(store, values)),
    } },
  };
});

const EMPTY = { decisions: {}, deliveries: {}, totals: {} };
const record = (state, extra = {}) => ({ kind: 'pattern', at: 1, channel: 'page', state, reason: null, ref: 'r1', ...extra });

describe('parseNotificationHealth', () => {
  it('reads malformed or foreign values as empty', () => {
    for (const value of [undefined, null, 7, 'x', [], { decisions: { pattern: { kind: 'other', at: 1 } } }]) {
      expect(parseNotificationHealth(value)).toEqual(EMPTY);
    }
  });

  it('drops unknown states, negative totals, free text and records filed under the wrong kind', () => {
    const parsed = parseNotificationHealth({
      decisions: { pattern: { kind: 'pattern', at: 5, outcome: 'suppressed', reason: 'x'.repeat(65) } },
      deliveries: {
        time: { kind: 'time', at: 6, channel: 'page', state: 'rendered', reason: 'a caption here' },
        pattern: { kind: 'time', at: 6, channel: 'page', state: 'rendered', reason: null },
        test: { kind: 'test', at: 6, channel: 'page', state: 'seen', reason: null },
      },
      totals: { rendered: 3, failed: -1, seen: 9 },
    });
    expect(parsed).toEqual({ ...EMPTY, totals: { rendered: 3 } });
  });
});

it('keeps both records when two reminders report at the same moment', async () => {
  await Promise.all([noteDelivery(record('requested')), noteDelivery(record('requested', { kind: 'time', ref: 'r2' }))]);
  const saved = await readNotificationHealth();
  expect(Object.keys(saved.deliveries).sort()).toEqual(['pattern', 'time']);
  expect(saved.totals).toEqual({ requested: 2 });
});

describe('noteDecision', () => {
  it('skips an identical decision within a minute, per kind, and records it again after', async () => {
    await noteDecision({ kind: 'pattern', at: 1000, outcome: 'suppressed', reason: 'cooling-down' });
    await noteDecision({ kind: 'pattern', at: 30_000, outcome: 'suppressed', reason: 'cooling-down' });
    expect((await readNotificationHealth()).decisions.pattern.at).toBe(1000);
    expect(chrome.storage.local.set).toHaveBeenCalledTimes(1);

    // A time decision does not overwrite the pattern one.
    await noteDecision({ kind: 'time', at: 31_000, outcome: 'eligible', reason: null });
    await noteDecision({ kind: 'pattern', at: 62_000, outcome: 'suppressed', reason: 'cooling-down' });
    const health = await readNotificationHealth();
    expect(health.decisions.pattern.at).toBe(62_000);
    expect(health.decisions.time.outcome).toBe('eligible');
  });

  it('swallows storage failures', async () => {
    chrome.storage.local.set.mockRejectedValueOnce(new Error('quota'));
    await expect(noteDecision({ kind: 'time', at: 1, outcome: 'eligible', reason: null })).resolves.toBeUndefined();
    chrome.storage.local.get.mockRejectedValueOnce(new Error('gone'));
    await expect(readNotificationHealth()).resolves.toEqual(EMPTY);
  });
});

describe('mayAdvance', () => {
  it('moves a reminder forward through delivery to one ending', () => {
    expect(mayAdvance(undefined, record('requested'))).toBe(true);
    expect(mayAdvance(record('requested'), record('rendered'))).toBe(true);
    expect(mayAdvance(record('requested'), record('api-accepted', { channel: 'desktop' }))).toBe(true);
    expect(mayAdvance(record('rendered'), record('dismissed'))).toBe(true);
    expect(mayAdvance(record('rendered'), record('expired'))).toBe(true);
  });

  it('ignores duplicates, late reports after an answer and backwards steps', () => {
    expect(mayAdvance(record('dismissed'), record('dismissed'))).toBe(false);
    expect(mayAdvance(record('dismissed'), record('expired'))).toBe(false);
    expect(mayAdvance(record('break-taken'), record('cancelled'))).toBe(false);
    expect(mayAdvance(record('rendered'), record('requested'))).toBe(false);
    expect(mayAdvance(record('snoozed'), record('rendered'))).toBe(false);
  });

  it('lets a real answer replace an inferred expiry, and a failure be retried', () => {
    expect(mayAdvance(record('expired'), record('dismissed'))).toBe(true);
    expect(mayAdvance(record('expired'), record('cancelled'))).toBe(false);
    expect(mayAdvance(record('failed'), record('requested'))).toBe(true);
    expect(mayAdvance(record('failed'), record('rendered'))).toBe(false);
  });

  it('treats a different reminder as new', () => {
    expect(mayAdvance(record('dismissed'), record('requested', { ref: 'r2' }))).toBe(true);
    expect(mayAdvance(record('rendered'), record('rendered', { ref: 'r2' }))).toBe(true);
  });

  it('ignores a late ending for an older reminder while a newer one is open', () => {
    // Desktop reminder r1 closed after page reminder r2 appeared.
    expect(mayAdvance(record('rendered', { ref: 'r2' }), record('dismissed', { ref: 'r1' }))).toBe(false);
    expect(mayAdvance(record('api-accepted', { ref: 'r2' }), record('expired', { ref: 'r1' }))).toBe(false);
    // Once the newer one has ended, the record is free again.
    expect(mayAdvance(record('dismissed', { ref: 'r2' }), record('dismissed', { ref: 'r1' }))).toBe(true);
  });

  it('lets one tab showing a test outrank another tab that was busy', () => {
    const busy = record('failed', { reason: 'another-reminder' });
    expect(mayAdvance(busy, record('rendered'))).toBe(true);
    expect(mayAdvance(record('rendered'), record('failed', { reason: 'another-reminder' }))).toBe(false);
    expect(mayAdvance(record('failed', { reason: 'no-instagram-tab' }), record('rendered'))).toBe(true);
  });
});

describe('noteDelivery', () => {
  it('keeps the latest step per kind and counts each state once', async () => {
    await noteDelivery(record('requested', { kind: 'time' }));
    await noteDelivery(record('rendered', { kind: 'time' }));
    await noteDelivery(record('snoozed', { kind: 'time' }));
    await noteDelivery(record('snoozed', { kind: 'time' })); // duplicate acknowledgement
    await noteDelivery(record('expired', { kind: 'time' })); // late timeout
    await noteDelivery(record('requested', { kind: 'pattern', ref: 'p1' }));
    const health = await readNotificationHealth();
    expect(health.deliveries.time).toMatchObject({ state: 'snoozed', ref: 'r1' });
    expect(health.deliveries.pattern).toMatchObject({ state: 'requested', ref: 'p1' });
    expect(health.totals).toEqual({ requested: 2, rendered: 1, snoozed: 1 });
    expect(Object.keys(store)).toEqual([NOTIFICATION_HEALTH_KEY]);
  });
});

describe('settling reminders left open', () => {
  it('fails a delivery interrupted mid-way and expires an unanswered reminder, only after their timeouts', () => {
    expect(staleEnding('requested', 0, REQUEST_TIMEOUT_MS - 1)).toBeNull();
    expect(staleEnding('requested', 0, REQUEST_TIMEOUT_MS)).toEqual({ state: 'failed', reason: 'interrupted' });
    expect(staleEnding('rendered', 0, UNANSWERED_TIMEOUT_MS - 1)).toBeNull();
    expect(staleEnding('api-accepted', 0, UNANSWERED_TIMEOUT_MS)).toEqual({ state: 'expired', reason: 'no-response' });
    expect(staleEnding('dismissed', 0, 10 * UNANSWERED_TIMEOUT_MS)).toBeNull();
  });

  it('closes open per-kind records and leaves ended ones alone', async () => {
    await noteDelivery(record('requested', { kind: 'pattern', at: 0 }));
    await noteDelivery(record('rendered', { kind: 'time', at: 0 }));
    await noteDelivery(record('dismissed', { kind: 'test', at: 0 }));
    await settleHealth(UNANSWERED_TIMEOUT_MS);
    const { deliveries } = await readNotificationHealth();
    expect(deliveries.pattern).toMatchObject({ state: 'failed', reason: 'interrupted' });
    expect(deliveries.time).toMatchObject({ state: 'expired', reason: 'no-response' });
    expect(deliveries.test).toMatchObject({ state: 'dismissed', at: 0 });
  });
});

describe('describeDelivery', () => {
  it('never says a desktop notification was seen, and explains a page fallback', () => {
    expect(describeDelivery(record('api-accepted', { channel: 'desktop' }))).toMatch(/cannot tell whether you saw it/);
    expect(describeDelivery(record('rendered', { reason: 'blocked' }))).toMatch(
      /instead of on the desktop because Chrome is blocking/,
    );
    expect(describeDelivery(record('cancelled', { reason: 'tracking-paused' }))).toBe(
      'On the Instagram page: it was withdrawn (tracking was paused).',
    );
  });
});
