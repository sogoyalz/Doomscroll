// What a stopped worker, a wrong clock, or a malformed message can leave behind.
import 'fake-indexeddb/auto';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD } from '../src/shared/runtime.ts';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.ts';
import { SETTINGS_KEY } from '../src/shared/settings.ts';
import { localDateKey } from '../src/shared/time.ts';
import { isBreakActive, newBreak } from '../src/shared/break.ts';
import { decideIntervention } from '../src/shared/intervene.ts';
import { DISCARD_VIEWS_BEFORE_KEY, PENDING_VIEW_PREFIX, textlessCopy } from '../src/shared/pending-views.ts';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const instagram = { id: 'test', url: 'https://www.instagram.com/reels/synthetic/', documentId: 'doc', tab: { id: 1 } };
const dashboard = { id: 'test', url: 'chrome-extension://test/src/options/index.html' };
let store, receive, now, views, alarms, onAlarm, storageFault, db;

async function startWorker() {
  await db?.closeDB();
  vi.resetModules();
  db = await import('../src/background/db.ts');
  const { startupRecovery } = await import('../src/background/index.ts');
  await startupRecovery;
  await call('GET_SESSIONS', {});
}
const call = (type, payload, sender = dashboard) =>
  new Promise((resolve) => { if (receive({ type, payload }, sender, resolve) === false) resolve({ ok: false, error: 'closed' }); });
function view(change = {}) {
  const id = `view-${++views}`;
  const startedAt = change.startedAt ?? now;
  if (change.startedAt === undefined) now += 3000;
  return {
    id, reelShortcode: `code-${id}`, sessionId: 'doomscroll:unassigned', startedAt, endedAt: startedAt + 3000, watchDurationMs: 3000,
    captionText: null, hashtags: [], audioName: null, authorHandle: null, contentBuild: BUILD,
    calendar: { startDay: localDateKey(startedAt), zone: 'x', watchMsByDay: { [localDateKey(startedAt)]: 3000 } }, ...change,
  };
}
const save = (event) => call('REEL_VIEW_LOGGED', event, instagram);

beforeEach(async () => {
  store = { [SETTINGS_KEY]: { ...DEFAULT_SETTINGS, trackingEnabled: true } };
  alarms = {};
  storageFault = () => false;
  views = 0;
  now = new Date(2026, 9, 14, 12).getTime();
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await db?.closeDB();
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase('doomscroll');
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
  });
  const event = { addListener() {}, hasListener: () => true };
  globalThis.chrome = {
    runtime: { id: 'test', onMessage: { addListener(fn) { receive = fn; } }, onInstalled: event, onStartup: event, getURL: (p) => `chrome-extension://test/${p}` },
    alarms: {
      create: (name, info) => { alarms[name] = info; }, clear: async (name) => delete alarms[name], get: async (name) => alarms[name],
      onAlarm: { addListener(fn) { onAlarm = fn; } },
    },
    storage: { onChanged: event, local: {
      get: async (keys) => structuredClone(keys === null ? store : Object.fromEntries([keys].flat().map((k) => [k, store[k]]))),
      set: async (values) => void Object.assign(store, structuredClone(values)),
      remove: async (keys) => {
        if (storageFault([keys].flat())) throw new Error('worker stopped');
        for (const key of [keys].flat()) delete store[key];
      },
    } },
    tabs: { sendMessage: async () => true },
  };
  await startWorker();
});
afterEach(() => vi.restoreAllMocks());

