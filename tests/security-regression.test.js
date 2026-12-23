import { BUILD } from '../src/shared/runtime.ts';
// Security regression suite (sprint 2): sender identity, malformed messages,
// privacy boundaries. Drives the real background router the way Chrome does.
//
// Threat model, so the cases below read correctly: Instagram's page cannot
// message the extension (no externally_connectable), but another extension
// can try, a content script runs inside a page we do not control, and bugs
// in our own pages can send anything. Every handler must therefore refuse
// senders it does not expect and inputs it cannot use, without side effects.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/background/detect.ts', () => ({
  runDetection: vi.fn(async () => ({
    detected: false, trigger: null, streak: 0, category: null, share: 0, baselineShare: 0,
    ratio: 0, windowSample: 0, chargedSample: 0, baselineSample: 0, reason: 'insufficient-history',
  })),
}));

let store = {};
let listener;
globalThis.chrome = {
  runtime: {
    id: 'test',
    onMessage: { addListener: (fn) => (listener = fn) },
    onInstalled: { addListener() {} },
    onStartup: { addListener() {} },
    getURL: (p) => `chrome-extension://test/${p}`,
  },
  alarms: {
    onAlarm: { addListener() {} },
    create() {},
    async get() {},
    async clear() {
      return true;
    },
  },
  storage: {
    local: {
      async get(key) {
        if (key == null) return { ...store };
        const keys = [key].flat();
        return Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, store[k]]));
      },
      async set(entries) {
        Object.assign(store, entries);
      },
      async remove(keys) {
        for (const k of [keys].flat()) delete store[k];
      },
    },
    onChanged: { addListener() {} },
  },
  notifications: { async getPermissionLevel() { return 'granted'; }, async create() {} },
  tabs: { async sendMessage() {} },
};

await import('../src/background/index.ts');
const { closeDB, getAllReelEvents, putInterventionLog, getInterventionById, recordReelView } =
  await import('../src/background/db.ts');

const NOW = Date.now();
const OPTIONS = { id: 'test', url: 'chrome-extension://test/src/options/index.html' };
const INSTAGRAM = {
  id: 'test',
  url: 'https://www.instagram.com/reels/abc/',
  tab: { id: 7, url: 'https://www.instagram.com/reels/abc/' },
  frameId: 0,
};

function send(message, sender) {
  return new Promise((resolve) => {
    if (listener(message, sender, resolve) !== true) resolve(undefined);
  });
}

const view = (over = {}) => ({
  contentBuild: BUILD,
  id: `v${Math.random()}`,
  reelShortcode: 'ABCDEFGHIJK',
  sessionId: 'doomscroll:unassigned',
  startedAt: NOW - 6000,
  endedAt: NOW - 1000,
  watchDurationMs: 5000,
  captionText: 'so lonely tonight',
  hashtags: ['sad'],
  audioName: 'Artist · Song',
  authorHandle: 'someone.private',
  ...over,
});

// Every message type and a well-formed payload for it.
const MESSAGES = {
  TIME_TICK: { start: NOW - 2000, end: NOW - 1000 },
  TIME_RESPONSE: { id: 'r1', action: 'snooze' },
  GET_SESSION_ID: { startedAt: NOW - 2000, endedAt: NOW - 1000 },
  REEL_VIEW_LOGGED: view(),
  EXTRACTION_OBSERVED: { hasAuthor: true, hasText: true, hasAudio: false, fromFiber: true, audioChannel: null, bridgeStatus: 'ok', now: NOW },
  GET_STATS: { range: 'today' },
  GET_SETTINGS: undefined,
  UPDATE_SETTINGS: { trackingEnabled: false },
  GET_DETECTION_LOG: { limit: 10 },
  GET_INTERVENTION_LOG: { limit: 10 },
  INTERVENTION_DISMISSED: { id: 'iv1', userAction: 'bypassed' },
  START_BREAK: { id: 'iv1' },
  END_BREAK: { early: true },
  GET_TUNING_REPORT: { limit: 10 },
  GET_AUTHOR_STATS: { limit: 10 },
  GET_SESSIONS: { limit: 10 },
  REVIEW_REEL: { id: 'x', correctCategory: 'sad' },
  GET_SESSION_REELS: { sessionId: 's1' },
  ANSWER_DATA_NOTICE: { choice: 'keep' },
  EXPORT_DATA: { which: 'reels' },
  CLEAR_DATA: undefined,
};
const CONTENT_ALLOWED = new Set([
  'GET_SETTINGS', 'GET_SESSION_ID', 'TIME_TICK', 'TIME_RESPONSE', 'REEL_VIEW_LOGGED',
  'EXTRACTION_OBSERVED', 'INTERVENTION_DISMISSED', 'START_BREAK', 'END_BREAK',
]);
const DENIED = { ok: false, error: 'Unauthorized message sender' };

