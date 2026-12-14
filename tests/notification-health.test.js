// Reminder delivery diagnostics (Doomscroll 2.0, notification reliability).
//
// The dashboard's "Reminder status" reads these records to say why a reminder
// did or did not appear. They hold enums and timestamps only, and must never
// break the reminder they describe.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NOTIFICATION_HEALTH_KEY,
  noteDecision,
  noteDelivery,
  parseNotificationHealth,
  readNotificationHealth,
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

describe('parseNotificationHealth', () => {
  it('reads malformed or foreign values as empty', () => {
    for (const value of [undefined, null, 7, 'x', [], { lastDecision: { kind: 'other', at: 1 } }]) {
      expect(parseNotificationHealth(value)).toEqual({ lastDecision: null, lastDelivery: null, totals: {} });
    }
  });

  it('drops unknown states, negative totals and free text', () => {
    const parsed = parseNotificationHealth({
      lastDecision: { kind: 'pattern', at: 5, outcome: 'suppressed', reason: 'x'.repeat(65) },
      lastDelivery: { kind: 'time', at: 6, channel: 'page', state: 'rendered', error: 'a caption here' },
      totals: { rendered: 3, failed: -1, seen: 9 },
    });
    expect(parsed).toEqual({ lastDecision: null, lastDelivery: null, totals: { rendered: 3 } });
  });
});

describe('noteDecision', () => {
  it('skips an identical decision within a minute and records it again after', async () => {
    await noteDecision({ kind: 'pattern', at: 1000, outcome: 'suppressed', reason: 'cooldown' });
    await noteDecision({ kind: 'pattern', at: 30_000, outcome: 'suppressed', reason: 'cooldown' });
    expect((await readNotificationHealth()).lastDecision.at).toBe(1000);
    expect(chrome.storage.local.set).toHaveBeenCalledTimes(2);

    await noteDecision({ kind: 'pattern', at: 62_000, outcome: 'suppressed', reason: 'cooldown' });
    expect((await readNotificationHealth()).lastDecision.at).toBe(62_000);
    await noteDecision({ kind: 'pattern', at: 62_500, outcome: 'eligible', reason: null });
    expect((await readNotificationHealth()).lastDecision.outcome).toBe('eligible');
  });

  it('swallows storage failures', async () => {
    chrome.storage.local.set.mockRejectedValueOnce(new Error('quota'));
    await expect(noteDecision({ kind: 'time', at: 1, outcome: 'eligible', reason: null })).resolves.toBeUndefined();
    chrome.storage.local.get.mockRejectedValueOnce(new Error('gone'));
    await expect(readNotificationHealth()).resolves.toEqual({ lastDecision: null, lastDelivery: null, totals: {} });
  });
});

describe('noteDelivery', () => {
  it('keeps the latest step and counts each final state', async () => {
    await noteDelivery({ kind: 'time', at: 1, channel: 'desktop', state: 'failed', error: 'blocked' });
    await noteDelivery({ kind: 'time', at: 2, channel: 'page', state: 'rendered', error: null });
    await noteDelivery({ kind: 'time', at: 3, channel: 'page', state: 'interacted', error: null });
    const health = await readNotificationHealth();
    expect(health.lastDelivery).toEqual({ kind: 'time', at: 3, channel: 'page', state: 'interacted', error: null });
    expect(health.totals).toEqual({ failed: 1, rendered: 1, interacted: 1 });
    expect(Object.keys(store)).toEqual([NOTIFICATION_HEALTH_KEY]);
  });
});