describe('work cut off halfway is finished by the next worker', () => {
  it('finishes a deletion', async () => {
    await save(view());
    expect(await db.getAllReelEvents()).toHaveLength(1);
    storageFault = (keys) => keys.includes('doomscroll:session');
    expect((await call('CLEAR_DATA', {})).ok).toBe(false);
    storageFault = () => false;
    await startWorker();
    expect(await db.getAllReelEvents()).toHaveLength(0);
    expect(store['doomscroll:session']).toBeUndefined();
    // Once. What is recorded afterwards stays.
    now += 1000;
    await save(view());
    await startWorker();
    expect(await db.getAllReelEvents()).toHaveLength(1);
  });

  it('rebuilds every day after the session gap changed', async () => {
    const yesterday = now - DAY;
    for (let i = 0; i < 3; i++) await save(view({ startedAt: yesterday + i * 4 * MIN }));
    onAlarm({ name: 'doomscroll:aggregate' });
    await call('GET_SESSIONS', {});
    const longest = async () => (await db.getDailyAggregates(localDateKey(yesterday), localDateKey(yesterday)))[0].longestBingeMs;
    const before = await longest();
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (...args) {
      if (this.name === 'dailyAggregates') throw new Error('worker stopped');
      return put.apply(this, args);
    });
    await call('UPDATE_SETTINGS', { sessionGapThresholdMs: 10 * MIN });
    IDBObjectStore.prototype.put.mockRestore();
    expect(await longest()).toBe(before);
    await startWorker();
    expect(await longest()).toBeGreaterThan(before);
  });

  for (const recovery of ['worker restart', 'later extension of retention']) {
    it(`finishes a failed retention change on ${recovery}`, async () => {
      const old = view({ startedAt: now - 20 * DAY });
      await save(old);
      await save(view());
      const remove = IDBObjectStore.prototype.delete;
      const fault = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (key) {
        if (this.name === 'reelEvents') throw new Error('storage interrupted');
        return remove.call(this, key);
      });
      expect((await call('UPDATE_SETTINGS', { retentionDays: 7 })).ok).toBe(false);
      fault.mockRestore();
      expect(store[SETTINGS_KEY].retentionDays).toBe(7);
      expect(await db.getAllReelEvents()).toHaveLength(2);
      if (recovery === 'worker restart') await startWorker();
      else expect((await call('UPDATE_SETTINGS', { retentionDays: 90 })).ok).toBe(true);
      expect((await db.getAllReelEvents()).map((e) => e.id)).toEqual(['view-2']);
      expect(store['doomscroll:retentionPending']).toBeUndefined();
      const day = localDateKey(old.startedAt);
      expect((await db.getDailyAggregates(day, day))[0].totalReels).toBe(1);
    });
  }

  it('holds an export until the last cleanup batch commits', async () => {
    const old = view({ startedAt: now - 20 * DAY, captionText: 'expired caption' });
    await save(old);
    const original = db.pruneOldData;
    let started, resume;
    const entered = new Promise(resolve => { started = resolve; });
    const gate = new Promise(resolve => { resume = resolve; });
    vi.spyOn(db, 'pruneOldData').mockImplementationOnce(async (...args) => {
      started();
      await gate;
      return original(...args);
    });
    const pruning = call('UPDATE_SETTINGS', { retentionDays: 7 });
    await entered;
    const read = vi.spyOn(db, 'getAllReelEvents');
    const report = call('EXPORT_DATA', { which: 'reels' });
    await Promise.resolve();
    const earlyReads = read.mock.calls.length;
    resume();
    expect((await pruning).ok).toBe(true);
    const result = await report;
    expect(earlyReads).toBe(0);
    expect(result.ok).toBe(true);
    expect(result.data.csv).not.toContain('expired caption');
  });

  it('resumes a failed scheduled cleanup even if the next alarm is a day away', async () => {
    await save(view({ startedAt: now - 40 * DAY }));
    const remove = IDBObjectStore.prototype.delete;
    const fault = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (key) {
      if (this.name === 'reelEvents') throw new Error('interrupted daily prune');
      return remove.call(this, key);
    });
    onAlarm({ name: 'doomscroll:prune' });
    await call('GET_SESSIONS', {});
    fault.mockRestore();
    expect(store['doomscroll:retentionPending']).toBe(true);
    await startWorker();
    expect(await db.getAllReelEvents()).toHaveLength(0);
    expect(store['doomscroll:retentionPending']).toBeUndefined();
  });

  it('deletes old history soon after Chrome lost the daily alarm, not a day later', async () => {
    onAlarm({ name: 'doomscroll:prune' });
    await call('GET_SESSIONS', {});
    now += 3 * DAY;
    alarms = {};
    await startWorker();
    expect(alarms['doomscroll:prune']).toEqual({ delayInMinutes: 1, periodInMinutes: 1440 });
    // Deleted an hour ago: the next one is due in 23 hours.
    onAlarm({ name: 'doomscroll:prune' });
    await call('GET_SESSIONS', {});
    now += 60 * MIN;
    alarms = {};
    await startWorker();
    expect(alarms['doomscroll:prune']).toEqual({ delayInMinutes: 1380, periodInMinutes: 1440 });
  });
});