async function seedHistory() {
  await recordReelView({ ...view({ id: 'seed', sessionId: 's1' }) }, { category: 'sad', confidence: 0.9, subtags: [] });
  store['doomscroll:settings'] = { trackingEnabled: true };
  store['doomscroll:break'] = { startedAt: NOW - 1000, endsAt: NOW + 60_000, interventionId: 'seeded' };
}

beforeEach(async () => {
  store = {};
  await closeDB();
  await new Promise((resolve) => {
    const r = indexedDB.deleteDatabase('doomscroll');
    r.onsuccess = r.onerror = r.onblocked = () => resolve();
  });
});

describe('sender identity', () => {
  const forged = {
    'another extension': { id: 'evil', url: 'chrome-extension://evil/page.html' },
    'another extension claiming our page URL': { id: 'evil', url: 'chrome-extension://test/src/options/index.html' },
    'no extension id': { url: 'chrome-extension://test/src/options/index.html' },
    'our id from a non-Instagram site': { id: 'test', url: 'https://evil.example/', tab: { id: 1, url: 'https://evil.example/' }, frameId: 0 },
    'Instagram lookalike host': { id: 'test', url: 'https://www.instagram.com.evil.example/reels/', tab: { id: 1, url: 'https://www.instagram.com.evil.example/reels/' }, frameId: 0 },
    'Instagram over http': { id: 'test', url: 'http://www.instagram.com/reels/', tab: { id: 1, url: 'http://www.instagram.com/reels/' }, frameId: 0 },
    'Instagram without www': { id: 'test', url: 'https://instagram.com/reels/', tab: { id: 1, url: 'https://instagram.com/reels/' }, frameId: 0 },
    'Instagram Direct': { id: 'test', url: 'https://www.instagram.com/direct/inbox/', tab: { id: 1, url: 'https://www.instagram.com/direct/inbox/' }, frameId: 0 },
    'Instagram account settings': { id: 'test', url: 'https://www.instagram.com/accounts/edit/', tab: { id: 1, url: 'https://www.instagram.com/accounts/edit/' }, frameId: 0 },
    'top frame whose tab has since moved to Direct': { id: 'test', url: 'https://www.instagram.com/reels/', tab: { id: 1, url: 'https://www.instagram.com/direct/t/1/' }, frameId: 0 },
    'Instagram frame without a tab': { id: 'test', url: 'https://www.instagram.com/reels/' },
    'malformed URL': { id: 'test', url: 'not a url', tab: { id: 1 }, frameId: 0 },
    'missing URL': { id: 'test', tab: { id: 1 }, frameId: 0 },
  };

  for (const [name, sender] of Object.entries(forged)) {
    it(`refuses every message from ${name}`, async () => {
      for (const [type, payload] of Object.entries(MESSAGES)) {
        expect(await send({ type, payload }, sender), type).toEqual(DENIED);
      }
    });
  }

  it('refuses dashboard-only commands from the Instagram content script', async () => {
    for (const [type, payload] of Object.entries(MESSAGES)) {
      if (CONTENT_ALLOWED.has(type)) continue;
      expect(await send({ type, payload }, INSTAGRAM), type).toEqual(DENIED);
    }
  });

  it('leaves history, settings and breaks untouched after every refused message', async () => {
    await seedHistory();
    const before = JSON.stringify(store);
    for (const sender of [...Object.values(forged), INSTAGRAM]) {
      await send({ type: 'CLEAR_DATA' }, sender);
      await send({ type: 'UPDATE_SETTINGS', payload: { trackingEnabled: false, collectionMode: 'minimal' } }, sender);
      await send({ type: 'EXPORT_DATA', payload: { which: 'reels' } }, sender);
    }
    expect(JSON.stringify(store)).toBe(before);
    expect((await getAllReelEvents()).map((e) => e.id)).toEqual(['seed']);
  });

  it('accepts the same commands from this extension’s own pages', async () => {
    await seedHistory();
    const exported = await send({ type: 'EXPORT_DATA', payload: { which: 'reels' } }, OPTIONS);
    expect(exported.ok).toBe(true);
    expect((await send({ type: 'CLEAR_DATA' }, OPTIONS)).ok).toBe(true);
    expect(await getAllReelEvents()).toEqual([]);
  });
});

