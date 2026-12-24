import { LEXICON_VERSION } from '../src/shared/lexicon.ts';
import { BUILD } from '../src/shared/runtime.ts';
// The message router, driven the way Chrome drives it.
//
// Untested until an ordering bug lived here undetected: the reel was stored,
// then detection threw, and the day was never queued for aggregation — which
// starves the baseline detection itself depends on. The bug was invisible
// because every unit below the router passed.

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';

const detect = vi.hoisted(() => ({ runDetection: vi.fn() }));
vi.mock('../src/background/detect.ts', () => detect);

let store = {};
let listener;
let alarmListener;
let installListener;
let settingsReadError;
let dirtyWriteError;

globalThis.chrome = {
  runtime: {
    id: 'test',
    onMessage: {
      addListener: (fn) => {
        listener = fn;
      },
    },
    onInstalled: { addListener: (fn) => (installListener = fn) },
    onStartup: { addListener() {} },
    openOptionsPage(callback) { callback(); },
    getURL: (p) => `chrome-extension://test/${p}`,
  },
  alarms: {
    onAlarm: {
      addListener(fn) {
        alarmListener = fn;
      },
    },
    create() {},
    async get() {
      return undefined;
    },
    async clear() {
      return true;
    },
  },
  storage: {
    local: {
      async get(key) {
        if (key === 'doomscroll:settings' && settingsReadError) throw settingsReadError;
        if (key == null) return { ...store };
        return key in store ? { [key]: store[key] } : {};
      },
      async set(entries) {
        if ('doomscroll:dirtyDays' in entries && dirtyWriteError) throw dirtyWriteError;
        Object.assign(store, entries);
      },
      async remove(key) {
        for (const name of [key].flat()) delete store[name];
      },
    },
    onChanged: { addListener() {} },
  },
  notifications: {
    async getPermissionLevel() {
      return 'granted';
    },
    async create() {},
    clear() {},
    onClosed: {
      listeners: [],
      addListener(fn) { this.listeners.push(fn); },
      hasListener(fn) { return this.listeners.includes(fn); },
    },
    onClicked: {
      listeners: [],
      addListener(fn) { this.listeners.push(fn); },
    },
  },
  tabs: { async sendMessage() {} },
};

await import('../src/background/index.ts');

const { closeDB, getAllReelEvents } = await import('../src/background/db.ts');
const { DIRTY_DAYS_KEY } = await import('../src/background/aggregator.ts');
const { readStorageFailure, resetStorageHealthCache } =
  await import('../src/shared/storage-health.ts');
const db = await import('../src/background/db.ts');
const aggregator = await import('../src/background/aggregator.ts');

const NOW = new Date(2026, 7, 20, 15, 0, 0).getTime();

const payload = (over = {}) => ({
  contentBuild: BUILD,
  id: `e${Math.random()}`,
  reelShortcode: 'abc',
  sessionId: 'session-1',
  startedAt: NOW,
  endedAt: NOW + 5000,
  watchDurationMs: 5000,
  captionText: 'a caption',
  hashtags: [],
  audioName: null,
  authorHandle: 'someone',
  ...over,
});

/** Invokes the router the way chrome.runtime does, and resolves its reply. */
const trustedSender = { id: 'test', url: 'chrome-extension://test/src/options/index.html' };
function send(message, sender = trustedSender) {
  return new Promise((resolve) => {
    const returned = listener(message, sender, resolve);
    if (returned !== true) resolve(undefined);
  });
}

