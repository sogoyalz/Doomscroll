import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ views: [], log: [] }));
vi.mock('../src/background/db.ts', async (original) => ({
  ...(await original()),
  countSessionViews: async (id, since) => db.views.filter((v) => v.sessionId === id && v.startedAt >= since).length,
  getInterventionById: async () => undefined,
}));
import { checkReelCount, endCountReminder, resetReelCount, respondToCount } from '../src/background/count-reminder.ts';
import { COUNT_REMINDER_KEY, readReelCount } from '../src/shared/count-reminder.ts';
import { NOTIFICATION_HEALTH_KEY } from '../src/shared/notification-health.ts';
import { getSettings, SETTINGS_KEY } from '../src/shared/settings.ts';
import { readTimeReminder } from '../src/content/reminder-message.ts';

let store, send;
const state = () => store[COUNT_REMINDER_KEY];
const shown = () => send.mock.calls.filter(([, m]) => m.type === 'SHOW_TIME_REMINDER').map(([, m]) => m);
const watch = async (count = 1, { session = 's', ago = 0 } = {}) => {
  for (let i = 0; i < count; i++) {
    const endedAt = Date.now() - ago;
    db.views.push({ sessionId: session, startedAt: endedAt - 100 });
    await checkReelCount({ sessionId: session, endedAt }, 7, 'doc');
  }
};
beforeEach(() => {
  db.views = [];
  store = { [SETTINGS_KEY]: { trackingEnabled: true, reelReminderCount: 3 } };
  send = vi.fn(async () => true);
  globalThis.chrome = {
    storage: { local: {
      get: async (keys) => structuredClone(Object.fromEntries([keys].flat().map((key) => [key, store[key]]))),
      set: async (values) => void Object.assign(store, structuredClone(values)),
      remove: async (keys) => { for (const key of [keys].flat()) delete store[key]; },
    } },
    tabs: { sendMessage: send },
  };
});

