import 'fake-indexeddb/auto';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { BUILD } from '../src/shared/runtime.ts';
import { DAILY_LIMIT_KEY, dailyProgress, dueNow, markFor, readDailyDays, splitAtMidnight } from '../src/shared/daily-limit.ts';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.ts';
import { getSettings, SETTINGS_KEY } from '../src/shared/settings.ts';
import { localDateKey } from '../src/shared/time.ts';
import { TIME_REMINDER_KEY } from '../src/shared/time-reminder.ts';
import { NOTIFICATION_HEALTH_KEY } from '../src/shared/notification-health.ts';
import { readTimeReminder } from '../src/content/reminder-message.ts';

const MIN = 60_000;
const page = { id: 'test', url: 'https://www.instagram.com/reels/synthetic/', documentId: 'doc' };
let store, receive, shown, front, create, now, views;
/** The connection of the worker now running. A reset leaves the old one open, which would block the next test. */
let closeDB = async () => {};

/** Loads a fresh worker on the same storage, as Chrome does after stopping one or restarting. */
async function startWorker() {
  await closeDB();
  vi.resetModules();
  ({ closeDB } = await import('../src/background/db.ts'));
  await import('../src/background/index.ts');
  // The start-up work is queued first; a read behind it means it is done.
  await call('GET_SESSIONS', {});
}
function call(type, payload, tab) {
  const sender = tab ? { ...page, tab: { id: tab } } : { id: 'test', url: 'chrome-extension://test/src/options/index.html' };
  return new Promise((resolve) => receive({ type, payload }, sender, resolve));
}
const day = () => store[DAILY_LIMIT_KEY]?.days[0];
/** Watches for `ms`, reported in five-second pieces as the page does. */
async function watch(ms, tab = 1) {
  for (let left = ms; left > 0; left -= 5000) {
    const start = now;
    now += Math.min(5000, left);
    await call('TIME_TICK', { start, end: now }, tab);
  }
}
async function reel(change = {}, tab = 1) {
  const id = `view-${++views}`;
  const startedAt = now;
  now += 3000;
  const event = {
    id, reelShortcode: `code-${id}`, sessionId: 'unassigned', startedAt, endedAt: now, watchDurationMs: 3000,
    captionText: null, hashtags: [], audioName: null, authorHandle: null, contentBuild: BUILD,
    calendar: { startDay: localDateKey(startedAt), zone: 'x', watchMsByDay: { [localDateKey(startedAt)]: 3000 } }, ...change,
  };
  expect((await call('REEL_VIEW_LOGGED', event, tab)).ok).toBe(true);
  return event;
}
const set = (change) => call('UPDATE_SETTINGS', change);
const answer = (action, reminder = shown.at(-1)) => call('TIME_RESPONSE', { id: reminder.id, action }, 1);

beforeEach(async () => {
  store = { [SETTINGS_KEY]: { ...DEFAULT_SETTINGS, trackingEnabled: true } };
  shown = [];
  front = () => true;
  create = vi.fn(async () => 'id');
  views = 0;
  now = new Date(2026, 9, 14, 12).getTime();
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  await closeDB();
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase('doomscroll');
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
  });
  const event = { addListener() {}, hasListener: () => true };
  globalThis.chrome = {
    runtime: { id: 'test', onMessage: { addListener(fn) { receive = fn; } }, onInstalled: event, onStartup: event, getURL: (p) => `chrome-extension://test/${p}` },
    alarms: { create() {}, async clear() {}, async get() {}, onAlarm: event },
    storage: { onChanged: event, local: {
      get: async (keys) => structuredClone(keys === null ? store : Object.fromEntries([keys].flat().map((k) => [k, store[k]]))),
      set: async (values) => void Object.assign(store, structuredClone(values)),
      remove: async (keys) => { for (const key of [keys].flat()) delete store[key]; },
    } },
    notifications: { getPermissionLevel: async () => 'granted', create: (...args) => create(...args), onClosed: event, onClicked: event },
    tabs: { async sendMessage(tab, message) {
      if (!front(tab)) return false;
      // As the page does: anything it would refuse to draw was not shown.
      if (message.type === 'SHOW_TIME_REMINDER') {
        const read = readTimeReminder(message);
        if (!read) return false;
        if (!shown.some((s) => s.id === read.id)) shown.push({ ...read, tab });
      }
      return true;
    } },
  };
  await startWorker();
});
afterEach(() => vi.restoreAllMocks());