beforeEach(async () => {
  store = { 'doomscroll:settings': { trackingEnabled: true } };
  settingsReadError = undefined;
  dirtyWriteError = undefined;
  detect.runDetection.mockReset();
  detect.runDetection.mockResolvedValue({
    detected: false,
    trigger: null,
    streak: 0,
    category: null,
    share: 0,
    baselineShare: 0,
    ratio: 0,
    windowSample: 0,
    chargedSample: 0,
    baselineSample: 0,
    reason: 'insufficient-history',
  });
  await closeDB();
  await new Promise((resolve) => {
    const request = indexedDB.deleteDatabase('doomscroll');
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
});

describe('retention policy lifecycle', () => {
  it('leaves raw history alone on a failed policy read and retries with the saved policy', async () => {
    const startedAt = Date.now() - 40 * 86_400_000;
    const view = payload({ id: 'retained', startedAt, endedAt: startedAt + 5000 });
    store['doomscroll:settings'] = { trackingEnabled: true, retentionDays: 90 };
    await send({ type: 'REEL_VIEW_LOGGED', payload: view });
    await send({ type: 'GET_SESSIONS', payload: { limit: 1 } });
    expect(await getAllReelEvents()).toHaveLength(1);
    settingsReadError = new Error('synthetic settings outage');
    alarmListener({ name: 'doomscroll:prune' });
    await send({ type: 'GET_SESSIONS', payload: { limit: 1 } });
    expect(await getAllReelEvents()).toHaveLength(1);

    settingsReadError = undefined;
    alarmListener({ name: 'doomscroll:prune' });
    await send({ type: 'GET_SESSIONS', payload: { limit: 1 } });
    expect(await getAllReelEvents()).toHaveLength(1);
    store['doomscroll:settings'].retentionDays = 30;
    alarmListener({ name: 'doomscroll:prune' });
    await send({ type: 'GET_SESSIONS', payload: { limit: 1 } });
    expect(await getAllReelEvents()).toHaveLength(0);
  });

  it.each([
    ['install', undefined, undefined, 30],
    ['update', '1.1.2', undefined, 90],
    ['update', '1.1.2', 7, 7],
    ['update', '1.2.0', undefined, 30],
    ['update', undefined, undefined, 30],
  ])('initializes the retention policy for %s from %s with preference %s', async (reason, previousVersion, saved, expected) => {
    delete store['doomscroll:settings'];
    if (saved !== undefined) store['doomscroll:settings'] = { retentionDays: saved };
    installListener({ reason, previousVersion });
    await send({ type: 'GET_SESSIONS', payload: { limit: 1 } });
    expect(store['doomscroll:settings']?.retentionDays).toBe(expected);
  });

  it.each([
    ['a new install records nothing until asked', 'install', undefined, undefined, false],
    ['an update keeps tracking for someone who never changed a setting', 'update', '1.9.2', undefined, true],
    ['an update keeps tracking when only the retention was ever written', 'update', '1.9.2', { retentionDays: 30 }, true],
    ['an update leaves a pause alone', 'update', '1.9.2', { retentionDays: 30, trackingEnabled: false }, false],
    ['an update without a known version still keeps tracking', 'update', undefined, undefined, true],
  ])('%s', async (_, reason, previousVersion, saved, tracking) => {
    delete store['doomscroll:settings'];
    if (saved) store['doomscroll:settings'] = saved;
    installListener({ reason, previousVersion });
    await send({ type: 'GET_SESSIONS', payload: { limit: 1 } });
    await send({ type: 'REEL_VIEW_LOGGED', payload: payload({ id: 'first' }) });
    expect(await getAllReelEvents()).toHaveLength(tracking ? 1 : 0);
    // Stored, not assumed, so the next update can still tell.
    expect(store['doomscroll:settings'].trackingEnabled).toBe(tracking);
  });
  it('keeps a view that was waiting while an update had not written its settings yet', async () => {
    delete store['doomscroll:settings'];
    const event = payload({ id: 'waiting' });
    const key = 'doomscroll:pendingView:waiting';
    store[key] = { event, queuedAt: Date.now() };
    expect((await send({ type: 'REEL_VIEW_LOGGED', payload: event })).ok).toBe(false);
    expect(store[key]).toBeDefined();
    installListener({ reason: 'update', previousVersion: '1.9.2' });
    await send({ type: 'GET_SESSIONS', payload: { limit: 1 } });
    expect((await send({ type: 'REEL_VIEW_LOGGED', payload: event })).ok).toBe(true);
    expect(await getAllReelEvents()).toHaveLength(1);
    expect(store[key]).toBeUndefined();
  });
  it('does not start by itself when an install that never started is updated', async () => {
    delete store['doomscroll:settings'];
    installListener({ reason: 'install' });
    await send({ type: 'GET_SESSIONS', payload: { limit: 1 } });
    installListener({ reason: 'update', previousVersion: '2.0.0' });
    await send({ type: 'REEL_VIEW_LOGGED', payload: payload({ id: 'unasked' }) });
    await send({ type: 'GET_SESSIONS', payload: { limit: 1 } });
    expect(store['doomscroll:settings'].trackingEnabled).toBe(false);
    expect(await getAllReelEvents()).toHaveLength(0);
  });

  it('does not prune history from a profile whose migration has not saved a policy', async () => {
    const startedAt = Date.now() - 40 * 86_400_000;
    const event = payload({ id: 'migration-unknown', startedAt, endedAt: startedAt + 5000 });
    await send({ type: 'REEL_VIEW_LOGGED', payload: event });
    alarmListener({ name: 'doomscroll:prune' });
    await send({ type: 'GET_SESSIONS', payload: { limit: 1 } });
    expect(await getAllReelEvents()).toHaveLength(1);
  });
});

describe('REEL_VIEW_LOGGED', () => {
  it('keeps a pending copy until the durable rollup marker can be written', async () => {
    const event = payload({ id: 'dirty-retry' });
    const key = 'doomscroll:pendingView:' + event.id;
    store[key] = { event, queuedAt: Date.now() };
    dirtyWriteError = new Error('synthetic dirty marker write failure');
    const failed = await send({ type: 'REEL_VIEW_LOGGED', payload: event });
    expect(failed.ok).toBe(false);
    expect(store[key]).toBeDefined();
    expect(await getAllReelEvents()).toHaveLength(0);
    dirtyWriteError = undefined;
    alarmListener({ name: 'doomscroll:delivery' });
    await vi.waitFor(async () => {
      expect(await getAllReelEvents()).toHaveLength(1);
      expect(store[key]).toBeUndefined();
      expect(store[DIRTY_DAYS_KEY]).toContain('2026-08-20');
    });
  });

  it('recovers later queued views when an earlier record fails, then retries it safely', async () => {
    const first = payload({ id: 'retry-first' });
    const second = payload({ id: 'retry-second', startedAt: NOW + 1, endedAt: NOW + 5001 });
    for (const event of [first, second]) {
      store['doomscroll:pendingView:' + event.id] = { event, queuedAt: Date.now() };
    }
    const original = db.recordReelViewOnce;
    const spy = vi
      .spyOn(db, 'recordReelViewOnce')
      .mockImplementation((event, classification) => {
        if (event.id === first.id) return Promise.reject(new Error('synthetic write failure'));
        return original(event, classification);
      });
    try {
      alarmListener({ name: 'doomscroll:delivery' });
      await vi.waitFor(async () => {
        expect((await getAllReelEvents()).map((event) => event.id)).toEqual([second.id]);
        expect(store['doomscroll:pendingView:' + second.id]).toBeUndefined();
      });
      expect(store['doomscroll:pendingView:' + first.id]).toBeDefined();
      spy.mockRestore();
      alarmListener({ name: 'doomscroll:delivery' });
      await vi.waitFor(async () => {
        expect(await getAllReelEvents()).toHaveLength(2);
        expect(store['doomscroll:pendingView:' + first.id]).toBeUndefined();
      });
    } finally {
      spy.mockRestore();
    }
  });
  it('stores the reel and queues its day', async () => {
    const result = await send({ type: 'REEL_VIEW_LOGGED', payload: payload() });

    expect(result).toEqual({ ok: true, data: { queued: true } });
    expect(await getAllReelEvents()).toHaveLength(1);
    expect(store[DIRTY_DAYS_KEY]).toContain('2026-08-20');
  });

  it('saves the analysis with the view so dashboards need not re-score history', async () => {
    await send({ type: 'REEL_VIEW_LOGGED', payload: payload({ captionText: 'my anxiety is spiraling tonight' }) });
    await send({ type: 'REEL_VIEW_LOGGED', payload: payload({ captionText: '✨✨' }) });
    const saved = await getAllReelEvents();
    const byText = Object.fromEntries(saved.map((e) => [e.captionText, e.analysis]));
    expect(byText['my anxiety is spiraling tonight']).toMatchObject({ status: 'classified', tone: 'anxious' });
    expect(byText['✨✨']).toMatchObject({ inputs: { emojiOnly: true } });
  });

  it('still queues the day when detection throws', async () => {
    // The regression. Aggregation is what produces the daily rollups the
    // baseline is computed from, so skipping it on a detection failure
    // starves the thing that failed — silently, and self-reinforcingly.
    detect.runDetection.mockRejectedValue(new Error('detection blew up'));

    const result = await send({ type: 'REEL_VIEW_LOGGED', payload: payload() });

    expect(await getAllReelEvents()).toHaveLength(1);
    expect(store[DIRTY_DAYS_KEY]).toContain('2026-08-20');
    // And the view still counts as logged: that is what the message promises,
    // and the content script drops the reel entirely on a rejection.
    expect(result).toEqual({ ok: true, data: { queued: true } });
  });

  it('records nothing at all while tracking is paused', async () => {
    store['doomscroll:settings'] = { trackingEnabled: false };

    const result = await send({ type: 'REEL_VIEW_LOGGED', payload: payload() });

    expect(result).toEqual({ ok: true, data: { queued: false } });
    expect(await getAllReelEvents()).toHaveLength(0);
    expect(store[DIRTY_DAYS_KEY]).toBeUndefined();
  });
});

it('builds vocabulary and creator reports from one history read with legacy response parity', async () => {
  await send({ type: 'REEL_VIEW_LOGGED', payload: payload() });
  const tuning = await send({ type: 'GET_TUNING_REPORT', payload: { limit: 24 } });
  const authors = await send({ type: 'GET_AUTHOR_STATS', payload: { limit: 10 } });
  const reads = vi.spyOn(db, 'getAllReelEvents');
  try {
    const result = await send({ type: 'GET_HISTORY_REPORTS', payload: { tuningLimit: 24, authorLimit: 10 } });
    expect(result).toEqual({
      ok: true,
      data: {
        tuning: tuning.data,
        authors: authors.data,
        // Added in 2.0, from the same single read.
        coverage: expect.objectContaining({ total: 1 }),
      },
    });
    expect(reads).toHaveBeenCalledTimes(1);
  } finally {
    reads.mockRestore();
  }
});

it('clears the reclassification checkpoint with viewing history', async () => {
  const key = 'doomscroll:reclassifyProgress';
  store[key] = { version: 14, after: { startedAt: NOW, id: 'previous-view-id' } };
  await send({ type: 'CLEAR_DATA', payload: {} });
  expect(store[key]).toBeUndefined();
});

describe('the router itself', () => {
  it('releases the channel for a message it does not handle', async () => {
    // Returning true would leave the sender hanging until the port closed.
    expect(listener({ type: 'NOT_A_REAL_MESSAGE', payload: {} }, {}, () => {})).toBe(false);
  });

  it('holds the channel open for a message it does handle', async () => {
    // The mirror of the case above: returning anything but true here closes
    // the port before the async handler can reply, and every read silently
    // resolves undefined.
    expect(listener({ type: 'GET_SETTINGS', payload: {} }, trustedSender, () => {})).toBe(true);
  });

  it('wraps a handler result in the ok envelope', async () => {
    const result = await send({ type: 'GET_SETTINGS', payload: {} });
    expect(result.ok).toBe(true);
    expect(result.data).toHaveProperty('trackingEnabled');
  });
});

describe('CLEAR_DATA', () => {
  it('leaves nothing behind but the settings and markers that hold no history', async () => {
    const HEALTH = await import('../src/shared/notification-health.ts');
    store[HEALTH.TEST_NOTICE_KEY] = { id: 'sample', at: NOW };
    store[HEALTH.TEST_NOTICE_ENDED_KEY] = { id: 'sample', at: NOW };
    await send({ type: 'CLEAR_DATA', payload: {} });
    expect(store[HEALTH.TEST_NOTICE_KEY]).toBeUndefined();
    expect(store[HEALTH.TEST_NOTICE_ENDED_KEY]).toBeUndefined();
  });

  it('rotates the minimal-mode pseudonym secret', async () => {
    // Old exports must not be linkable to reels saved after a full deletion.
    store['doomscroll:pseudonymSecret'] = 'a'.repeat(64);
    await send({ type: 'CLEAR_DATA', payload: {} });
    expect(store['doomscroll:pseudonymSecret']).toBeUndefined();
  });

  it('forgets the days still queued for a rollup', async () => {
    // Left behind, the queue rolls the deleted days up as empty aggregates on
    // the next alarm — putting days back on the charts after a wipe.
    const { getDailyAggregates } = await import('../src/background/db.ts');

    await send({ type: 'REEL_VIEW_LOGGED', payload: payload() });
    expect(store[DIRTY_DAYS_KEY]).toContain('2026-08-20');

    await send({ type: 'CLEAR_DATA', payload: {} });
    expect(store[DIRTY_DAYS_KEY]).toBeUndefined();

    // And flushing now finds nothing to resurrect.
    const { flushDirtyDays } = await import('../src/background/aggregator.ts');
    await flushDirtyDays();
    expect(await getDailyAggregates('2026-08-01', '2026-08-31')).toEqual([]);
  });

  it('ends a break that is still running', async () => {
    // Otherwise the reminder keeps interrupting someone who has just asked for
    // everything to be forgotten, pointing at a record that no longer exists.
    const { beginBreak, readBreak } = await import('../src/background/intervene.ts');
    await beginBreak('i1', NOW);
    expect(await readBreak()).not.toBeNull();

    await send({ type: 'CLEAR_DATA', payload: {} });

    expect(await readBreak()).toBeNull();
  });

  it('does not record that break as one the user broke', async () => {
    // Ending it is a consequence of the deletion, not a statement about them.
    const { beginBreak } = await import('../src/background/intervene.ts');
    const { putInterventionLog, getInterventionLog } = await import('../src/background/db.ts');

    await putInterventionLog({
      id: 'i1',
      at: NOW,
      sessionId: 's1',
      level: 'overlay',
      category: 'sad',
      streak: 12,
      share: 0.8,
      ratio: 2,
      outcome: 'accepted',
      respondedAt: NOW,
      breakStartedAt: null,
      breakEndedEarlyAt: null,
    });
    await beginBreak('i1', NOW);
    await send({ type: 'CLEAR_DATA', payload: {} });

    // The row is gone with the rest of the history; nothing was stamped on the
    // way out, which is what would have happened had this counted as early.
    expect(await getInterventionLog()).toHaveLength(0);
  });
});

describe('a database that will not take writes', () => {
  // Without this the popup reads "Nothing tracked yet" — the same words it
  // uses when you simply have not scrolled — while every reel is being lost.
  it('records the failure where the dashboard can find it', async () => {
    resetStorageHealthCache();
    const spy = vi
      .spyOn(db, 'recordReelViewOnce')
      .mockRejectedValue(new Error('QuotaExceededError'));

    await send({ type: 'REEL_VIEW_LOGGED', payload: payload() });

    const failure = await readStorageFailure();
    expect(failure).not.toBeNull();
    expect(failure.message).toContain('QuotaExceededError');
    spy.mockRestore();
  });

  it('does not aggregate a day whose reel was never stored', async () => {
    resetStorageHealthCache();
    const spy = vi.spyOn(db, 'recordReelViewOnce').mockRejectedValue(new Error('disk full'));

    await send({ type: 'REEL_VIEW_LOGGED', payload: payload() });

    // Nothing was written, so there is nothing to roll up — marking the day
    // dirty would schedule an aggregate over an event that does not exist.
    expect(store[DIRTY_DAYS_KEY]).toBeUndefined();
    spy.mockRestore();
  });

  it('clears the warning once writes start working again', async () => {
    resetStorageHealthCache();
    const spy = vi.spyOn(db, 'recordReelViewOnce').mockRejectedValue(new Error('disk full'));
    await send({ type: 'REEL_VIEW_LOGGED', payload: payload() });
    expect(await readStorageFailure()).not.toBeNull();
    spy.mockRestore();

    await send({ type: 'REEL_VIEW_LOGGED', payload: payload() });
    expect(await readStorageFailure()).toBeNull();
  });
});

describe('what counts as a storage failure', () => {
  it('does not blame storage for a classifier that threw', async () => {
    // The message a storage failure produces sends the user to look at their
    // disk. Attributing an unrelated throw to it sends them to look at the one
    // thing that was working.
    resetStorageHealthCache();
    const classify = await import('../src/background/classify.ts');
    const spy = vi.spyOn(classify, 'classifyReel').mockImplementation(() => {
      throw new Error('lexicon exploded');
    });

    await send({ type: 'REEL_VIEW_LOGGED', payload: payload() });

    expect(await readStorageFailure()).toBeNull();
    spy.mockRestore();
  });
});

describe('UPDATE_SETTINGS replies with what was stored', () => {
  // The page applies a settings change optimistically and then adopts this
  // reply. When it was `{ ok: true }` the optimistic value was the only one
  // the page ever had, so an out-of-range number stayed on screen looking
  // saved while detection ran on the clamped one.
  it('returns the clamped value, not the value that was sent', async () => {
    const reply = await send({
      type: 'UPDATE_SETTINGS',
      payload: { patternWindowSize: 999 },
    });

    expect(reply.ok).toBe(true);
    expect(reply.data.patternWindowSize).toBe(100);
  });

  it('returns the floor when the field was emptied', async () => {
    // An emptied <input type="number"> reads as 0, which is a window that can
    // never fire. The page has to be told the stored value is 8.
    const reply = await send({
      type: 'UPDATE_SETTINGS',
      payload: { patternWindowSize: 0 },
    });

    expect(reply.data.patternWindowSize).toBeGreaterThan(0);
    expect(reply.data.patternWindowSize).toBe(
      (await send({ type: 'GET_SETTINGS', payload: {} })).data.patternWindowSize,
    );
  });

  it('returns the whole settings object, not just the patched field', async () => {
    const reply = await send({
      type: 'UPDATE_SETTINGS',
      payload: { trackingEnabled: false },
    });

    expect(reply.data.trackingEnabled).toBe(false);
    expect(reply.data.watchedCategories).toBeInstanceOf(Array);
    expect(reply.data.interventionLevels).toBeTruthy();
  });
});

describe('EXPORT_DATA builds one export per call', () => {
  beforeEach(async () => {
    await send({ type: 'REEL_VIEW_LOGGED', payload: payload() });
  });

  it('returns the reels CSV under its own filename', async () => {
    const { data } = await send({ type: 'EXPORT_DATA', payload: { which: 'reels' } });

    expect(data.filename).toBe('doomscroll-reels.csv');
    expect(data.csv).toContain('reelShortcode');
  });

  it('returns the detection log under its own filename', async () => {
    const { data } = await send({ type: 'EXPORT_DATA', payload: { which: 'detection' } });

    expect(data.filename).toBe('doomscroll-detection-log.csv');
  });

  it('refuses a kind of export it does not know', async () => {
    for (const which of ['everything', undefined]) {
      expect(await send({ type: 'EXPORT_DATA', payload: { which } })).toMatchObject({ ok: false });
    }
  });

  it('reads only the store the caller asked for', async () => {
    // The point of the `which` parameter. Building all three meant a click on
    // "Export reels" walked both logs as well and threw the results away.
    const reels = vi.spyOn(db, 'getAllReelEvents');
    const detection = vi.spyOn(db, 'getDetectionLog');

    await send({ type: 'EXPORT_DATA', payload: { which: 'reels' } });

    expect(reels).toHaveBeenCalled();
    expect(detection).not.toHaveBeenCalled();
    reels.mockRestore();
    detection.mockRestore();
  });
});

describe('changing the session gap rebuilds history', () => {
  // sessionGapThresholdMs is baked into every stored aggregate's
  // longestBingeMs. Nothing reacted to it changing, and only today is ever
  // recomputed on demand, so past days kept the old value permanently and the
  // dashboard mixed two different measures on one chart.
  const MIN = 60_000;

  it('recomputes past days when the gap actually changes', async () => {
    const spy = vi.spyOn(aggregator, 'recomputeAllDays').mockResolvedValue([]);

    await send({ type: 'UPDATE_SETTINGS', payload: { sessionGapThresholdMs: 10 * MIN } });

    expect(spy).toHaveBeenCalledWith(10 * MIN);
    spy.mockRestore();
  });

  it('does not rebuild when the gap is unchanged', async () => {
    await send({ type: 'UPDATE_SETTINGS', payload: { sessionGapThresholdMs: 10 * MIN } });
    const spy = vi.spyOn(aggregator, 'recomputeAllDays').mockResolvedValue([]);

    await send({ type: 'UPDATE_SETTINGS', payload: { sessionGapThresholdMs: 10 * MIN } });

    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('does not rebuild for a setting that has nothing to do with rollups', async () => {
    const spy = vi.spyOn(aggregator, 'recomputeAllDays').mockResolvedValue([]);

    await send({ type: 'UPDATE_SETTINGS', payload: { debugHud: true } });

    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('compares against the stored value, not the clamped patch', async () => {
    // 500 minutes clamps to the 120-minute ceiling. Sending it twice must
    // rebuild once: the second write stores the same value as the first.
    await send({ type: 'UPDATE_SETTINGS', payload: { sessionGapThresholdMs: 500 * MIN } });
    const spy = vi.spyOn(aggregator, 'recomputeAllDays').mockResolvedValue([]);

    await send({ type: 'UPDATE_SETTINGS', payload: { sessionGapThresholdMs: 500 * MIN } });

    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('still replies with the stored settings when the rebuild fails', async () => {
    const spy = vi
      .spyOn(aggregator, 'recomputeAllDays')
      .mockRejectedValue(new Error('disk full'));

    const reply = await send({
      type: 'UPDATE_SETTINGS',
      payload: { sessionGapThresholdMs: 7 * MIN },
    });

    expect(reply.ok).toBe(true);
    expect(reply.data.sessionGapThresholdMs).toBe(7 * MIN);
    spy.mockRestore();
  });
});

describe('delivery and sender regressions', () => {
  it('assigns queued views a shared worker session and preserves it on retry', async () => {
    const first = payload({ sessionId: 'doomscroll:unassigned' });
    const second = payload({
      sessionId: 'doomscroll:unassigned',
      startedAt: NOW + 6000,
      endedAt: NOW + 11000,
    });
    await send({ type: 'REEL_VIEW_LOGGED', payload: first });
    await send({ type: 'REEL_VIEW_LOGGED', payload: second });
    await send({ type: 'REEL_VIEW_LOGGED', payload: first });
    const events = await getAllReelEvents();
    expect(events).toHaveLength(2);
    expect(events[0].sessionId).not.toBe('doomscroll:unassigned');
    expect(events[0].sessionId).toBe(events[1].sessionId);
  });

  it('reconsiders a recent view when recovery beat the live message', async () => {
    const event = payload({ startedAt: Date.now() - 5000, endedAt: Date.now() });
    await send({ type: 'REEL_VIEW_LOGGED', payload: event });
    detect.runDetection.mockClear();
    await send(
      { type: 'REEL_VIEW_LOGGED', payload: event },
      {
        id: 'test',
        url: 'https://www.instagram.com/reels/example/',
        tab: { id: 42 },
      },
    );
    expect(await getAllReelEvents()).toHaveLength(1);
    expect(detect.runDetection).toHaveBeenCalledOnce();
  });

  it.each(['CLEAR_DATA', 'UPDATE_SETTINGS', 'EXPORT_DATA', 'GET_SESSION_REELS', 'REVIEW_REEL'])(
    'rejects %s from content scripts',
    async (type) => {
      expect(
        await send(
          { type, payload: {} },
          {
            id: 'test',
            url: 'https://www.instagram.com/reels/example/',
            tab: { id: 42 },
          },
        ),
      ).toEqual({ ok: false, error: 'Unauthorized message sender' });
    },
  );

  it('rejects a different extension even with a forged page URL', async () => {
    expect(
      (
        await send(
          { type: 'GET_SETTINGS', payload: {} },
          {
            id: 'other',
            url: trustedSender.url,
          },
        )
      ).ok,
    ).toBe(false);
  });

  it('serves settings while a history export is blocked', async () => {
    let release;
    const spy = vi.spyOn(db, 'getAllReelEvents').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const exporting = send({ type: 'EXPORT_DATA', payload: { which: 'reels' } });
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    try {
      expect((await send({ type: 'GET_SETTINGS', payload: {} })).ok).toBe(true);
    } finally {
      release([]);
      await exporting;
      spy.mockRestore();
    }
  });

  it('rejects a caption outcome that is not a known state', async () => {
    const reply = await send(
      { type: 'EXTRACTION_OBSERVED', payload: { hasAuthor: true, hasText: true, hasAudio: false, fromFiber: true,
        audioChannel: null, bridgeStatus: 'ok', now: NOW, caption: 'the text of a caption' } },
      { id: 'test', url: 'https://www.instagram.com/reels/example/', tab: { id: 7 } },
    );
    expect(reply.error).toContain('Invalid extraction sample');
    expect(store['doomscroll:extractionHealth']).toBeUndefined();
  });

  it('counts extraction samples from two tabs without dropping one', async () => {
    const sender = {
      id: 'test',
      url: 'https://www.instagram.com/reels/example/',
      tab: { id: 7 },
    };
    const sample = (hasAuthor) => ({
      type: 'EXTRACTION_OBSERVED',
      payload: {
        hasAuthor,
        hasText: true,
        hasAudio: false,
        fromFiber: true,
        audioChannel: null,
        bridgeStatus: 'ok',
        now: NOW,
      },
    });
    await Promise.all([send(sample(true), sender), send(sample(false), sender)]);
    expect(store['doomscroll:extractionHealth'].samples).toBe(2);
    expect(store['doomscroll:extractionHealth'].missingAuthor).toBe(1);
    await send({ type: 'CLEAR_DATA', payload: {} });
    await send(sample(true), sender);
    expect(store['doomscroll:extractionHealth']).toBeUndefined();
  });
});

it('saves reviews independently, preserves them on relabel, and deletes them with history', async () => {
  const { flushDirtyDays } = await import('../src/background/aggregator.ts');
  const event = payload({ captionText: 'guitar cover' });
  await send({ type: 'REEL_VIEW_LOGGED', payload: event });
  await flushDirtyDays();
  const response = await send({
    type: 'REVIEW_REEL',
    payload: { id: event.id, topic: 'fashion', tone: null },
  });
  expect(response.ok).toBe(true);
  expect(response.data.review.predictedTopic).toBe('music');
  expect(response.data.category).toBe('music');
  // A correction is reminder evidence, so its day must be totalled again.
  expect(await flushDirtyDays()).toHaveLength(1);
  const { reclassifyAll } = await import('../src/background/reclassify.ts');
  await reclassifyAll();
  expect((await db.getReelEvent(event.id)).review.topic).toBe('fashion');
  await send({ type: 'CLEAR_DATA', payload: {} });
  expect(await db.getReelEvent(event.id)).toBeUndefined();
  expect(
    (
      await send({
        type: 'REVIEW_REEL',
        payload: { id: event.id, topic: 'fashion', tone: null },
      })
    ).ok,
  ).toBe(false);
});

it('takes viewing time only from an Instagram page, not from one of its own', async () => {
  store['doomscroll:settings'] = { trackingEnabled: true, timeReminderMinutes: 5 };
  const tick = (url) => {
    const end = Date.now();
    return send({ type: 'TIME_TICK', payload: { start: end - 1000, end } }, { id: 'test', url, tab: { id: 7 } });
  };
  expect((await tick('chrome-extension://test/src/options/index.html')).data).toBe(false);
  expect(store['doomscroll:timeReminder']).toBeUndefined();
  await tick('https://www.instagram.com/reels/example/');
  expect(store['doomscroll:timeReminder'].spentMs).toBe(1000);
});

it('keeps only known words about what the page was doing, and forgets them with the history', async () => {
  const page = { id: 'test', url: 'https://www.instagram.com/reels/example/', tab: { id: 7 } };
  const say = (state) => send({ type: 'TIMER_STATE', payload: { state } }, page);
  const kept = () => store['doomscroll:limitTrace']?.page?.state;
  expect((await say('other-window')).ok).toBe(true);
  expect(kept()).toBe('other-window');
  expect((await say('watching something private')).ok).toBe(false);
  expect(kept()).toBe('other-window');
  // A new limit starts a new record, so an old reason is not blamed for it.
  await send({ type: 'UPDATE_SETTINGS', payload: { timeReminderMinutes: 1 } });
  expect(store['doomscroll:limitTrace'].page).toBeNull();
  await say('idle');
  await send({ type: 'CLEAR_DATA', payload: {} });
  expect(store['doomscroll:limitTrace']).toBeUndefined();
});

it('stores an older first delivery without raising a desktop reminder', async () => {
  await send({ type: 'UPDATE_SETTINGS', payload: { interventionEnabled: true } });
  detect.runDetection.mockResolvedValueOnce({ detected: true, category: 'sad', streak: 8 });
  const t = Date.now() - 120000;
  const notify = vi.spyOn(chrome.notifications, 'create');
  try {
    await send({ type: 'REEL_VIEW_LOGGED', payload: payload({ startedAt: t - 5000, endedAt: t }) },
      { id: 'test', url: 'https://www.instagram.com/reels/', tab: { id: 11 } });
    expect(await getAllReelEvents()).toHaveLength(1);
    expect(notify).not.toHaveBeenCalled();
    expect(await db.getInterventionLog()).toHaveLength(0);
  } finally {
    notify.mockRestore();
  }
});

it.each(['pause', 'delete'])('honors %s while classification is still running', async action => {
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  const classify = await import('../src/background/classify.ts');
  const spy = vi.spyOn(classify, 'classifyReel').mockReturnValueOnce(delayed);
  try {
    const capture = send({ type: 'REEL_VIEW_LOGGED', payload: payload() });
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    const control = action === 'pause'
      ? { type: 'UPDATE_SETTINGS', payload: { trackingEnabled: false } }
      : { type: 'CLEAR_DATA', payload: {} };
    expect((await send(control)).ok).toBe(true);
    release(null);
    expect((await capture).data.queued).toBe(false);
    expect(await db.getAllReelEvents()).toHaveLength(0);
  } finally {
    release(null);
    spy.mockRestore();
  }
});

describe('REMINDER_ENDED', () => {
  const instagram = { id: 'test', url: 'https://www.instagram.com/reels/example/', tab: { id: 7 }, frameId: 0 };
  const seed = async () => {
    const { putInterventionLog } = await import('../src/background/db.ts');
    await putInterventionLog({
      id: 'notify-s1', at: NOW, sessionId: 's1', level: 'notify', category: 'sad', streak: 5, share: 0.8,
      ratio: 2, outcome: 'pending', respondedAt: null, deliveredAt: NOW, channel: 'page',
      deliveryState: 'rendered', breakStartedAt: null, breakEndedEarlyAt: null,
    });
  };
  const ended = (payload) => ({ type: 'REMINDER_ENDED', payload: { kind: 'pattern', id: 'notify-s1', ...payload } });

  it('accepts an expiry or a withdrawal from the Instagram page and closes the reminder', async () => {
    const { getInterventionLog } = await import('../src/background/db.ts');
    await seed();
    expect(await send(ended({ state: 'expired', reason: 'timed-out' }), instagram)).toEqual({ ok: true, data: { ok: true } });
    expect((await getInterventionLog())[0]).toMatchObject({ deliveryState: 'expired', deliveryReason: 'timed-out' });
  });

  it('refuses endings and reasons the page may not claim', async () => {
    const { getInterventionLog } = await import('../src/background/db.ts');
    await seed();
    // The page may not record an answer, a failure, or a reason from another ending.
    for (const payload of [
      { state: 'dismissed', reason: 'timed-out' },
      { state: 'failed', reason: 'interrupted' },
      { state: 'expired', reason: 'tracking-paused' },
      { state: 'cancelled', reason: 'no-response' },
    ]) {
      expect((await send(ended(payload), instagram)).ok).toBe(false);
    }
    expect((await send({ type: 'REMINDER_ENDED', payload: { kind: 'test', id: 'x', state: 'expired', reason: 'timed-out' } }, instagram)).ok).toBe(false);
    expect((await getInterventionLog())[0].deliveryState).toBe('rendered');
  });

  it('settles reminders left open when the dashboard reads the log', async () => {
    const { putInterventionLog } = await import('../src/background/db.ts');
    await putInterventionLog({
      id: 'overlay-1', at: Date.now() - 10 * 60_000, sessionId: 's1', level: 'overlay', category: 'sad', streak: 10,
      share: 0.8, ratio: 2, outcome: 'pending', respondedAt: null, deliveredAt: null,
      deliveryState: 'requested', breakStartedAt: null, breakEndedEarlyAt: null,
    });
    const { data } = await send({ type: 'GET_INTERVENTION_LOG', payload: {} });
    expect(data[0]).toMatchObject({ deliveryState: 'failed', deliveryReason: 'interrupted' });
  });
});

describe('desktop reminders closed or clicked in the system', () => {
  const seed = async (id) => {
    const { putInterventionLog } = await import('../src/background/db.ts');
    await putInterventionLog({
      id, at: NOW, sessionId: 's1', level: 'notify', category: 'sad', streak: 5, share: 0.8, ratio: 2,
      outcome: 'pending', respondedAt: null, deliveredAt: NOW, channel: 'desktop',
      deliveryState: 'api-accepted', breakStartedAt: null, breakEndedEarlyAt: null,
    });
  };
  const rowOf = async (id) => (await db.getInterventionLog()).find((e) => e.id === id);

  it('records a close by the person as dismissed and a close by the system as expired, never as seen', async () => {
    await seed('notify-a');
    await seed('notify-b');
    expect(chrome.notifications.onClosed.listeners).toHaveLength(1);
    const [closed] = chrome.notifications.onClosed.listeners;
    closed('notify-a', true);
    closed('notify-b', false);
    await vi.waitFor(async () => {
      expect(await rowOf('notify-a')).toMatchObject({ outcome: 'bypassed', deliveryState: 'dismissed' });
      expect(await rowOf('notify-b')).toMatchObject({
        outcome: 'pending',
        deliveryState: 'expired',
        deliveryReason: 'closed-by-system',
      });
    });
  });

  it('opens Doomscroll from a click and records why the reminder ended', async () => {
    await seed('notify-c');
    const open = vi.spyOn(chrome.runtime, 'openOptionsPage');
    chrome.notifications.onClicked.listeners[0]('notify-c');
    expect(open).toHaveBeenCalled();
    await vi.waitFor(async () =>
      expect(await rowOf('notify-c')).toMatchObject({ deliveryState: 'dismissed', deliveryReason: 'opened-dashboard' }),
    );
    open.mockRestore();
  });

  it('ignores closes for notifications that are not reminders', async () => {
    const [closed] = chrome.notifications.onClosed.listeners;
    closed('some-test-notification', true);
    await new Promise((r) => setTimeout(r, 10));
    expect(store['doomscroll:notificationHealth']).toBeUndefined();
  });
});

it('deletes the coordination reservation with history', async () => {
  store['doomscroll:lastReminder'] = { at: NOW, kind: 'repetition', id: 'notify-s' };
  await send({ type: 'CLEAR_DATA', payload: {} });
  expect(store['doomscroll:lastReminder']).toBeUndefined();
});

it('never sends minimal, paused, replayed or expired views to the text window', async () => {
  const { RepetitionWindow } = await import('../src/shared/repetition.ts');
  const observe = vi.spyOn(RepetitionWindow.prototype, 'observe');
  const sender = { id: 'test', tab: {id: 17}, documentId: 'private-test', url: 'https://www.instagram.com/reels/' };
  const at = Date.now();
  const submit = (id, end = at) => send({type:'REEL_VIEW_LOGGED', payload: payload({
    id, reelShortcode: 'unique' + id, captionText: 'private mountain hiking weather',
    startedAt: end - 500, endedAt: end, watchDurationMs: 500,
  })}, sender);
  try {
    await send({type:'UPDATE_SETTINGS', payload: {repetitionEnabled:true, collectionMode:'minimal'}});
    await submit('minimal');
    expect((await getAllReelEvents())[0]).toMatchObject({minimized:true, captionText:null});
    await send({type:'UPDATE_SETTINGS', payload: {collectionMode:'standard', remindersPausedUntil:at + 60000}});
    await submit('paused');
    await send({type:'UPDATE_SETTINGS', payload: {remindersPausedUntil:0}});
    await submit('expired', at - 20000);
    expect(observe).not.toHaveBeenCalled();
    await submit('fresh');
    await submit('fresh');
    expect(observe).toHaveBeenCalledTimes(1);
  } finally {
    observe.mockRestore();
  }
});

const feedSender = { id:'test', url:'https://www.instagram.com/reels/', tab:{id:7},frameId:0 };
it('rejects an obsolete or unversioned live tab and identifies the current worker',async()=>{
  const check=await send({type:'CHECK_BUILD',payload:{build:BUILD}},feedSender);
  expect(check.data).toMatchObject({compatible:true,build:BUILD,classifier:LEXICON_VERSION,taxonomy:2});
  for(const contentBuild of [undefined,'1.9.1/model/capture-1']){
    const reply=await send({type:'REEL_VIEW_LOGGED',payload:payload({contentBuild})},feedSender);
    expect(reply.error).toContain('Refresh');
  }
  expect(await getAllReelEvents()).toHaveLength(0);
});

/** The experimental build saves a view first and improves its labels afterwards. */
const improved = (id) => vi.waitFor(async () => {
  const event = (await getAllReelEvents()).find((e) => !id || e.id === id);
  expect(event?.audit.media).not.toBe('pending');
  expect(event).toBeDefined();
  return event;
});

it('saves before delayed media, and cannot restore a cleared observation',async()=>{
  const model = await import('../src/background/model.ts');
  let finish;
  const pending=vi.spyOn(model,'recognizeMedia').mockImplementation(()=>new Promise(resolve=>{finish=resolve}));
  try {
    await send({type:'UPDATE_SETTINGS',payload:{classificationMode:'local-ml',mediaAnalysis:true}});
    const delivery=send({type:'REEL_VIEW_LOGGED',payload:payload({startedAt:Date.now()-6000,endedAt:Date.now()}),
      media:{audio:'silent'}},feedSender);
    await vi.waitFor(()=>expect(finish).toBeDefined());
    expect((await delivery).data).toEqual({queued:true});
    expect(await getAllReelEvents()).toMatchObject([{audit:{media:'pending',state:'partial'}}]);
    expect((await getAllReelEvents())[0].analysis).toBeDefined();
    await send({type:'CLEAR_DATA',payload:{}});
    finish({ocr:'sensitive',speech:'',report:{ocr:'read',speech:'silent'}});
    // A later view is analysed after this one, so its result means this one is done.
    await send({type:'REEL_VIEW_LOGGED',payload:payload({id:'later',startedAt:Date.now()+1,endedAt:Date.now()+2,watchDurationMs:1})},feedSender);
    await improved('later');
    expect((await getAllReelEvents()).map(e=>e.id)).toEqual(['later']);
  } finally {pending.mockRestore()}
});

it('records media timeout as partial, leaves missing OCR unattempted and excludes raw data',async()=>{
  const model=await import('../src/background/model.ts');
  const pending=vi.spyOn(model,'recognizeMedia').mockRejectedValue(new Error('Model timeout'));
  try{
    await send({type:'UPDATE_SETTINGS',payload:{classificationMode:'local-ml',mediaAnalysis:true}});
    const delivery=await send({type:'REEL_VIEW_LOGGED',payload:payload(),media:{audio:'sampled',pcm:'A'.repeat(86000)}},feedSender);
    expect(delivery.ok).toBe(true);
    const e=await improved();
    expect(e.mediaReport).toMatchObject({ocr:'unavailable',speech:'timeout'});
    expect(e.audit).toMatchObject({worker:BUILD,delivery:'live',state:'partial'});
    expect(JSON.stringify(e)).not.toContain('A'.repeat(100));
    expect(e.audit.queueMs).toBeGreaterThanOrEqual(0);
    expect(e.audit.processMs).toBeGreaterThanOrEqual(0);
    // Diagnostics keep a count, times and a category: nothing about the view.
    expect(store['doomscroll:pipelineHealth']).toMatchObject({samples:1,lastFailure:{category:'media-timeout'}});
    expect(JSON.stringify(store['doomscroll:pipelineHealth'])).not.toMatch(/caption|someone|abc/);
    await send({type:'CLEAR_DATA',payload:{}});
    expect(store['doomscroll:pipelineHealth']).toBeUndefined();
  } finally {pending.mockRestore()}
});

it('refuses a view from another edit of the same version',async()=>{
  const other=BUILD.replace(/[0-9a-f]{12}$/,'0'.repeat(12));
  expect((await send({type:'CHECK_BUILD',payload:{build:other}},feedSender)).data.compatible).toBe(false);
  expect((await send({type:'REEL_VIEW_LOGGED',payload:payload({contentBuild:other})},feedSender)).ok).toBe(false);
  expect(await getAllReelEvents()).toHaveLength(0);
});

describe('the Reel limit', () => {
  const KEY = 'doomscroll:reelCount';
  const view = (id) => send({ type: 'REEL_VIEW_LOGGED', payload: payload({ id, reelShortcode: id, startedAt: Date.now() - 1, endedAt: Date.now(), watchDurationMs: 1 }) }, feedSender);
  let shown;
  beforeEach(async () => {
    shown = [];
    chrome.tabs = { sendMessage: async (_, m) => { if (m.type === 'SHOW_TIME_REMINDER') shown.push(m); return true; } };
    await send({ type: 'UPDATE_SETTINGS', payload: { reelReminderCount: 2 } });
    store[KEY].since = 0;
  });

  it('counts saved views once each, even when detection fails', async () => {
    detect.runDetection.mockRejectedValue(new Error('broken'));
    await view('limit-a'); await view('limit-a');
    expect(store[KEY]).toMatchObject({ seen: 1, delivered: false });
    await view('limit-b');
    expect(shown).toEqual([{ type: 'SHOW_TIME_REMINDER', id: store[KEY].reminderId, reels: 2 }]);
    expect((await send({ type: 'TIME_RESPONSE', payload: { id: shown[0].id, action: 'snooze' } }, feedSender)).data).toBe(true);
    expect(store[KEY].target).toBe(12);
  });

  it('leaves out saved views that began before the limit was set', async () => {
    await view('limit-old');
    store[KEY] = { ...store[KEY], since: Date.now() + 5, seen: 0 };
    await new Promise((done) => setTimeout(done, 10));
    await view('limit-new');
    expect(store[KEY]).toMatchObject({ seen: 1, delivered: false });
  });

  it('clears progress when the limit changes, tracking stops or history is deleted', async () => {
    await view('limit-c');
    await send({ type: 'UPDATE_SETTINGS', payload: { reelReminderCount: 50 } });
    expect(store[KEY]).toMatchObject({ limit: 50, seen: 0, sessionId: null });
    await send({ type: 'UPDATE_SETTINGS', payload: { debugHud: false } });
    expect(store[KEY]).toBeDefined();
    await send({ type: 'CLEAR_DATA', payload: {} });
    expect(store[KEY]).toBeUndefined();
    await send({ type: 'UPDATE_SETTINGS', payload: { reelReminderCount: 10 } });
    await send({ type: 'UPDATE_SETTINGS', payload: { trackingEnabled: false } });
    expect(store[KEY]).toBeUndefined();
  });
});

describe('the Reel limit across a pause', () => {
  it('does not count views saved before tracking was switched on again', async () => {
    chrome.tabs = { sendMessage: async () => true };
    const view = (id) => send({ type: 'REEL_VIEW_LOGGED', payload: payload({ id, reelShortcode: id, startedAt: Date.now() - 1, endedAt: Date.now(), watchDurationMs: 1 }) }, feedSender);
    await send({ type: 'UPDATE_SETTINGS', payload: { reelReminderCount: 10 } });
    await view('before-a'); await view('before-b');
    await send({ type: 'UPDATE_SETTINGS', payload: { trackingEnabled: false } });
    await new Promise((done) => setTimeout(done, 5));
    await send({ type: 'UPDATE_SETTINGS', payload: { trackingEnabled: true } });
    await new Promise((done) => setTimeout(done, 5));
    await view('after-a');
    await new Promise((done) => setTimeout(done, 5));
    await view('after-b');
    expect(await getAllReelEvents()).toHaveLength(4);
    expect(store['doomscroll:reelCount']).toMatchObject({ limit: 10, seen: 2 });
  });
});

describe('image and sound scheduling', () => {
  const sound = { audio: 'sampled', pcm: 'A'.repeat(86000) };
  const heard = { ocr: '', speech: '', report: { ocr: 'unavailable', speech: 'empty' } };
  let model, recognize;
  const log = (id, change = {}) => send({ type: 'REEL_VIEW_LOGGED', payload: payload({ id, reelShortcode: id, captionText: 'okay so this one', hashtags: [], startedAt: Date.now() - 8000, endedAt: Date.now(), watchDurationMs: 6000, ...change }), media: sound }, feedSender);
  const view = async (id, change) => { await log(id, change); await improved(id); };
  const stored = async (id) => (await getAllReelEvents()).find((e) => e.id === id);
  const media = async (id) => (await stored(id)).audit.media;
  beforeEach(async () => {
    model = await import('../src/background/model.ts');
    recognize = vi.spyOn(model, 'recognizeMedia').mockResolvedValue(heard);
    await send({ type: 'UPDATE_SETTINGS', payload: { classificationMode: 'local-ml', mediaAnalysis: false } });
    await send({ type: 'UPDATE_SETTINGS', payload: { mediaAnalysis: true } });
  });
  afterEach(() => recognize.mockRestore());

  it('reads only a properly watched view whose text says little', async () => {
    await view('plain');
    await view('short', { watchDurationMs: 1200 });
    await view('clear', { captionText: 'easy pasta recipe for dinner', hashtags: ['food', 'recipe'] });
    expect(recognize).toHaveBeenCalledTimes(1);
    expect([await media('plain'), await media('short'), await media('clear')]).toEqual(['sampled', 'short-view', 'not-needed']);
    // Good text is a finished analysis. A skipped short view is not.
    expect((await stored('short')).audit.state).toBe('partial');
  });

  it('pauses after two failures in a row, and switching it on again retries', async () => {
    recognize.mockRejectedValue(new Error('Model timeout'));
    for (const id of ['a', 'b', 'c']) await view(id);
    expect(recognize).toHaveBeenCalledTimes(2);
    expect(await media('c')).toBe('backed-off');
    expect(store['doomscroll:pipelineHealth'].lastFailure.category).toBe('backed-off');
    await send({ type: 'UPDATE_SETTINGS', payload: { mediaAnalysis: false } });
    await send({ type: 'UPDATE_SETTINGS', payload: { mediaAnalysis: true } });
    await view('d');
    expect(recognize).toHaveBeenCalledTimes(3);
  });

  it('gives a cancelled result to no view, saves the view, and does not count it as a failure', async () => {
    recognize.mockRejectedValue(new Error(model.CANCELLED));
    const semantic = vi.spyOn(model, 'classifyWithModel');
    for (const id of ['x', 'y', 'z']) await view(id);
    expect(recognize).toHaveBeenCalledTimes(3);
    expect(await stored('z')).toMatchObject({ audit: { media: 'cancelled', state: 'partial' } });
    expect(semantic).not.toHaveBeenCalled();
    semantic.mockRestore();
  });

  it('saves and counts every view at once while the model is stuck on the first', async () => {
    let finish;
    recognize.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await send({ type: 'UPDATE_SETTINGS', payload: { reelReminderCount: 3 } });
    store['doomscroll:reelCount'].since = 0;
    detect.runDetection.mockClear();
    for (const id of ['q1', 'q2', 'q3']) await log(id);
    expect((await getAllReelEvents()).map((e) => e.audit.media)).toEqual(['pending', 'pending', 'pending']);
    expect(store['doomscroll:reelCount'].seen).toBe(3);
    // Content reminders wait for the final labels.
    expect(detect.runDetection).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(finish).toBeDefined());
    recognize.mockResolvedValue(heard);
    finish(heard);
    for (const id of ['q1', 'q2', 'q3']) await improved(id);
    await vi.waitFor(() => expect(detect.runDetection).toHaveBeenCalledTimes(3));
    expect(await getAllReelEvents()).toHaveLength(3);
    await send({ type: 'UPDATE_SETTINGS', payload: { reelReminderCount: 0 } });
  });

  it('keeps a correction made while the view waited, and its session', async () => {
    let finish;
    recognize.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await log('fixme');
    await send({ type: 'REVIEW_REEL', payload: { id: 'fixme', topic: 'travel', tone: null } });
    const before = await stored('fixme');
    await vi.waitFor(() => expect(finish).toBeDefined());
    finish(heard);
    const after = await improved('fixme');
    expect(after.review).toEqual(before.review);
    expect(after).toMatchObject({ sessionId: before.sessionId, watchDurationMs: before.watchDurationMs, startedAt: before.startedAt, captionText: before.captionText });
  });

  it('holds image and sound for three views at most while the model is stuck', async () => {
    const finish = [];
    recognize.mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
    const names = ['m1', 'm2', 'm3', 'm4', 'm5'];
    for (const id of names) await log(id);
    await vi.waitFor(() => expect(finish).toHaveLength(1));
    recognize.mockResolvedValue(heard);
    finish[0](heard);
    for (const id of names) await improved(id);
    expect(await Promise.all(names.map(media))).toEqual(['sampled', 'sampled', 'sampled', 'queue-full', 'queue-full']);
    // All three places are free again.
    await view('m6');
    expect(await media('m6')).toBe('sampled');
  });

  it('does not write labels back into a view that was reduced to its label meanwhile', async () => {
    let finish;
    recognize.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await log('reduced');
    await vi.waitFor(() => expect(finish).toBeDefined());
    const { putReelEvents } = await import('../src/background/db.ts');
    const reduced = { ...(await stored('reduced')), minimized: true, captionText: null };
    await putReelEvents([reduced]);
    recognize.mockResolvedValue(heard);
    finish(heard);
    await view('next');
    expect(await stored('reduced')).toEqual(reduced);
  });

  it('analyses a view delivered twice only once', async () => {
    const twice = payload({ id: 'twice', captionText: 'okay so this one', hashtags: [], startedAt: Date.now() - 8000, endedAt: Date.now(), watchDurationMs: 6000 });
    const message = { type: 'REEL_VIEW_LOGGED', payload: twice, media: sound };
    await Promise.all([send(message, feedSender), send(message, feedSender)]);
    await improved('twice');
    await view('after');
    expect(recognize).toHaveBeenCalledTimes(2);
    expect(await getAllReelEvents()).toHaveLength(2);
  });

  it('leaves the first labels alone when minimal mode was chosen meanwhile', async () => {
    let finish;
    recognize.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await log('kept');
    await vi.waitFor(() => expect(finish).toBeDefined());
    await log('kept-2');
    await send({ type: 'UPDATE_SETTINGS', payload: { collectionMode: 'minimal' } });
    finish(heard);
    await send({ type: 'UPDATE_SETTINGS', payload: { classificationMode: 'local-rules' } });
    await send({ type: 'REEL_VIEW_LOGGED', payload: payload({ id: 'last' }) }, feedSender);
    expect(await media('kept-2')).toBe('pending');
    await send({ type: 'UPDATE_SETTINGS', payload: { collectionMode: 'standard' } });
  });

  it('stops running work when it is switched off or history is deleted', async () => {
    const cancel = vi.spyOn(model, 'cancelInference');
    await send({ type: 'UPDATE_SETTINGS', payload: { debugHud: true } });
    expect(cancel).not.toHaveBeenCalled();
    for (const off of [{ mediaAnalysis: false }, { mediaAnalysis: true, trackingEnabled: false }, { trackingEnabled: true, collectionMode: 'minimal' }])
      await send({ type: 'UPDATE_SETTINGS', payload: off });
    await send({ type: 'CLEAR_DATA', payload: {} });
    expect(cancel).toHaveBeenCalledTimes(4);
    cancel.mockRestore();
  });
});
