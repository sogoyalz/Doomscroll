import { beforeEach, describe, expect, it, vi } from 'vitest';
import { endTimeReminder, tickBudget, respondToTimer } from '../src/background/time-reminder.ts';
import { TIME_REMINDER_KEY } from '../src/shared/time-reminder.ts';
import { SETTINGS_KEY } from '../src/shared/settings.ts';
import { NOTIFICATION_HEALTH_KEY } from '../src/shared/notification-health.ts';

let store;
beforeEach(() => {
  store = { [SETTINGS_KEY]: { trackingEnabled: true, timeReminderMinutes: 1 } };
  globalThis.chrome = {
    storage: { local: {
      get: async keys => Object.fromEntries([keys].flat().map(key => [key, store[key]])),
      set: vi.fn(async values => Object.assign(store, values)),
    } },
    tabs: { sendMessage: vi.fn(async () => true) },
  };
});

it('banks a fresh-at-receipt sample after worker delay without showing a stale prompt', async () => {
  const end = Date.now() - 30000;
  store[TIME_REMINDER_KEY] = { limitMinutes: 1, spentMs: 59000, targetMs: 60000,
    lastEnd: end - 1000, delivered: false, reminderId: null };
  await tickBudget(1, end - 1000, end, end);
  expect(store[TIME_REMINDER_KEY]).toMatchObject({ spentMs: 60000, delivered: false });
  expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();
});

it('retries a failed write and counts the interval once', async () => {
  const end = Date.now();
  chrome.storage.local.set.mockRejectedValueOnce(new Error('quota'));
  await expect(tickBudget(1, end - 1000, end, end)).rejects.toThrow('quota');
  await tickBudget(1, end - 1000, end, end);
  await tickBudget(1, end - 1000, end, end);
  expect(store[TIME_REMINDER_KEY].spentMs).toBe(1000);
});

it('is finished once it was shown: later time in the session asks the page nothing', async () => {
  const end = Date.now();
  store[TIME_REMINDER_KEY] = { limitMinutes: 1, spentMs: 60000, targetMs: 60000,
    lastEnd: end - 1000, delivered: true, reminderId: 'shown' };
  await tickBudget(1, end - 1000, end, end);
  expect(store[TIME_REMINDER_KEY]).toMatchObject({ spentMs: 61000, delivered: true, reminderId: 'shown' });
  expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();
  expect(store[NOTIFICATION_HEALTH_KEY]).toBeUndefined();
});

it('still appears in a session snoozed past three hours', async () => {
  const { readTimeReminder } = await import('../src/content/reminder-message.ts');
  chrome.tabs.sendMessage = vi.fn(async (_tab, message) => message.type !== 'SHOW_TIME_REMINDER' || readTimeReminder(message) !== null);
  const end = Date.now();
  store[TIME_REMINDER_KEY] = { limitMinutes: 1, spentMs: 185 * 60_000, targetMs: 185 * 60_000,
    lastEnd: end - 1000, delivered: false, reminderId: null };
  await tickBudget(1, end - 1000, end, end);
  expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
});

it('keeps counting after the computer’s clock was set back', async () => {
  const end = Date.now();
  // An hour ahead: until the fix, no time was added for that whole hour.
  store[TIME_REMINDER_KEY] = { limitMinutes: 1, spentMs: 59000, targetMs: 60000, lastEnd: end + 3600_000,
    finalizedBefore: end + 3580_000, recentIntervals: [], delivered: false, reminderId: null };
  await tickBudget(1, end - 5000, end, end);
  expect(store[TIME_REMINDER_KEY]).toMatchObject({ spentMs: 64000, delivered: true });
});

it('falls back to the page and applies a snooze only once', async () => {
  const end = Date.now();
  store[TIME_REMINDER_KEY] = { limitMinutes: 1, spentMs: 59000, targetMs: 60000,
    lastEnd: end - 1000, delivered: false, reminderId: null };
  await tickBudget(1, end - 1000, end, end);
  const { reminderId } = store[TIME_REMINDER_KEY];
  expect(chrome.tabs.sendMessage).toHaveBeenLastCalledWith(1,
    expect.objectContaining({ type: 'SHOW_TIME_REMINDER', id: reminderId }));
  expect(await respondToTimer(reminderId, 'snooze')).toBe(true);
  expect(await respondToTimer(reminderId, 'snooze')).toBe(false);
});

it('takes a late break from a dialog left open past the session, but not a late snooze', async () => {
  const { BREAK_KEY } = await import('../src/shared/break.ts');
  chrome.storage.local.remove = async keys => { for (const key of [keys].flat()) delete store[key]; };
  await import('fake-indexeddb/auto');
  store[TIME_REMINDER_KEY] = { limitMinutes: 1, spentMs: 60000, targetMs: 60000,
    lastEnd: Date.now() - 3600_000, delivered: true, reminderId: 'left-open' };
  expect(await respondToTimer('left-open', 'snooze')).toBe(false);
  expect(store[BREAK_KEY]).toBeUndefined();
  expect(await respondToTimer('left-open', 'break')).toBe(true);
  expect(store[BREAK_KEY]).toBeDefined();
  expect(store[TIME_REMINDER_KEY]).toBeUndefined();
  expect(store[NOTIFICATION_HEALTH_KEY].deliveries.time).toMatchObject({ state: 'break-taken', ref: 'left-open' });
});