describe('daily time', () => {
  beforeEach(() => set({ dailyMinutes: 5 }));

  it('adds up several sessions of the day, however long the pause between them', async () => {
    await watch(2 * MIN);
    now += 3 * MIN; // Longer than the two minutes that end a session.
    await watch(2 * MIN);
    now += 4 * 60 * MIN;
    await watch(55_000);
    expect(shown).toEqual([]);
    await watch(5000);
    expect(shown).toEqual([expect.objectContaining({ minutes: 5, day: { limit: 5, firm: false, warning: false }, tab: 1 })]);
    expect(day()).toMatchObject({ spentMs: 5 * MIN, time: { delivered: true } });
  });
  it('a report that waited too long in a busy worker is counted, but reminds only with the next one', async () => {
    await watch(4 * MIN + 55_000);
    const start = now;
    now += 5000;
    const answered = call('TIME_TICK', { start, end: now }, 1);
    now += 30_000; // Received in time, handled late: the person may have left.
    await answered;
    expect(day().spentMs).toBe(5 * MIN);
    expect(shown).toEqual([]);
    await watch(5000);
    expect(shown).toHaveLength(1);
  });
  it('is independent of the session limit: each has its own answer', async () => {
    await set({ timeReminderMinutes: 1 });
    await watch(MIN);
    expect(shown.map((s) => !!s.day)).toEqual([false]);
    now += 5 * MIN;
    await watch(MIN);
    expect(shown).toHaveLength(2);
    expect(day().spentMs).toBe(2 * MIN);
    await set({ timeReminderMinutes: 0 });
    now += 5 * MIN;
    await watch(3 * MIN);
    expect(shown.map((s) => !!s.day)).toEqual([false, false, true]);
  });
  it('shows one dialog, the daily one, when both limits are reached in the same moment', async () => {
    await set({ timeReminderMinutes: 5 });
    await watch(8 * MIN);
    expect(shown.map((s) => !!s.day)).toEqual([true]);
    expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
  });
  it('reminds once a day, whatever is reported again', async () => {
    await watch(5 * MIN);
    const last = { start: now - 5000, end: now };
    for (let i = 0; i < 3; i++) await call('TIME_TICK', last, 1);
    expect(day().spentMs).toBe(5 * MIN);
    await answer('dismiss');
    now += 30 * MIN;
    await watch(5 * MIN);
    expect(shown).toHaveLength(1);
    expect(store[NOTIFICATION_HEALTH_KEY].deliveries['daily-time'].state).toBe('dismissed');
  });
  it('starts at zero at midnight, with a new reminder', async () => {
    await watch(5 * MIN);
    now = new Date(2026, 9, 14, 23, 59, 58).getTime();
    await call('TIME_TICK', { start: now, end: (now += 5000) }, 1); // Two seconds before, three after.
    expect(store[DAILY_LIMIT_KEY].days.map((d) => [d.date, d.spentMs])).toEqual([['2026-10-15', 3000], ['2026-10-14', 5 * MIN + 2000]]);
    await watch(4 * MIN + 55_000);
    expect(shown).toHaveLength(1);
    await watch(5000);
    expect(shown).toHaveLength(2);
  });
  it('carries on after the worker or the browser restarts, and does not remind again', async () => {
    await watch(3 * MIN);
    await startWorker();
    await watch(2 * MIN);
    expect(shown).toHaveLength(1);
    await startWorker();
    await watch(3 * MIN);
    expect(shown).toHaveLength(1);
    expect(day().spentMs).toBe(8 * MIN);
  });
  it('asks again under the same id when the worker stopped before it heard the answer', async () => {
    await watch(4 * MIN + 55_000);
    const saved = chrome.tabs.sendMessage;
    chrome.tabs.sendMessage = (tab, message) => (message.type === 'SHOW_TIME_REMINDER' ? new Promise(() => {}) : saved(tab, message));
    now += 5000;
    void call('TIME_TICK', { start: now - 5000, end: now }, 1);
    await vi.waitFor(() => expect(day().time?.reminderId).toBeTruthy());
    const { reminderId } = day().time;
    await vi.waitFor(() => expect(store['doomscroll:lastReminder']?.id).toBe(reminderId));
    chrome.tabs.sendMessage = saved;
    await startWorker();
    await watch(20_000);
    expect(shown.map((s) => s.id)).toEqual([reminderId]);
  });
  it('counts two tabs once, and reminds in one of them', async () => {
    for (let i = 0; i < 60; i++) {
      const start = now;
      now += 5000;
      await Promise.all([call('TIME_TICK', { start, end: now }, 1), call('TIME_TICK', { start, end: now }, 2)]);
    }
    expect(day().spentMs).toBe(5 * MIN);
    expect(shown).toHaveLength(1);
  });
  it('waits for a tab with a Reel in front, and for a pause of reminders', async () => {
    front = () => false;
    await watch(6 * MIN);
    expect(shown).toEqual([]);
    expect(store['doomscroll:limitTrace'].held['daily-time:page-not-ready'].count).toBeGreaterThan(0);
    front = () => true;
    await set({ remindersPausedUntil: now + 10 * MIN });
    await watch(MIN);
    expect(shown).toEqual([]);
    expect(store['doomscroll:limitTrace'].held['daily-time:reminders-paused']).toBeTruthy();
    await set({ remindersPausedUntil: 0 });
    await watch(5000);
    expect(shown).toHaveLength(1);
  });
  it('keeps the day while tracking is paused, and counts nothing then', async () => {
    await watch(3 * MIN);
    await set({ trackingEnabled: false });
    await watch(5 * MIN);
    expect(day().spentMs).toBe(3 * MIN);
    await set({ trackingEnabled: true });
    await watch(2 * MIN);
    expect(shown).toHaveLength(1);
  });
  it('starts the day again after history is deleted', async () => {
    await reel();
    await watch(5 * MIN);
    await call('CLEAR_DATA', {});
    expect(store[DAILY_LIMIT_KEY]).toBeUndefined();
    now += 1000;
    await watch(4 * MIN);
    expect(day()).toMatchObject({ spentMs: 4 * MIN, reels: 0 });
    expect(shown).toHaveLength(1);
  });
  it('a changed limit counts what was already watched today, and gives its own reminder', async () => {
    await watch(5 * MIN);
    await set({ dailyMinutes: 10 });
    await watch(4 * MIN);
    expect(shown).toHaveLength(1);
    await watch(MIN);
    expect(shown.at(-1)).toMatchObject({ minutes: 10 });
    // Lowered below what is already used: said at the next Reel.
    now += 2 * MIN;
    await set({ dailyMinutes: 5 });
    await watch(5000);
    expect(shown).toHaveLength(3);
    // Off and on again is not a new limit.
    await set({ dailyMinutes: 0 });
    await set({ dailyMinutes: 5 });
    now += 2 * MIN;
    await watch(MIN);
    expect(shown).toHaveLength(3);
  });
  it('switched on in the evening, it knows the time of the morning', async () => {
    await set({ dailyMinutes: 0 });
    for (let i = 0; i < 40; i++) await reel(); // Two minutes.
    now += 60 * MIN;
    await set({ dailyMinutes: 5 });
    await watch(5000);
    expect(day().spentMs).toBe(2 * MIN + 5000);
  });
  it('snoozes for five minutes of viewing, again and again', async () => {
    await watch(5 * MIN);
    expect((await answer('snooze')).data).toBe(true);
    expect((await answer('snooze')).data).toBe(false);
    await watch(4 * MIN + 55_000);
    expect(shown).toHaveLength(1);
    await watch(5000);
    expect(shown.at(-1)).toMatchObject({ minutes: 10, day: { limit: 5 } });
  });
  it('a break ends it for the day, and says so in the record', async () => {
    await watch(5 * MIN);
    await answer('break');
    expect(store['doomscroll:break']).toBeTruthy();
    expect(store[NOTIFICATION_HEALTH_KEY].deliveries['daily-time'].state).toBe('break-taken');
    now += 60 * MIN;
    await watch(5 * MIN);
    expect(shown).toHaveLength(1);
  });
  it('warns once before the limit, only when asked to', async () => {
    await watch(4 * MIN);
    expect(shown).toEqual([]);
    await set({ dailyWarnPercent: 75 });
    await watch(5000);
    expect(shown.at(-1)).toMatchObject({ minutes: 4, day: { limit: 5, warning: true } });
    await answer('dismiss');
    await watch(50_000);
    expect(shown).toHaveLength(1);
    await watch(5000);
    expect(shown.at(-1)).toMatchObject({ minutes: 5, day: { warning: false } });
  });
  it('asks again after "keep scrolling" when it was made harder to pass', async () => {
    await set({ dailyFirm: true });
    await watch(5 * MIN);
    expect(shown.at(-1).day.firm).toBe(true);
    await answer('dismiss');
    await watch(5 * MIN);
    expect(shown).toHaveLength(2);
  });
  it('uses the page when Chrome refuses desktop notifications', async () => {
    await set({ reminderChannel: 'desktop' });
    chrome.notifications.getPermissionLevel = async () => 'denied';
    await watch(5 * MIN);
    expect(create).not.toHaveBeenCalled();
    expect(shown).toHaveLength(1);
    expect(store[NOTIFICATION_HEALTH_KEY].deliveries['daily-time']).toMatchObject({ channel: 'page', reason: 'blocked' });
  });
  it('sends one desktop notification when it is allowed', async () => {
    await set({ reminderChannel: 'desktop' });
    await watch(8 * MIN);
    expect(create).toHaveBeenCalledTimes(1);
    expect(shown).toEqual([]);
  });
});

