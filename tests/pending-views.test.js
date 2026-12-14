import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clampNewReelEvent,
  keepPendingView,
  readPendingViews,
  clearPendingViews,
  isNewReelEvent,
  PENDING_VIEW_PREFIX,
  PENDING_VIEW_MAX_AGE_MS,
  textlessCopy,
  scrubPendingViews,
  readPendingRecords,
} from '../src/shared/pending-views.ts';

let store;
globalThis.chrome = {
  storage: {
    local: {
      async get(key) {
        return key === null ? { ...store } : { [key]: store[key] };
      },
      async set(values) {
        Object.assign(store, values);
      },
      async remove(keys) {
        for (const key of Array.isArray(keys) ? keys : [keys]) delete store[key];
      },
    },
  },
};
const view = (id = 'example') => ({
  id,
  reelShortcode: 'synthetic',
  sessionId: 'session',
  startedAt: 1000,
  endedAt: 6000,
  watchDurationMs: 5000,
  captionText: null,
  hashtags: [],
  audioName: null,
  authorHandle: null,
});
beforeEach(() => {
  store = {};
});

describe('durable pending views', () => {
  it('recovers a valid view queued during the asynchronous storage scan', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(3000);
    const event = view();
    const key = PENDING_VIEW_PREFIX + event.id;
    const scan = vi.spyOn(chrome.storage.local, 'get').mockImplementationOnce(async () => {
      await Promise.resolve();
      clock.mockReturnValue(3001);
      store[key] = { event, queuedAt: 3001 };
      return { ...store };
    });
    try {
      expect(await readPendingRecords()).toEqual([{ event, queuedAt: 3001 }]);
      expect(store[key]).toBeDefined();
    } finally {
      scan.mockRestore();
      clock.mockRestore();
    }
  });

  it('keeps separate views without overwriting another tab’s pending copy', async () => {
    await Promise.all([keepPendingView(view('a')), keepPendingView(view('b'))]);
    expect(await readPendingViews()).toHaveLength(2);
  });
  it('expires stale, corrupt, and mismatched records without exposing their contents', async () => {
    const now = Date.now();
    store[PENDING_VIEW_PREFIX + 'stale'] = {
      event: view('stale'),
      queuedAt: now - PENDING_VIEW_MAX_AGE_MS - 1,
    };
    store[PENDING_VIEW_PREFIX + 'corrupt'] = { event: {}, queuedAt: now };
    store[PENDING_VIEW_PREFIX + 'mismatch'] = { event: view('other'), queuedAt: now };
    expect(await readPendingViews(now)).toEqual([]);
    expect(store).toEqual({});
  });
  it('clears only pending copies, preserving settings', async () => {
    store['doomscroll:settings'] = { trackingEnabled: true };
    await keepPendingView(view());
    await clearPendingViews();
    expect(store).toEqual({ 'doomscroll:settings': { trackingEnabled: true } });
  });
  it('keeps an oversized page-controlled field by truncating it', () => {
    const stored = clampNewReelEvent({
      ...view(),
      reelShortcode: 'x'.repeat(3000),
      captionText: 'c'.repeat(40_000),
      audioName: 'a'.repeat(5000),
      authorHandle: 'h'.repeat(400),
      hashtags: ['#'.repeat(600), 'ok'],
    });
    expect(isNewReelEvent(stored)).toBe(true);
    expect(stored.reelShortcode).toHaveLength(2048);
    expect(stored.captionText).toHaveLength(30_000);
    expect(stored.authorHandle).toHaveLength(256);
    expect(stored.hashtags[0]).toHaveLength(512);
  });

  it.each([
    { watchDurationMs: NaN },
    { watchDurationMs: -1 },
    { watchDurationMs: 6001 },
    { endedAt: Infinity },
    { id: '' },
    { hashtags: [null] },
    { captionText: 'x'.repeat(30_001) },
  ])('rejects malformed or oversized event fields: %j', (overrides) => {
    expect(isNewReelEvent({ ...view(), ...overrides })).toBe(false);
  });
});

describe('text-free copies for minimal collection', () => {
  const full = () => ({
    ...view('min'),
    captionText: 'private caption',
    hashtags: ['sad'],
    audioName: 'Song',
    authorHandle: 'creator',
    captionCompleteness: 'complete',
  });

  it('keeps timing and identity of the view, nothing typed on the page', () => {
    const copy = textlessCopy(full());
    expect(copy).toMatchObject({
      id: 'min',
      startedAt: full().startedAt,
      endedAt: full().endedAt,
      watchDurationMs: full().watchDurationMs,
      reelShortcode: 'unknown|',
      captionText: null,
      hashtags: [],
      audioName: null,
      authorHandle: null,
      captionCompleteness: 'missing',
      minimized: true,
    });
    expect(isNewReelEvent(copy)).toBe(true);
  });

  it('rejects a record that claims to be minimized but still carries text', () => {
    const base = textlessCopy(full());
    expect(isNewReelEvent({ ...base, captionText: 'x' })).toBe(false);
    expect(isNewReelEvent({ ...base, hashtags: ['x'] })).toBe(false);
    expect(isNewReelEvent({ ...base, audioName: 'x' })).toBe(false);
    expect(isNewReelEvent({ ...base, authorHandle: 'x' })).toBe(false);
    expect(isNewReelEvent({ ...base, minimized: false })).toBe(false);
  });

  it('scrubs queued full copies in place, once, keeping their queue time', async () => {
    store = {};
    await keepPendingView(full());
    await keepPendingView(textlessCopy({ ...full(), id: 'already' }));
    const [before] = (await readPendingRecords()).filter((r) => r.event.id === 'min');

    expect(await scrubPendingViews()).toBe(1);
    expect(await scrubPendingViews()).toBe(0);

    const records = await readPendingRecords();
    expect(records).toHaveLength(2);
    const scrubbed = records.find((r) => r.event.id === 'min');
    expect(scrubbed.queuedAt).toBe(before.queuedAt);
    expect(JSON.stringify(scrubbed)).not.toMatch(/private caption|creator|Song|"sad"/);
  });
});
