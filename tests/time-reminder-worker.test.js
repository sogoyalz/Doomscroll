import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tickBudget, respondToTimer } from '../src/background/time-reminder.ts';
import { TIME_REMINDER_KEY } from '../src/shared/time-reminder.ts';
import { SETTINGS_KEY } from '../src/shared/settings.ts';
import { NOTIFICATION_HEALTH_KEY } from '../src/shared/notification-health.ts';

let store;
beforeEach(() => {
  store = { [SETTINGS_KEY]: { timeReminderMinutes: 1 } };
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

describe('delivery channel and diagnostics', () => {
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

  it('records a page reminder as rendered only when the page says it is showing', async () => {
    const end = due();
    await tickBudget(1, end - 1000, end, end);
    expect(store[NOTIFICATION_HEALTH_KEY].lastDelivery).toMatchObject({ kind: 'time', channel: 'page', state: 'rendered' });
    expect(store[NOTIFICATION_HEALTH_KEY].lastDecision).toMatchObject({ kind: 'time', outcome: 'eligible' });
  });

  it('keeps the reminder due and records why when the page cannot show it', async () => {
    chrome.tabs.sendMessage = vi.fn(async (_tab, message) => message.type === 'TIME_REMINDER_READY');
    const end = due();
    await tickBudget(1, end - 1000, end, end);
    expect(store[TIME_REMINDER_KEY].delivered).toBe(false);
    expect(store[NOTIFICATION_HEALTH_KEY].lastDelivery).toMatchObject({ state: 'failed', error: 'tab-not-ready' });
  });

  it('reports a desktop notification as accepted, never as seen', async () => {
    store[SETTINGS_KEY] = { timeReminderMinutes: 1, reminderChannel: 'desktop' };
    chrome.notifications = notifications('granted');
    chrome.runtime = { getURL: (p) => p };
    const end = due();
    await tickBudget(1, end - 1000, end, end);
    expect(chrome.notifications.create).toHaveBeenCalledOnce();
    expect(chrome.tabs.sendMessage).not.toHaveBeenCalledWith(1, expect.objectContaining({ type: 'SHOW_TIME_REMINDER' }));
    expect(store[NOTIFICATION_HEALTH_KEY].lastDelivery).toMatchObject({ channel: 'desktop', state: 'api-accepted' });
    expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
  });

  it('falls back to the page when Chrome blocks desktop notifications, and records both', async () => {
    store[SETTINGS_KEY] = { timeReminderMinutes: 1, reminderChannel: 'desktop' };
    chrome.notifications = notifications('denied');
    const end = due();
    await tickBudget(1, end - 1000, end, end);
    expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(1, expect.objectContaining({ type: 'SHOW_TIME_REMINDER' }));
    expect(store[NOTIFICATION_HEALTH_KEY].totals).toEqual({ failed: 1, rendered: 1 });
    expect(store[NOTIFICATION_HEALTH_KEY].lastDelivery).toMatchObject({ channel: 'page', state: 'rendered' });
  });

  it('records an interaction only for a valid action on a delivered reminder', async () => {
    const end = due();
    await tickBudget(1, end - 1000, end, end);
    const { reminderId } = store[TIME_REMINDER_KEY];
    expect(await respondToTimer(reminderId, 'dismiss')).toBe(false);
    expect(store[NOTIFICATION_HEALTH_KEY].totals.interacted).toBeUndefined();
    expect(await respondToTimer(reminderId, 'snooze')).toBe(true);
    expect(store[NOTIFICATION_HEALTH_KEY].totals.interacted).toBe(1);
  });
});