describe('daily Reels', () => {
  beforeEach(() => set({ dailyReels: 10 }));

  it('adds up sessions, and counts going back to a Reel like the popup does', async () => {
    for (let i = 0; i < 6; i++) await reel();
    now += 60 * MIN;
    for (let i = 0; i < 3; i++) await reel({ reelShortcode: 'the-same-one' });
    expect(shown).toEqual([]);
    await reel();
    expect(shown).toEqual([expect.objectContaining({ reels: 10, day: { limit: 10, firm: false, warning: false } })]);
    const [today] = (await call('GET_STATS', { range: 'today' })).data;
    expect(today.totalReels).toBe(10);
    expect(day().reels).toBe(10);
  });
  it('does not count one view delivered several times', async () => {
    for (let i = 0; i < 9; i++) await reel();
    const last = await reel({ id: 'again' });
    expect(day().reels).toBe(10);
    for (let i = 0; i < 4; i++) await call('REEL_VIEW_LOGGED', last, 2);
    expect(day().reels).toBe(10);
    expect(shown).toHaveLength(1);
  });
  it('snoozes for ten more', async () => {
    for (let i = 0; i < 10; i++) await reel();
    await answer('snooze');
    for (let i = 0; i < 9; i++) await reel();
    expect(shown).toHaveLength(1);
    now += MIN;
    await reel();
    expect(shown.at(-1)).toMatchObject({ reels: 20 });
  });
  it('shows one dialog when the session limit is reached by the same Reel', async () => {
    await set({ reelReminderCount: 10 });
    for (let i = 0; i < 12; i++) await reel();
    now += 90_000; // Past the minute between two reminders, still the same session.
    await reel();
    expect(shown.map((s) => !!s.day)).toEqual([true]);
  });
  it('switched on in the evening, it knows the Reels of the morning', async () => {
    await set({ dailyReels: 0 });
    for (let i = 0; i < 12; i++) await reel();
    now += 6 * 60 * MIN;
    await set({ dailyReels: 10 });
    await reel();
    expect(shown).toHaveLength(1);
    expect(day()).toMatchObject({ reels: 13, spentMs: 13 * 3000 });
  });
  it('a Reel running over midnight belongs to the evening; its time is shared', async () => {
    now = new Date(2026, 9, 14, 23, 59, 58).getTime();
    await reel({ calendar: { startDay: '2026-10-14', zone: 'x', watchMsByDay: { '2026-10-14': 2000, '2026-10-15': 1000 } } });
    expect(day()).toMatchObject({ date: '2026-10-15', reels: 0, spentMs: 1000 });
  });
  it('works without any text to label', async () => {
    for (let i = 0; i < 10; i++) await reel({ captionText: null, hashtags: [], captionCompleteness: 'missing' });
    expect(shown).toHaveLength(1);
  });
  it('works with minimal collection', async () => {
    await set({ collectionMode: 'minimal' });
    for (let i = 0; i < 10; i++) await reel();
    expect(shown).toHaveLength(1);
  });
});

