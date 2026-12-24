import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tickBudget } from '../src/background/time-reminder.ts';
import { CONTACT_KEY } from '../src/background/coordination.ts';
import { BREAK_KEY } from '../src/shared/break.ts';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.ts';
import { LIMIT_TRACE_KEY, newLimitTrace, readLimitTrace } from '../src/shared/limit-trace.ts';
import { emptyNotificationHealth } from '../src/shared/notification-health.ts';
import { DISCARD_VIEWS_BEFORE_KEY } from '../src/shared/pending-views.ts';
import { SETTINGS_KEY } from '../src/shared/settings.ts';
import { TIME_REMINDER_KEY } from '../src/shared/time-reminder.ts';
import { limitFacts, reminderReport } from '../src/options/limit-report.ts';

let store;
let answer;
beforeEach(() => {
  store = { [SETTINGS_KEY]: { trackingEnabled: true, timeReminderMinutes: 1 } };
  answer = () => true;
  globalThis.chrome = {
    storage: { local: {
      get: async (keys) => Object.fromEntries([keys].flat().map((key) => [key, store[key]])),
      set: vi.fn(async (values) => Object.assign(store, values)),
    } },
    tabs: { sendMessage: vi.fn(async (_tab, message) => answer(message)) },
  };
});
const trace = () => readLimitTrace(store[LIMIT_TRACE_KEY]);
const tick = (end = Date.now(), start = end - 1000, now = Date.now()) => tickBudget(1, start, end, now);
const almostDue = () => {
  store[TIME_REMINDER_KEY] = { limitMinutes: 1, spentMs: 59_500, targetMs: 60_000, lastEnd: Date.now() - 1000, delivered: false, reminderId: null };
};

describe('every way a time report can be refused is written down', () => {
  it.each([
    ['invalid', () => tick(Date.now() + 60_000, Date.now() + 59_000)],
    ['late', () => tick(Date.now() - 60_000)],
    ['tracking-off', () => { store[SETTINGS_KEY].trackingEnabled = false; return tick(); }],
    ['before-delete', () => { store[DISCARD_VIEWS_BEFORE_KEY] = Date.now(); return tick(); }],
    ['break', () => { store[BREAK_KEY] = { interventionId: 'b', startedAt: Date.now() - 1000, endsAt: Date.now() + 60_000 }; return tick(); }],
  ])('%s', async (reason, act) => {
    await act();
    expect(trace().refused).toEqual({ [reason]: { count: 1, at: expect.any(Number) } });
    expect(trace().counted.count).toBe(0);
    expect(store[TIME_REMINDER_KEY]).toBeUndefined();
  });
  it('and a report that counts is one write, together with the budget', async () => {
    await tick();
    expect(trace().counted.count).toBe(1);
    expect(chrome.storage.local.set).toHaveBeenCalledTimes(1);
  });
});

describe('every way a due reminder can be held back is written down', () => {
  it.each([
    ['reminders-paused', () => { store[SETTINGS_KEY].remindersPausedUntil = Date.now() + 60_000; }],
    ['page-not-ready', () => { answer = () => false; }],
    ['too-soon', () => { store[CONTACT_KEY] = { kind: 'pattern', id: 'x', at: Date.now() }; }],
    ['not-shown', () => { answer = (message) => message.type !== 'SHOW_TIME_REMINDER'; }],
  ])('%s', async (reason, arrange) => {
    almostDue();
    arrange();
    await tick();
    expect(Object.keys(trace().held)).toEqual([`time:${reason}`]);
    expect(store[TIME_REMINDER_KEY].delivered).toBe(false);
  });
  it('and a shown one leaves no such note', async () => {
    almostDue();
    await tick();
    expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
    expect(trace().held).toEqual({});
  });
});

it('a failing record never stops the reminder', async () => {
  almostDue();
  store[LIMIT_TRACE_KEY] = { held: 'broken', page: { state: 'anything', at: 'x' }, counted: { count: -1 } };
  await tick();
  expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
  expect(trace()).toMatchObject({ page: null, counted: { count: 1 }, held: {} });
});

describe('what the status page says', () => {
  const now = new Date(2026, 11, 23, 12).getTime();
  const settings = { ...DEFAULT_SETTINGS, trackingEnabled: true, timeReminderMinutes: 1 };
  const say = (change = {}, set = {}) => limitFacts({ ...settings, ...set }, { ...newLimitTrace(now - 600_000), ...change }, now).join('\n');

  it('the case of the first live test: a limit is on and nothing ever arrived', () => {
    expect(say()).toContain('No viewing time has arrived since');
    expect(say()).toContain('reload it');
  });
  it('names what stopped the clock, but not while time is arriving', () => {
    const page = { state: 'other-window', at: now - 60_000 };
    expect(say({ page, counted: { count: 4, at: now - 60_000 } })).toContain('another window or the address bar was in use');
    expect(say({ page, counted: { count: 4, at: now - 3000 } })).not.toContain('stopped');
  });
  it('says how often a due reminder was held back', () => {
    expect(say({ held: { 'time:too-soon': { count: 3, at: now } } })).toContain('due but held back 3 times');
  });
  it('is silent without a limit', () => {
    expect(say({}, { timeReminderMinutes: 0 })).toBe('');
  });
  it('the report holds settings, counts and times, and no setting that hints at content', () => {
    const text = reminderReport({
      settings: { ...settings, watchedCategories: ['sad'] }, now, build: '1.9.2/rules/test', permission: 'granted', days: [],
      health: { ...emptyNotificationHealth(), deliveries: { time: { kind: 'time', at: now, channel: 'page', state: 'failed', reason: 'tab-not-ready', ref: 'secret-ref' } } },
      trace: { ...newLimitTrace(now), held: { 'time:not-shown': { count: 1, at: now } } },
      budget: { limitMinutes: 1, spentMs: 61_000, targetMs: 60_000, lastEnd: now, reminderId: 'secret-ref', delivered: false },
    });
    expect(text).toContain('Time limit: 1 min per session');
    expect(text).toContain('Held back, time:not-shown: 1');
    expect(text).toContain('failed (tab-not-ready)');
    expect(text).toContain('Build: 1.9.2/rules/test');
    expect(text).not.toMatch(/sad|secret-ref/);
  });
});