describe('Reel limit', () => {
  it('is off by default and bounded', async () => {
    for (const [saved, used] of [[undefined, 0], [9999, 500], ['x', 0], [-4, 0]]) {
      store[SETTINGS_KEY] = { reelReminderCount: saved };
      expect((await getSettings()).reelReminderCount).toBe(used);
    }
  });
  it('appears once, on the Reel that reaches the limit', async () => {
    await watch(2);
    expect(shown()).toEqual([]);
    await watch(1);
    expect(shown()).toEqual([{ type: 'SHOW_TIME_REMINDER', id: state().reminderId, reels: 3 }]);
    expect(send.mock.calls.at(-1)[2]).toEqual({ documentId: 'doc' });
    const asked = send.mock.calls.length;
    await watch(5);
    expect(send).toHaveBeenCalledTimes(asked);
    expect(shown()).toHaveLength(1);
    expect(state()).toMatchObject({ seen: 8, delivered: true });
  });
  it('does not count a view delivered twice', async () => {
    await watch(2);
    for (let i = 0; i < 5; i++) await checkReelCount({ sessionId: 's', endedAt: Date.now() }, 7);
    expect(state().seen).toBe(2);
    expect(shown()).toEqual([]);
  });
  it('does nothing when off or not tracking', async () => {
    store[SETTINGS_KEY].reelReminderCount = 0;
    await watch(5);
    store[SETTINGS_KEY] = { trackingEnabled: false, reelReminderCount: 3 };
    await watch(5);
    expect(state()).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });
  it('starts again in a new session', async () => {
    await watch(3);
    store['doomscroll:lastReminder'] = null;
    await watch(2, { session: 't' });
    expect(state()).toMatchObject({ sessionId: 't', seen: 2, delivered: false, reminderId: null });
    await watch(1, { session: 't' });
    expect(shown()).toHaveLength(2);
  });
  it('counts only from when the limit was set', async () => {
    db.views = Array.from({ length: 9 }, () => ({ sessionId: 's', startedAt: Date.now() - 5000 }));
    await resetReelCount(3, Date.now() - 1000);
    await watch(2);
    expect(state().seen).toBe(2);
    expect(shown()).toEqual([]);
    await resetReelCount(0);
    expect(state()).toBeUndefined();
  });
  it('waits while reminders are paused, or the page is not in front', async () => {
    store[SETTINGS_KEY].remindersPausedUntil = Date.now() + 60_000;
    await watch(4);
    expect(send).not.toHaveBeenCalled();
    store[SETTINGS_KEY].remindersPausedUntil = 0;
    send.mockResolvedValue(false);
    await watch(1);
    expect(shown()).toEqual([]);
    send.mockResolvedValue(true);
    await watch(1);
    expect(shown()).toEqual([expect.objectContaining({ reels: 3 })]);
  });
  it('stays due when the page refuses at the last moment', async () => {
    send.mockImplementation(async (_, m) => m.type === 'PATTERN_REMINDER_READY');
    await watch(3);
    expect(state().delivered).toBe(false);
    send.mockResolvedValue(true);
    await watch(1);
    expect(state().delivered).toBe(true);
  });
  it('does not act on a view that ended long ago', async () => {
    await watch(3, { ago: 61_000 });
    expect(send).not.toHaveBeenCalled();
  });
  it('keeps ten minutes from the time reminder', async () => {
    store['doomscroll:lastReminder'] = { kind: 'time', at: Date.now() - 9 * 60_000, id: 'other' };
    await watch(3);
    expect(shown()).toEqual([]);
    store['doomscroll:lastReminder'].at -= 2 * 60_000;
    await watch(1);
    expect(shown()).toHaveLength(1);
  });
  it('is not raised during a break', async () => {
    const { newBreak, BREAK_KEY } = await import('../src/shared/break.ts');
    store[BREAK_KEY] = newBreak('x', Date.now());
    await watch(4);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('answers', () => {
  it('snoozes for ten more, once', async () => {
    await watch(3);
    const id = state().reminderId;
    expect(await respondToCount('someone-else', 'snooze')).toBe(false);
    expect(await respondToCount(id, 'snooze')).toBe(true);
    expect(await respondToCount(id, 'snooze')).toBe(false);
    expect(store[NOTIFICATION_HEALTH_KEY].deliveries.count).toMatchObject({ state: 'snoozed', ref: id });
    await watch(9);
    expect(shown()).toHaveLength(1);
    await watch(1);
    expect(shown().at(-1)).toMatchObject({ reels: 13 });
    expect(shown().at(-1).id).not.toBe(id);
  });
  it('counts afresh after a break', async () => {
    await watch(3);
    expect(await respondToCount(state().reminderId, 'break')).toBe(true);
    expect(state()).toMatchObject({ seen: 0, target: 3, delivered: false });
    expect(state().since).toBeGreaterThan(Date.now() - 1000);
  });
  it('does not return in the session once dismissed, and records how it ended', async () => {
    await watch(3);
    const id = state().reminderId;
    expect(await endCountReminder(id, 'expired', 'timed-out')).toBe(true);
    expect(store[NOTIFICATION_HEALTH_KEY].deliveries.count).toMatchObject({ state: 'expired', reason: 'timed-out' });
    expect(await respondToCount(id, 'dismiss')).toBe(true);
    await watch(20);
    expect(shown()).toHaveLength(1);
  });
  it('still takes a break or a dismissal from a dialog left open past the session', async () => {
    const { BREAK_KEY } = await import('../src/shared/break.ts');
    await watch(3);
    const id = state().reminderId;
    state().lastEnd -= 24 * 3600_000;
    expect(await respondToCount(id, 'dismiss')).toBe(true);
    expect(store[NOTIFICATION_HEALTH_KEY].deliveries.count).toMatchObject({ state: 'dismissed', ref: id });
    expect(store[BREAK_KEY]).toBeUndefined();
    expect(await respondToCount(id, 'break')).toBe(true);
    expect(store[BREAK_KEY]).toBeDefined();
  });
  it('refuses an answer after the limit changed or the session ended', async () => {
    await watch(3);
    const id = state().reminderId;
    store[SETTINGS_KEY].reelReminderCount = 5;
    expect(await respondToCount(id, 'snooze')).toBe(false);
    store[SETTINGS_KEY].reelReminderCount = 3;
    state().lastEnd -= 24 * 3600_000;
    expect(await respondToCount(id, 'snooze')).toBe(false);
  });
});

it('ignores damaged saved progress', () => {
  for (const bad of [null, 1, {}, { limit: 3, since: 0, seen: NaN, target: 3, lastEnd: 0, delivered: false, sessionId: null, reminderId: null }]) {
    expect(readReelCount(bad)).toBeUndefined();
  }
});

it('shows only a whole number of Reels, never both limits at once', () => {
  const message = (change) => readTimeReminder({ type: 'SHOW_TIME_REMINDER', id: 'a', ...change });
  expect(message({ reels: 25 })).toEqual({ id: 'a', reels: 25 });
  for (const bad of [{ reels: 0 }, { reels: 2.5 }, { reels: '25' }, { reels: 1e9 }, { reels: 25, minutes: 1 }, {}]) expect(message(bad)).toBeNull();
});