describe('clocks', () => {
  const original = process.env.TZ;
  afterEach(() => { process.env.TZ = original; if (original === undefined) delete process.env.TZ; });
  const at = (iso) => { now = Date.parse(iso); };
  beforeEach(() => set({ dailyMinutes: 5 }));

  it('a clock set back does not stop the count, and does not remind twice', async () => {
    await watch(3 * MIN);
    now -= 60 * MIN;
    await watch(2 * MIN);
    expect(day().spentMs).toBe(5 * MIN);
    expect(shown).toHaveLength(1);
  });
  it('a clock wrongly set to tomorrow and back returns to today’s count and answer', async () => {
    await watch(5 * MIN);
    await answer('dismiss');
    now += 24 * 60 * MIN;
    await watch(MIN);
    now -= 24 * 60 * MIN;
    await watch(MIN);
    expect(day()).toMatchObject({ date: '2026-10-14', spentMs: 6 * MIN, time: { delivered: true } });
    expect(shown).toHaveLength(1);
  });
  it('a flight east starts the new date; a flight back finds the old one, still answered', async () => {
    process.env.TZ = 'Asia/Kolkata';
    at('2026-10-14T17:00:00Z'); // 22:30
    await watch(5 * MIN);
    process.env.TZ = 'Asia/Tokyo'; // 02:05 on the 15th
    await watch(MIN);
    expect(day()).toMatchObject({ date: '2026-10-15', spentMs: MIN });
    process.env.TZ = 'Asia/Kolkata';
    await watch(MIN);
    expect(day()).toMatchObject({ date: '2026-10-14', spentMs: 6 * MIN });
    expect(shown).toHaveLength(1);
  });
  it.each([
    ['23 hours, spring', '2026-03-29T00:30:00Z', '2026-03-29T21:59:00Z', '2026-03-29'],
    ['25 hours, autumn', '2026-10-25T00:30:00Z', '2026-10-25T22:59:00Z', '2026-10-25'],
  ])('a day of %s is still one day', async (_, first, last, date) => {
    process.env.TZ = 'Europe/Berlin';
    at(first);
    await watch(2 * MIN);
    at(last);
    await watch(30_000);
    expect(day()).toMatchObject({ date, spentMs: 2.5 * MIN });
    now += 2 * MIN;
    await watch(5000);
    expect(day()).toMatchObject({ spentMs: 5000 });
    expect(day().date).not.toBe(date);
  });
  it('a day whose midnight does not exist is cut where it begins', () => {
    process.env.TZ = 'Africa/Cairo'; // 24 April 2026: 00:00 becomes 01:00.
    const start = Date.parse('2026-04-23T21:59:57Z');
    const parts = splitAtMidnight(start, start + 5000);
    expect(parts.map((p) => [p.date, p.end - p.start])).toEqual([['2026-04-23', 3000], ['2026-04-24', 2000]]);
  });
});