describe('delivery channel and lifecycle', () => {
  const due = () => {
    const end = Date.now();
    store[TIME_REMINDER_KEY] = { limitMinutes: 1, spentMs: 59000, targetMs: 60000,
      lastEnd: end - 1000, delivered: false, reminderId: null };
    return end;
  };
  const notifications = (permission, create = async () => 'id') => ({
    getPermissionLevel: async () => permission,
    create: vi.fn(create),
  });
  const health = () => store[NOTIFICATION_HEALTH_KEY];

  it('records a page reminder as rendered only when the page says it is showing', async () => {
    const end = due();
    await tickBudget(1, end - 1000, end, end);
    const { reminderId } = store[TIME_REMINDER_KEY];
    expect(health().deliveries.time).toMatchObject({ kind: 'time', channel: 'page', state: 'rendered', ref: reminderId });
    expect(health().decisions.time).toMatchObject({ kind: 'time', outcome: 'eligible' });
    expect(health().totals).toEqual({ requested: 1, rendered: 1 });
  });

  it('keeps the reminder due and records why when the page cannot show it, then retries', async () => {
    chrome.tabs.sendMessage = vi.fn(async (_tab, message) => message.type === 'TIME_REMINDER_READY');
    const end = due();
    await tickBudget(1, end - 1000, end, end);
    expect(store[TIME_REMINDER_KEY].delivered).toBe(false);
    expect(health().deliveries.time).toMatchObject({ state: 'failed', reason: 'tab-not-ready' });
    chrome.tabs.sendMessage = vi.fn(async () => true);
    await tickBudget(1, end, end + 1000, end + 1000);
    expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
    expect(health().deliveries.time).toMatchObject({ state: 'rendered' });
  });

  it('reports a desktop notification as accepted, never as seen, and does not also show it on the page', async () => {
    store[SETTINGS_KEY] = { trackingEnabled: true, timeReminderMinutes: 1, reminderChannel: 'desktop' };
    chrome.notifications = notifications('granted');
    chrome.runtime = { getURL: (p) => p };
    const end = due();
    await tickBudget(1, end - 1000, end, end);
    expect(chrome.notifications.create).toHaveBeenCalledOnce();
    expect(chrome.tabs.sendMessage).not.toHaveBeenCalledWith(1, expect.objectContaining({ type: 'SHOW_TIME_REMINDER' }));
    expect(health().deliveries.time).toMatchObject({ channel: 'desktop', state: 'api-accepted', reason: null });
    expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
  });

  it('shows it on the page once when Chrome blocks desktop notifications, and says why', async () => {
    store[SETTINGS_KEY] = { trackingEnabled: true, timeReminderMinutes: 1, reminderChannel: 'desktop' };
    chrome.notifications = notifications('denied');
    const end = due();
    await tickBudget(1, end - 1000, end, end);
    const shows = chrome.tabs.sendMessage.mock.calls.filter(([, m]) => m.type === 'SHOW_TIME_REMINDER');
    expect(shows).toHaveLength(1);
    expect(health().deliveries.time).toMatchObject({ channel: 'page', state: 'rendered', reason: 'blocked' });
  });

  it('records snooze, break and dismiss as distinct endings, once, and refuses unknown actions', async () => {
    const end = due();
    await tickBudget(1, end - 1000, end, end);
    const { reminderId } = store[TIME_REMINDER_KEY];
    expect(await respondToTimer(reminderId, 'ignore')).toBe(false);
    expect(health().totals.snoozed).toBeUndefined();
    expect(await respondToTimer(reminderId, 'dismiss')).toBe(true);
    expect(health().deliveries.time).toMatchObject({ state: 'dismissed', ref: reminderId });
    // Dismissed stays delivered: it does not come back this session.
    expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
    // A second answer for the same reminder (another tab, the popup) changes nothing.
    expect(await respondToTimer(reminderId, 'snooze')).toBe(true);
    expect(health().deliveries.time.state).toBe('dismissed');
    expect(health().totals).toEqual({ requested: 1, rendered: 1, dismissed: 1 });
  });

  it('ends a reminder the page withdrew, but only the reminder still in force', async () => {
    const end = due();
    await tickBudget(1, end - 1000, end, end);
    const { reminderId } = store[TIME_REMINDER_KEY];
    expect(await endTimeReminder('some-other-id', 'cancelled', 'tracking-paused')).toBe(false);
    expect(await endTimeReminder(reminderId, 'cancelled', 'tracking-paused')).toBe(true);
    expect(health().deliveries.time).toMatchObject({ state: 'cancelled', reason: 'tracking-paused' });
    // History deleted: the budget is gone, so a late report is ignored.
    delete store[TIME_REMINDER_KEY];
    expect(await endTimeReminder(reminderId, 'expired', 'timed-out')).toBe(false);
  });
});

it('holds a due time reminder while reminders are paused, then delivers it after', async () => {
  const end = Date.now();
  store[SETTINGS_KEY] = { trackingEnabled: true, timeReminderMinutes: 1, remindersPausedUntil: end + 60_000 };
  store[TIME_REMINDER_KEY] = { limitMinutes: 1, spentMs: 59000, targetMs: 60000,
    lastEnd: end - 1000, delivered: false, reminderId: null };
  await tickBudget(1, end - 1000, end, end);
  // Time still counts and the reminder stays due; nothing is shown.
  expect(store[TIME_REMINDER_KEY]).toMatchObject({ spentMs: 60000, delivered: false });
  expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();

  store[SETTINGS_KEY] = { trackingEnabled: true, timeReminderMinutes: 1, remindersPausedUntil: end - 1 };
  const later = Date.now();
  await tickBudget(1, later - 1000, later, later);
  expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(1, expect.objectContaining({ type: 'SHOW_TIME_REMINDER' }));
  expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
});
