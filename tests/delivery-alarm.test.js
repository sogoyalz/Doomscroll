// On-demand delivery alarm (DS-MV3-001): exists only while views are pending,
// and pending views are still recovered exactly once.
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';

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

describe('delivery alarm lifecycle', () => {
  it('starts with no delivery alarm when nothing is pending', async () => {
    await settle();
    expect(alarms.has(DELIVERY)).toBe(false);
    expect(alarms.has('doomscroll:prune')).toBe(true);
  });

  it('creates the alarm when a view is queued, delivers it once, then clears the alarm', async () => {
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

  it('minimal mode stores no caption, hashtags, audio, creator, subtags or raw shortcode', async () => {
    await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: true, collectionMode: 'minimal' } });
    const now = Date.now();
    await keepPendingView({
      id: 'pending-min', reelShortcode: 'MINIMALCODE', sessionId: 'doomscroll:unassigned',
      startedAt: now - 5000, endedAt: now - 1000, watchDurationMs: 4000,
      captionText: 'crying again tonight, so lonely', hashtags: ['sad'], audioName: 'Artist · Song', authorHandle: 'someone',
    });
    await settle();
    alarmListener({ name: DELIVERY });
    await settle();
    const stored = (await getAllReelEvents()).find((e) => e.id === 'pending-min');
    expect(stored).toBeTruthy();
    expect(stored.category).toBe('sad'); // classified before minimizing
    expect(stored).toMatchObject({ captionText: null, hashtags: [], audioName: null, authorHandle: null, subtags: [] });
    expect(stored.reelShortcode).toMatch(/^p:[A-Za-z0-9_-]{22}$/);
    expect(JSON.stringify(stored)).not.toMatch(/MINIMALCODE|lonely|someone|Artist/);
    const { pseudonymFor } = await import('../src/background/minimize.ts');
    expect(await pseudonymFor('MINIMALCODE')).toBe(stored.reelShortcode); // stable per install
    expect(await pseudonymFor('OTHERCODE00')).not.toBe(stored.reelShortcode);
  });
});
