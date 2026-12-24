// On-demand delivery alarm (DS-MV3-001): exists only while views are pending,
// and pending views are still recovered exactly once.
import 'fake-indexeddb/auto';
import { beforeEach, describe, it, expect, vi } from 'vitest';

vi.mock('../src/background/detect.ts', () => ({
  runDetection: vi.fn(async () => ({ detected: false, streak: 0, category: null })),
}));

const store = {};
const alarms = new Map();
const changeListeners = [];
let alarmListener;

globalThis.chrome = {
  runtime: {
    id: 'test',
    onMessage: { addListener() {} },
    onInstalled: { addListener() {} },
    onStartup: { addListener() {} },
    getURL: (p) => `chrome-extension://test/${p}`,
  },
  alarms: {
    onAlarm: { addListener: (fn) => (alarmListener = fn) },
    async create(name, info) {
      alarms.set(name, info);
    },
    async get(name) {
      return alarms.has(name) ? { name, ...alarms.get(name) } : undefined;
    },
    async clear(name) {
      return alarms.delete(name);
    },
  },
  storage: {
    onChanged: { addListener: (fn) => changeListeners.push(fn) },
    local: {
      async get(key) {
        if (key == null) return { ...store };
        return key in store ? { [key]: store[key] } : {};
      },
      async set(entries) {
        Object.assign(store, entries);
        const changes = Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, { newValue: v }]));
        for (const fn of changeListeners) fn(changes, 'local');
      },
      async remove(keys) {
        const removed = {};
        for (const k of [keys].flat()) {
          removed[k] = { oldValue: store[k] };
          delete store[k];
        }
        for (const fn of changeListeners) fn(removed, 'local');
      },
    },
  },
  notifications: { async getPermissionLevel() { return 'granted'; }, async create() {} },
  tabs: { async sendMessage() {} },
};

await import('../src/background/index.ts');
const { keepPendingView } = await import('../src/shared/pending-views.ts');
const { getAllReelEvents } = await import('../src/background/db.ts');

const settle = () => new Promise((r) => setTimeout(r, 50));
const DELIVERY = 'doomscroll:delivery';

beforeEach(async () => {
  // The queue, the mode and the alarm outlive a test; empty them the way the worker does.
  await settle();
  await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: true } });
  await chrome.storage.local.remove(Object.keys(store).filter((key) => key.startsWith('doomscroll:pendingView:')));
  await settle();
});

describe('delivery alarm lifecycle', () => {
  it('starts with no delivery alarm when nothing is pending', async () => {
    await settle();
    expect(alarms.has(DELIVERY)).toBe(false);
    expect(alarms.has('doomscroll:prune')).toBe(true);
  });

  it('creates the alarm when a view is queued, delivers it once, then clears the alarm', async () => {
    await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: true } });
    const now = Date.now();
    await keepPendingView({
      id: 'pending-1', reelShortcode: 'ABCDEFGHIJK', sessionId: 'doomscroll:unassigned',
      startedAt: now - 5000, endedAt: now - 1000, watchDurationMs: 4000,
      captionText: 'crying again tonight', hashtags: [], audioName: null, authorHandle: null,
    });
    await settle();
    expect(alarms.has(DELIVERY)).toBe(true);

    alarmListener({ name: DELIVERY });
    await settle();
    alarmListener({ name: DELIVERY }); // a second firing must not duplicate the view
    await settle();

    const events = await getAllReelEvents();
    expect(events.filter((e) => e.id === 'pending-1')).toHaveLength(1);
    expect(Object.keys(store).some((k) => k.includes('pendingView'))).toBe(false);
    expect(alarms.has(DELIVERY)).toBe(false);
  });

  it('minimal mode: a full copy that lands late is scrubbed on arrival and stored with no text', async () => {
    await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: true, collectionMode: 'minimal' } });
    const now = Date.now();
    // A page that had not yet seen the switch writes a full copy.
    await keepPendingView({
      id: 'pending-min', reelShortcode: 'MINIMALCODE', sessionId: 'doomscroll:unassigned',
      startedAt: now - 5000, endedAt: now - 1000, watchDurationMs: 4000,
      captionText: 'crying again tonight, so lonely', hashtags: ['sad'], audioName: 'Artist · Song', authorHandle: 'someone',
    });
    await settle();
    const queued = store['doomscroll:pendingView:pending-min'];
    expect(queued.event.minimized).toBe(true);
    expect(JSON.stringify(queued)).not.toMatch(/MINIMALCODE|lonely|someone|Artist/);

    // Recovered after the grace period: watch time kept, nothing typed.
    store['doomscroll:pendingView:pending-min'] = { ...queued, queuedAt: now - 120_000 };
    alarmListener({ name: DELIVERY });
    await settle();
    const stored = (await getAllReelEvents()).find((e) => e.id === 'pending-min');
    expect(stored).toMatchObject({ watchDurationMs: 4000, captionText: null, hashtags: [], audioName: null, authorHandle: null });
    expect(JSON.stringify(stored)).not.toMatch(/MINIMALCODE|lonely|someone|Artist/);
  });

  it('re-arms recovery when a queue write overlaps clearing the old alarm', async () => {
    await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: true, collectionMode: 'standard' } });
    await settle();
    expect(alarms.has(DELIVERY)).toBe(false);
    const timestamp = Date.now();
    const event = {
      id: 'alarm-race', reelShortcode: 'RACECODE123', sessionId: 'doomscroll:unassigned',
      startedAt: timestamp - 1000, endedAt: timestamp, watchDurationMs: 1000,
      captionText: null, hashtags: [], audioName: null, authorHandle: null,
    };
    alarms.set(DELIVERY, { periodInMinutes: 1 });
    let release;
    let entered;
    const blocked = new Promise((resolve) => { entered = resolve; });
    const get = vi.spyOn(chrome.alarms, 'get').mockImplementationOnce(async () => {
      entered();
      await new Promise((resolve) => { release = resolve; });
      return { name: DELIVERY };
    });
    try {
      await chrome.storage.local.remove('doomscroll:pendingView:empty');
      await blocked;
      await keepPendingView(event);
      await settle();
      release();
      await settle();
      expect(alarms.has(DELIVERY)).toBe(true);
      alarmListener({ name: DELIVERY });
      await vi.waitFor(async () => {
        expect((await getAllReelEvents()).filter((stored) => stored.id === event.id)).toHaveLength(1);
      });
    } finally {
      get.mockRestore();
      await chrome.storage.local.remove('doomscroll:pendingView:' + event.id);
    }
  });

  it('minimal mode: the pseudonym is stable per install and differs per reel', async () => {
    const { pseudonymFor } = await import('../src/background/minimize.ts');
    const a = await pseudonymFor('MINIMALCODE');
    expect(a).toMatch(/^p:[A-Za-z0-9_-]{22}$/);
    expect(await pseudonymFor('MINIMALCODE')).toBe(a);
    expect(await pseudonymFor('OTHERCODE00')).not.toBe(a);
  });
});

