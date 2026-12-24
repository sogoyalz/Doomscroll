import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  closeDB,
  getDB,
  getRecentSessionEvents,
  getSessionStreak,
  recordReelView,
} from '../src/background/db.ts';

beforeEach(async () => {
  await closeDB();
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase('doomscroll');
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
  });
});

describe('schema 4 → 6 upgrade', () => {
  it('indexes existing events without losing history or mixing sessions', async () => {
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('doomscroll', 4);
      open.onupgradeneeded = () => {
        const db = open.result;
        const events = db.createObjectStore('reelEvents', { keyPath: 'id' });
        events.createIndex('by-startedAt', 'startedAt');
        events.createIndex('by-session', 'sessionId');
        for (let i = 0; i < 25; i++)
          events.put({
            id: `old-${i}`,
            sessionId: 'old-session',
            startedAt: 1000 + i * 10,
            category: 'sad',
          });
        events.put({
          id: 'other',
          sessionId: 'other-session',
          startedAt: 99999,
          category: 'comedy',
        });
      };
      open.onsuccess = () => {
        open.result.close();
        resolve();
      };
      open.onerror = () => reject(open.error);
    });
    const db = await getDB();
    expect(db.version).toBe(6);
    expect(await db.count('reelEvents')).toBe(26);
    expect((await getRecentSessionEvents('old-session', 15)).map((event) => event.id)).toEqual(
      Array.from({ length: 15 }, (_, i) => `old-${24 - i}`),
    );
    expect(await getSessionStreak('old-session', 'sad')).toBe(25);
  });
});

// The public 1.1.0 stores version 5. Older ones had fewer stores; each may be missing what came later.
const STORES = {
  1: ['reelEvents'],
  2: ['reelEvents', 'sessions'],
  3: ['reelEvents', 'sessions', 'dailyAggregates', 'detectionLog'],
  5: ['reelEvents', 'sessions', 'dailyAggregates', 'detectionLog', 'interventionLog'],
};
describe.each(Object.entries(STORES))('schema %s → 6 upgrade', (version, stores) => {
  it('keeps every row of every store and accepts new views', async () => {
    const row = (store) => ({ id: `${store}-1`, date: '2026-11-01', startedAt: 1000, at: 1000, sessionId: 's', kept: store });
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('doomscroll', Number(version));
      open.onupgradeneeded = () => {
        for (const name of stores) {
          const store = open.result.createObjectStore(name, { keyPath: name === 'dailyAggregates' ? 'date' : 'id' });
          if (name === 'reelEvents') {
            store.createIndex('by-startedAt', 'startedAt');
            store.createIndex('by-session', 'sessionId');
            if (version === '5') store.createIndex('by-session-time', ['sessionId', 'startedAt']);
          }
          if (name === 'sessions') store.createIndex('by-startedAt', 'startedAt');
          if (name.endsWith('Log')) store.createIndex('by-at', 'at');
          store.put(row(name));
        }
      };
      open.onsuccess = () => { open.result.close(); resolve(); };
      open.onerror = () => reject(open.error);
    });
    const db = await getDB();
    expect(db.version).toBe(6);
    expect([...db.objectStoreNames].sort()).toEqual([...STORES[5]].sort());
    for (const name of STORES[5]) expect(await db.getAll(name)).toEqual(stores.includes(name) ? [row(name)] : []);
    await recordReelView({
      id: 'new', reelShortcode: 'new', sessionId: 'new', startedAt: 5000, endedAt: 6000, watchDurationMs: 1000,
      captionText: null, hashtags: [], audioName: null, authorHandle: null,
    });
    expect((await db.getAllKeys('reelEvents')).sort()).toEqual(['new', 'reelEvents-1']);
  });
});