describe('malformed messages', () => {
  it('releases the channel for non-messages and inherited property names', async () => {
    const odd = [null, undefined, 'CLEAR_DATA', 42, [], {}, { type: null }, { type: 'UNKNOWN' },
      { type: '__proto__' }, { type: 'constructor' }, { type: 'hasOwnProperty' }, { type: 'toString' },
      { type: 'valueOf' }];
    for (const message of odd) {
      let replied = false;
      const held = listener(message, OPTIONS, () => (replied = true));
      expect(held, JSON.stringify(message)).toBe(false);
      expect(replied).toBe(false);
    }
  });

  it('answers a missing payload with an error, not a crash', async () => {
    for (const type of Object.keys(MESSAGES)) {
      if (MESSAGES[type] === undefined) continue;
      const sender = CONTENT_ALLOWED.has(type) ? INSTAGRAM : OPTIONS;
      const reply = await send({ type }, sender);
      expect(reply?.ok, type).toBe(false);
    }
  });

  it('stores nothing for malformed reel views', async () => {
    const bad = [
      view({ startedAt: -1 }),
      view({ endedAt: NOW - 7000 }), // ends before it starts
      view({ watchDurationMs: 60_000 }), // longer than the span
      view({ watchDurationMs: NaN }),
      view({ id: '' }),
      view({ id: 'x'.repeat(257) }),
      view({ reelShortcode: '' }),
      view({ captionText: 'x'.repeat(30_001) }),
      view({ hashtags: Array.from({ length: 201 }, (_, i) => `t${i}`) }),
      view({ hashtags: [''] }),
      view({ hashtags: 'sad' }),
      view({ captionCompleteness: 'partial' }),
      view({ minimized: true }), // claims minimized, still has text
      view({ minimized: false }),
      { ...view(), calendar: { startDay: 'today', zone: 'UTC', watchMsByDay: {} } },
    ];
    for (const payload of bad) {
      const reply = await send({ type: 'REEL_VIEW_LOGGED', payload }, INSTAGRAM);
      expect(reply.ok).toBe(false);
    }
    expect(await getAllReelEvents()).toEqual([]);
  });

  it('rejects bad command inputs without side effects', async () => {
    await seedHistory();
    await putInterventionLog({ id: 'iv1', at: NOW, level: 'overlay', category: 'sad', streak: 6, outcome: 'pending', sessionId: 's1' });
    const before = JSON.stringify(store);
    const cases = [
      ['GET_STATS', { range: '__proto__' }, OPTIONS],
      ['GET_STATS', { range: 'forever' }, OPTIONS],
      ['GET_DETECTION_LOG', { limit: -1 }, OPTIONS],
      ['GET_DETECTION_LOG', { limit: 'all' }, OPTIONS],
      ['GET_INTERVENTION_LOG', { limit: 1.5 }, OPTIONS],
      ['GET_SESSIONS', { limit: 0 }, OPTIONS],
      ['GET_SESSION_REELS', { sessionId: { $gt: '' } }, OPTIONS],
      ['GET_SESSION_REELS', { sessionId: 'x'.repeat(257) }, OPTIONS],
      ['INTERVENTION_DISMISSED', { id: 'iv1', userAction: 'deleted' }, INSTAGRAM],
      ['INTERVENTION_DISMISSED', { id: 42, userAction: 'accepted' }, INSTAGRAM],
      ['START_BREAK', { id: '' }, INSTAGRAM],
      ['START_BREAK', { id: { toString: () => 'iv1' } }, INSTAGRAM],
      ['END_BREAK', { early: 'yes' }, INSTAGRAM],
      ['GET_SESSION_ID', { startedAt: 10, endedAt: 5 }, INSTAGRAM],
      ['EXTRACTION_OBSERVED', { ...MESSAGES.EXTRACTION_OBSERVED, audioChannel: 'so lonely tonight' }, INSTAGRAM],
      ['EXTRACTION_OBSERVED', { ...MESSAGES.EXTRACTION_OBSERVED, audioChannel: '__proto__' }, INSTAGRAM],
      ['EXTRACTION_OBSERVED', { ...MESSAGES.EXTRACTION_OBSERVED, bridgeStatus: 'pwned' }, INSTAGRAM],
    ];
    for (const [type, payload, sender] of cases) {
      const reply = await send({ type, payload }, sender);
      expect(reply.ok, `${type} ${JSON.stringify(payload)}`).toBe(false);
    }
    expect(JSON.stringify(store)).toBe(before);
    expect((await getInterventionById('iv1')).outcome).toBe('pending');
  });

  it('treats an omitted list limit as the default, as before', async () => {
    for (const type of ['GET_DETECTION_LOG', 'GET_INTERVENTION_LOG', 'GET_SESSIONS']) {
      expect((await send({ type, payload: {} }, OPTIONS)).ok, type).toBe(true);
    }
  });

  it('caps large list requests instead of reading everything', async () => {
    const reply = await send({ type: 'GET_SESSIONS', payload: { limit: 1e9 } }, OPTIONS);
    expect(reply.ok).toBe(true);
  });

  it('ignores time samples that are inverted, oversized, in the future or stale', async () => {
    store['doomscroll:settings'] = { trackingEnabled: true, timeReminderMinutes: 30 };
    for (const payload of [
      { start: NOW - 1000, end: NOW - 2000 },
      { start: NOW - 60_000, end: NOW - 1000 },
      { start: NOW + 1000, end: NOW + 2000 },
      { start: NOW - 120_000, end: NOW - 119_000 },
      { start: NaN, end: NOW },
    ]) {
      await send({ type: 'TIME_TICK', payload }, INSTAGRAM);
    }
    expect(store['doomscroll:timeReminder']).toBeUndefined();
  });

  it('cannot pollute prototypes or store unknown keys through settings', async () => {
    const payload = JSON.parse('{"__proto__": {"polluted": true}, "constructor": {"prototype": {"polluted": true}}, "isAdmin": true, "trackingEnabled": true}');
    const reply = await send({ type: 'UPDATE_SETTINGS', payload }, OPTIONS);
    expect(reply.ok).toBe(true);
    expect({}.polluted).toBeUndefined();
    expect(Object.prototype.polluted).toBeUndefined();
    const stored = store['doomscroll:settings'];
    expect(Object.hasOwn(stored, '__proto__')).toBe(false);
    expect(Object.hasOwn(stored, 'isAdmin')).toBe(false);
    expect(Object.hasOwn(stored, 'constructor')).toBe(false);
  });

  it('coerces wrongly typed settings to safe values', async () => {
    const reply = await send({
      type: 'UPDATE_SETTINGS',
      payload: { collectionMode: 'everything', retentionDays: 99_999, watchedCategories: '<script>', classificationMode: 'cloud-service' },
    }, OPTIONS);
    expect(reply.ok).toBe(true);
    expect(reply.data.collectionMode).toBe('standard');
    expect([7, 30, 90]).toContain(reply.data.retentionDays);
    expect(Array.isArray(reply.data.watchedCategories)).toBe(true);
    expect(reply.data.classificationMode).not.toBe('cloud-service');
  });
});