describe('minimal mode: pending copies on disk', () => {
  const queued = (id) => store[`doomscroll:pendingView:${id}`];
  const fullView = (id, now) => ({
    id, reelShortcode: 'SCRUBCODE01', sessionId: 'doomscroll:unassigned',
    startedAt: now - 5000, endedAt: now - 1000, watchDurationMs: 4000,
    captionText: 'so lonely tonight', hashtags: ['sad'], audioName: 'Artist · Song', authorHandle: 'someone',
  });

  it('scrubs text from copies already queued when minimal mode is switched on', async () => {
    await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: true } });
    const now = Date.now();
    // Queued as standard; delivery alarm not fired yet.
    store['doomscroll:pendingView:scrub-1'] = { event: fullView('scrub-1', now), queuedAt: now - 1000 };

    await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: true, collectionMode: 'minimal' } });
    await settle();

    const copy = queued('scrub-1');
    expect(copy.queuedAt).toBe(now - 1000); // expiry unchanged
    expect(copy.event).toMatchObject({
      id: 'scrub-1', watchDurationMs: 4000, reelShortcode: 'unknown|',
      captionText: null, hashtags: [], audioName: null, authorHandle: null, minimized: true,
    });
    expect(JSON.stringify(copy)).not.toMatch(/lonely|SCRUBCODE|someone|Artist|"sad"/);
  });

  it('leaves a fresh text-free copy for the live message, then recovers it after the grace period', async () => {
    const { textlessCopy } = await import('../src/shared/pending-views.ts');
    const now = Date.now();
    store['doomscroll:pendingView:young'] = { event: textlessCopy(fullView('young', now)), queuedAt: now - 5_000 };
    store['doomscroll:pendingView:old'] = { event: textlessCopy(fullView('old', now)), queuedAt: now - 120_000 };

    alarmListener({ name: DELIVERY });
    await settle();

    const events = await getAllReelEvents();
    expect(events.find((e) => e.id === 'young')).toBeUndefined();
    expect(queued('young')).toBeTruthy();

    const recovered = events.find((e) => e.id === 'old');
    expect(recovered).toMatchObject({ watchDurationMs: 4000, category: null, captionText: null, reelShortcode: 'unknown|' });
    expect(queued('old')).toBeUndefined();
  });

  it('does not count recovered placeholders as one shared "unique" reel', async () => {
    const { minimizeEvent } = await import('../src/background/minimize.ts');
    const now = Date.now();
    const a = await minimizeEvent({ ...fullView('u1', now), reelShortcode: 'unknown|clip-a.mp4' });
    const b = await minimizeEvent({ ...fullView('u2', now), reelShortcode: 'unknown|' });
    expect(a.reelShortcode).toBe('unknown|');
    expect(b.reelShortcode).toBe('unknown|');
    const { uniqueIdentity } = await import('../src/shared/measurement.ts');
    expect(uniqueIdentity(a.reelShortcode)).toBeNull();
  });
});