it('choosing a shorter history deletes the older views at once, and keeps the day totals', async () => {
  const old = view({ startedAt: now - 20 * DAY });
  await save(old);
  await save(view());
  await call('UPDATE_SETTINGS', { retentionDays: 7 });
  expect((await db.getAllReelEvents()).map((e) => e.id)).toEqual(['view-2']);
  const day = localDateKey(old.startedAt);
  expect((await db.getDailyAggregates(day, day))[0].totalReels).toBe(1);
});

describe('a clock that was ahead and is corrected', () => {
  it('records again although tracking was paused at a time that has not come yet', async () => {
    await call('UPDATE_SETTINGS', { trackingEnabled: false });
    await call('UPDATE_SETTINGS', { trackingEnabled: true });
    now -= 5 * DAY;
    const queued = view();
    now += 1000;
    await save(queued);
    now += 1000;
    expect((await save(view())).data).toEqual({ queued: true });
    expect(store[DISCARD_VIEWS_BEFORE_KEY]).toBeLessThanOrEqual(now);
  });

  it('does not hold a limit reminder back for days', async () => {
    const { reserve } = await import('../src/background/coordination.ts');
    expect(await reserve('time', now, 'a')).toBeTruthy();
    now -= 5 * DAY;
    expect(await reserve('count', now, 'b')).toBeTruthy();
  });

  it('ends a break and a cooldown that would last for days', () => {
    const rest = newBreak('i', now);
    expect(isBreakActive(rest, now)).toBe(true);
    expect(isBreakActive(rest, now - 2 * DAY)).toBe(false);
    const decide = (lastFired) => decideIntervention({
      detected: true, streak: 30, windowCount: 30, recentCount: 30, sessionId: 's', now, onBreak: false,
      settings: { ...DEFAULT_SETTINGS, interventionEnabled: true },
      state: { lastFiredAt: { notify: lastFired, overlay: lastFired, block: lastFired }, sessionId: null, firedInSession: [] },
    });
    expect(decide(now - 1000).reason).toBe('cooling-down');
    expect(decide(now + 5 * DAY).act).toBe(true);
  });

  it('delivers a waiting copy without text now, not when its date arrives', async () => {
    const event = view();
    store[PENDING_VIEW_PREFIX + event.id] = { event: textlessCopy(event), queuedAt: now + 5 * DAY };
    await startWorker();
    await vi.waitFor(() => expect(store[PENDING_VIEW_PREFIX + event.id]).toBeUndefined());
    expect(await db.getAllReelEvents()).toHaveLength(1);
  });
});

it('deleting everything leaves only the listed keys', async () => {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((f) => f.isDirectory() ? walk(join(dir, f.name)) : [join(dir, f.name)]);
  const source = walk('src').filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
  const keys = new Set([...source.matchAll(/'(doomscroll:[A-Za-z]+)'/g)].map((m) => m[1]));
  // Alarm names and a placeholder id, never storage keys.
  for (const name of ['aggregate', 'prune', 'delivery', 'unassigned']) keys.delete(`doomscroll:${name}`);
  expect(keys.size).toBeGreaterThan(20);
  for (const key of keys) if (key !== SETTINGS_KEY) store[key] = 'left over';
  store[`${PENDING_VIEW_PREFIX}x`] = 'left over';
  expect((await call('CLEAR_DATA', {})).ok).toBe(true);
  expect(Object.keys(store).sort()).toEqual([
    'doomscroll:dataNotice',              // a question still waiting for its answer
    'doomscroll:discardViewsBefore',      // the time of the deletion itself
    'doomscroll:lastPrune',               // when old history was last deleted
    'doomscroll:lexiconVersionWithEvidence', // which word list the program carries
    'doomscroll:reminderSetup',           // whether the setup card was closed
    'doomscroll:settings',
  ]);
});

/** Small repeatable random numbers, so a failure can be run again. */
function random(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
}