describe('privacy boundaries', () => {
  it('never writes reel text to the console when saving fails', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = await import('../src/background/db.ts');
    const spy = vi.spyOn(db, 'recordReelViewOnce').mockRejectedValue(new Error('disk full'));
    await send({ type: 'REEL_VIEW_LOGGED', payload: view() }, INSTAGRAM);
    spy.mockRestore();
    const logged = JSON.stringify(errors.mock.calls.map((args) => args.map(String)));
    errors.mockRestore();
    expect(logged).not.toMatch(/lonely|someone\.private|Artist|ABCDEFGHIJK/);
  });

  it('minimal mode: nothing typed on the page reaches IndexedDB or an export', async () => {
    store['doomscroll:settings'] = { trackingEnabled: true, collectionMode: 'minimal' };
    const reply = await send({ type: 'REEL_VIEW_LOGGED', payload: view({ id: 'm1' }) }, INSTAGRAM);
    expect(reply.ok).toBe(true);
    const [stored] = await getAllReelEvents();
    expect(stored.category).toBe('sad');
    expect(stored).toMatchObject({ captionText: null, hashtags: [], audioName: null, authorHandle: null, subtags: [] });
    // A real reel identity becomes a keyed pseudonym, so repeats still count.
    expect(stored.reelShortcode).toMatch(/^p:[A-Za-z0-9_-]{22}$/);
    const { pseudonymFor } = await import('../src/background/minimize.ts');
    expect(await pseudonymFor('ABCDEFGHIJK')).toBe(stored.reelShortcode);
    const csv = (await send({ type: 'EXPORT_DATA', payload: { which: 'reels' } }, OPTIONS)).data.csv;
    for (const secret of ['lonely', 'someone.private', 'Artist', 'ABCDEFGHIJK']) {
      expect(JSON.stringify(stored)).not.toContain(secret);
      expect(csv).not.toContain(secret);
    }
  });

  it('health samples hold counts and known channel names only', async () => {
    store['doomscroll:settings'] = { trackingEnabled: true };
    const reply = await send({
      type: 'EXTRACTION_OBSERVED',
      payload: { ...MESSAGES.EXTRACTION_OBSERVED, audioChannel: 'href-audio' },
    }, INSTAGRAM);
    expect(reply.ok).toBe(true);
    const health = JSON.stringify(store['doomscroll:extractionHealth']);
    expect(health).toContain('href-audio');
    expect(health).not.toMatch(/lonely|someone|caption/i);
  });

  it('pausing tracking drops queued copies and refuses views from before the pause', async () => {
    store['doomscroll:settings'] = { trackingEnabled: true };
    store['doomscroll:pendingView:q1'] = { event: view({ id: 'q1' }), queuedAt: NOW - 1000 };
    await send({ type: 'UPDATE_SETTINGS', payload: { trackingEnabled: false } }, OPTIONS);
    expect(store['doomscroll:pendingView:q1']).toBeUndefined();

    await send({ type: 'UPDATE_SETTINGS', payload: { trackingEnabled: true } }, OPTIONS);
    const late = await send({ type: 'REEL_VIEW_LOGGED', payload: view({ id: 'late' }) }, INSTAGRAM);
    expect(late.data).toEqual({ queued: false }); // watched before the pause
    expect(await getAllReelEvents()).toEqual([]);
  });

  it('deleting history removes queued copies, health, the pseudonym secret and every stored view', async () => {
    await seedHistory();
    store['doomscroll:pendingView:q1'] = { event: view({ id: 'q1' }), queuedAt: NOW - 1000 };
    store['doomscroll:extractionHealth'] = { samples: 3 };
    store['doomscroll:pseudonymSecret'] = 'a'.repeat(64);
    await send({ type: 'CLEAR_DATA' }, OPTIONS);
    const left = Object.keys(store).filter((k) =>
      /pendingView|extractionHealth|pseudonymSecret|doomscroll:break/.test(k));
    expect(left).toEqual([]);
    expect(await getAllReelEvents()).toEqual([]);
  });
});