describe('the pieces', () => {
  it('are off by default and bounded', async () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ dailyMinutes: 0, dailyReels: 0, dailyWarnPercent: 0, dailyFirm: false });
    store[SETTINGS_KEY] = { dailyMinutes: 99_999, dailyReels: -3, dailyWarnPercent: 400, dailyFirm: 'yes' };
    expect(await getSettings()).toMatchObject({ dailyMinutes: 720, dailyReels: 0, dailyWarnPercent: 95, dailyFirm: false });
  });
  it('a damaged record is rebuilt from the saved views', async () => {
    await set({ dailyReels: 10 });
    for (let i = 0; i < 4; i++) await reel();
    for (const broken of [{ days: 'x' }, { days: [null, { date: 'today' }, { ...day(), spentMs: NaN }, { ...day(), count: { limit: 1 } }] }, 7]) {
      expect(readDailyDays(broken)).toEqual([]);
      store[DAILY_LIMIT_KEY] = broken;
      await reel();
      expect(day().spentMs).toBe(views * 3000);
    }
  });
  it('decides from three numbers', () => {
    const mark = markFor(undefined, 100);
    expect(dueNow(99, mark, 0)).toBeNull();
    expect(dueNow(75, mark, 75)).toBe('warning');
    expect(dueNow(100, mark, 75)).toBe('limit');
    expect(dueNow(76, { ...mark, warned: true }, 75)).toBeNull();
    expect(dueNow(104, { ...mark, target: 110 }, 75)).toBeNull();
    expect(dueNow(500, { ...mark, delivered: true }, 75)).toBeNull();
    expect(markFor({ ...mark, delivered: true }, 100).delivered).toBe(true);
    expect(markFor({ ...mark, delivered: true }, 50).delivered).toBe(false);
  });
  it('progress uses today only, and never shows less than was saved', () => {
    const at = new Date(2026, 9, 14, 12).getTime();
    const record = { date: '2026-10-14', reels: 7, spentMs: 5 * MIN, lastEnd: at, time: { ...markFor(undefined, 5 * MIN), delivered: true, reminderId: 'r' } };
    expect(dailyProgress([record], 'time', 5 * MIN, { reels: 0, watchMs: 0 }, at)).toEqual({ used: 5 * MIN, limit: 5 * MIN, left: 0, reached: true, snoozeId: 'r' });
    expect(dailyProgress([record], 'count', 10, { reels: 8, watchMs: 0 }, at)).toMatchObject({ used: 8, left: 2, reached: false });
    expect(dailyProgress([record], 'time', 5 * MIN, { reels: 0, watchMs: 0 }, at + 24 * 60 * MIN)).toMatchObject({ used: 0, snoozeId: null });
  });
  it('the page refuses a damaged daily message', () => {
    const base = { type: 'SHOW_TIME_REMINDER', id: 'a', minutes: 400 };
    expect(readTimeReminder({ ...base, day: { limit: 30, firm: false, warning: false } })).toMatchObject({ minutes: 400 });
    for (const bad of [null, {}, { limit: 0, firm: false, warning: false }, { limit: 30, firm: 1, warning: false }, 'x'])
      expect(readTimeReminder({ ...base, day: bad })).toBeNull();
    expect(readTimeReminder(base)).toBeNull();
  });
});