describe('random input, fixed seeds', () => {
  const TYPES = ['CHECK_BUILD', 'TIME_TICK', 'TIMER_STATE', 'TIME_RESPONSE', 'REMINDER_ENDED', 'GET_SESSION_ID', 'REEL_VIEW_LOGGED',
    'EXTRACTION_OBSERVED', 'GET_STATS', 'GET_SETTINGS', 'UPDATE_SETTINGS', 'GET_DETECTION_LOG', 'GET_INTERVENTION_LOG', 'INTERVENTION_DISMISSED',
    'START_BREAK', 'END_BREAK', 'GET_TUNING_REPORT', 'GET_AUTHOR_STATS', 'GET_HISTORY_REPORTS', 'GET_SESSIONS', 'REVIEW_REEL',
    'GET_SESSION_REELS', 'EXPORT_DATA', 'ANSWER_DATA_NOTICE', '__proto__', 'constructor', 'toString', 'NOPE'];
  const JUNK = [undefined, null, 0, -1, NaN, Infinity, 1e300, '', 'x', '__proto__', 'constructor', 'x'.repeat(5000), [], {}, [null], true, false];
  const FIELDS = ['id', 'start', 'end', 'state', 'action', 'kind', 'reason', 'startedAt', 'endedAt', 'range', 'limit', 'which', 'choice',
    'early', 'sessionId', 'hashtags', 'calendar', 'watchDurationMs', 'dailyMinutes', 'dailyReels', 'timeReminderMinutes', 'retentionDays',
    'sessionGapThresholdMs', 'interventionLevels', 'reviewTopic', 'topic'];

  it.each([1, 2, 3])('bad messages are answered and break nothing (%i)', async (seed) => {
    const next = random(seed);
    const pick = (list) => list[Math.floor(next() * list.length)];
    const first = view();
    await save(first);
    for (let i = 0; i < 400; i++) {
      const payload = next() < 0.3 ? pick(JUNK) : Object.fromEntries(Array.from({ length: 1 + Math.floor(next() * 4) }, () => [pick(FIELDS), pick(JUNK)]));
      // Half of the views are real ones with one field spoiled.
      const type = pick(TYPES);
      const body = type === 'REEL_VIEW_LOGGED' && next() < 0.5 ? { ...view(), [pick(Object.keys(first).filter((k) => k !== 'contentBuild'))]: pick(JUNK) } : payload;
      const reply = await call(type, body, next() < 0.5 ? instagram : dashboard);
      expect(typeof reply.ok).toBe('boolean');
    }
    const settings = (await call('GET_SETTINGS', {})).data;
    for (const value of Object.values(settings)) if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
    await call('UPDATE_SETTINGS', { trackingEnabled: true, collectionMode: 'standard' });
    now += 1000;
    const last = view();
    expect((await save(last)).data).toEqual({ queued: true });
    const events = await db.getAllReelEvents();
    expect(events.map((e) => e.id)).toEqual(expect.arrayContaining([first.id, last.id]));
    for (const event of events) expect(Number.isFinite(event.watchDurationMs) && event.endedAt >= event.startedAt).toBe(true);
    expect((await call('EXPORT_DATA', { which: 'reels' })).ok).toBe(true);
    expect((await call('GET_STATS', { range: '7d' })).ok).toBe(true);
  }, 20_000);

  it.each([11, 12, 13])('totals agree with the saved views after repeats, failed writes and restarts (%i)', async (seed) => {
    const next = random(seed);
    const sent = [];
    const put = IDBObjectStore.prototype.put;
    let fail = false;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (...args) {
      if (fail && this.name === 'sessions') { fail = false; throw new Error('worker stopped'); }
      return put.apply(this, args);
    });
    for (let i = 0; i < 80; i++) {
      const roll = next();
      if (roll < 0.1) { await startWorker(); continue; }
      if (roll < 0.25) now += Math.floor(next() * 6 * MIN);
      const batch = Array.from({ length: 1 + Math.floor(next() * 3) }, () =>
        sent.length && next() < 0.3 ? sent[Math.floor(next() * sent.length)] : view());
      fail = next() < 0.15;
      const replies = await Promise.all(batch.map(save));
      batch.forEach((event, k) => { if (replies[k].ok) { if (!sent.includes(event)) sent.push(event); } });
      now += 500;
    }
    const events = await db.getAllReelEvents();
    expect(events.map((e) => e.id).sort()).toEqual(sent.map((e) => e.id).sort());
    const sessions = await db.getRecentSessions(1000);
    for (const session of sessions) {
      const own = events.filter((e) => e.sessionId === session.id);
      expect([session.reelCount, session.totalDurationMs, session.startedAt, session.endedAt]).toEqual([
        own.length, own.reduce((sum, e) => sum + e.watchDurationMs, 0),
        Math.min(...own.map((e) => e.startedAt)), Math.max(...own.map((e) => e.endedAt)),
      ]);
    }
    expect(sessions.reduce((sum, s) => sum + s.reelCount, 0)).toBe(events.length);
    const [today] = (await call('GET_STATS', { range: 'today' })).data;
    expect(today.totalReels).toBe(events.filter((e) => e.calendar.startDay === localDateKey(now)).length);
  }, 20_000);
});
