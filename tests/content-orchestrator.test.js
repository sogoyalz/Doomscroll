// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www.instagram.com/reels/start/"}
//
// Timeline harness for the content-script orchestrator (src/content/index.ts,
// audit DS-TRK-002). Drives the real module with fake timers, synthetic reel
// geometry and a recorded chrome.* surface, then asserts the exact sequence of
// REEL_VIEW_LOGGED events the worker would persist. No Instagram, no network.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const H = innerHeight || 800;
const sent = [];
const storage = {};
const changeListeners = [];
let focused = true;
let activeIndex = 0;
let failSettingsReads = 0;

function reel(i, { code, caption, author = 'creator_one' }) {
  const section = document.createElement('section');
  section.innerHTML = `
    <div aria-label="Video player"><video src="https://cdn.example.invalid/v${i}.mp4"></video></div>
    <a aria-label="${author} reels" href="/${author}/reels/">${author}</a>
    <div dir="auto"></div>`;
  section.querySelector('div[dir="auto"]').textContent = caption;
  section.setAttribute('data-reel-code', code);
  section.setAttribute('data-reel-code-src', 'fiber');
  section.dataset.index = String(i);
  Object.defineProperty(section, 'clientHeight', { configurable: true, get: () => H });
  section.getBoundingClientRect = () => {
    const top = (Number(section.dataset.index) - activeIndex) * H;
    return { top, bottom: top + H, height: H, width: 400, left: 0, right: 400, x: 0, y: top, toJSON() {} };
  };
  return section;
}

function buildFeed() {
  const feed = document.createElement('div');
  feed.id = 'feed';
  Object.defineProperty(feed, 'clientHeight', { configurable: true, get: () => H });
  Object.defineProperty(feed, 'scrollHeight', { configurable: true, get: () => H * 10 });
  document.body.append(feed);
  return feed;
}
function fillFeed(feed) {
  feed.replaceChildren(
    reel(0, { code: 'AAAAAAAAAAA', caption: 'crying again tonight, so lonely #sad' }),
    reel(1, { code: 'BBBBBBBBBBB', caption: 'easy recipe: dal in ten minutes #food' }),
    reel(2, { code: 'CCCCCCCCCCC', caption: 'gym day, leg press pr #fitness' }),
  );
}

const logged = () => sent.filter((m) => m.type === 'REEL_VIEW_LOGGED').map((m) => m.payload);
async function tick(ms) {
  await vi.advanceTimersByTimeAsync(ms);
}
async function scrollTo(feed, index) {
  activeIndex = index;
  feed.dispatchEvent(new Event('scroll'));
  await tick(20);
}

let feed;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date', 'requestAnimationFrame'], now: Date.UTC(2026, 11, 13, 15) });
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  document.hasFocus = () => focused;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  globalThis.chrome = {
    runtime: {
      id: 'ext',
      async sendMessage(message) {
        if (message.type === 'CHECK_BUILD') return { ok: true, data: { compatible: true, build: message.payload.build } };
        sent.push(message);
        return { ok: true, data: message.type === 'REEL_VIEW_LOGGED' ? { queued: true } : { ok: true } };
      },
      onMessage: { addListener() {} },
    },
    storage: {
      local: {
        async get(key) {
          if (key === 'doomscroll:settings' && failSettingsReads > 0) {
            failSettingsReads--;
            throw new Error('storage unavailable');
          }
          if (key == null) return { ...storage };
          return key in storage ? { [key]: storage[key] } : {};
        },
        async set(values) {
          Object.assign(storage, values);
          const changes = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { newValue: v }]));
          for (const fn of changeListeners) fn(changes, 'local');
        },
        async remove(keys) {
          for (const k of [keys].flat()) delete storage[k];
        },
      },
      onChanged: { addListener: (fn) => changeListeners.push(fn) },
    },
  };
  storage['doomscroll:settings'] = { trackingEnabled: true };
  feed = buildFeed();
  await import('../src/content/index.ts');
  await tick(1100); // settings read + first heartbeat binds the scroll container
});
afterAll(() => {
  // Stop the tracker's observers before the environment is torn down, or a
  // queued mutation callback runs against a missing document.
  window.dispatchEvent(new Event('pagehide'));
  vi.useRealTimers();
});

beforeEach(async () => {
  // Every test starts on a fresh page. Leaving and restoring it is the script's
  // own way to drop its state: the open view, prompts, timers and break.
  window.dispatchEvent(new Event('pagehide'));
  history.replaceState({}, '', '/reels/start/');
  for (const key of Object.keys(storage)) delete storage[key];
  storage['doomscroll:settings'] = { trackingEnabled: true };
  focused = true;
  failSettingsReads = 0;
  activeIndex = 0;
  fillFeed(feed);
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  window.dispatchEvent(new Event('wheel'));
  await tick(1100);
  sent.length = 0;
});
afterEach(() => {
  // Whatever a test did, no view it sent may be impossible.
  for (const e of logged()) {
    expect(e.watchDurationMs).toBeGreaterThanOrEqual(250);
    expect(e.endedAt).toBeGreaterThanOrEqual(e.startedAt);
    expect(e.watchDurationMs).toBeLessThanOrEqual(10 * 60_000);
  }
});

describe('content orchestrator timeline', () => {
  it('records the reel at the midpoint with its own caption when it is left', async () => {
    await tick(4000);
    await scrollTo(feed, 1);
    await tick(50);
    const [first] = logged();
    expect(first.reelShortcode).toBe('AAAAAAAAAAA');
    expect(first.captionText).toContain('crying again tonight');
    expect(first.watchDurationMs).toBeGreaterThanOrEqual(4000);
    expect(first.watchDurationMs).toBeLessThanOrEqual(first.endedAt - first.startedAt);
  });

  it('drops a flick shorter than 250 ms and records the next reel', async () => {
    await scrollTo(feed, 1);
    await tick(2000);
    await scrollTo(feed, 2);
    await tick(100); // reel C visible for ~100 ms
    await scrollTo(feed, 1);
    await tick(1500);
    await scrollTo(feed, 0);
    await tick(50);
    const codes = logged().map((e) => e.reelShortcode);
    expect(codes).not.toContain('CCCCCCCCCCC');
    expect(codes.filter((c) => c === 'BBBBBBBBBBB')).toHaveLength(2); // seen, left, seen again
  });

  it('closes a view when its container is recycled for a different reel, keeping each caption', async () => {
    const before = logged().length;
    await tick(2000); // on reel A (index 0)
    const container = feed.children[0];
    container.setAttribute('data-reel-code', 'DDDDDDDDDDD');
    container.querySelector('div[dir="auto"]').textContent = 'travel vlog in the alps #travel';
    await tick(3000); // heartbeat notices the identity change
    await scrollTo(feed, 1);
    await tick(50);
    const recent = logged().slice(before);
    const a = recent.find((e) => e.reelShortcode === 'AAAAAAAAAAA');
    const d = recent.find((e) => e.reelShortcode === 'DDDDDDDDDDD');
    expect(a.captionText).toContain('crying again');
    expect(d.captionText).toContain('travel vlog');
  });

  it('stops banking when the window loses focus', async () => {
    await scrollTo(feed, 1);
    const before = logged().length;
    await tick(2000);
    focused = false;
    window.dispatchEvent(new Event('blur'));
    await tick(60_000);
    focused = true;
    window.dispatchEvent(new Event('focus'));
    await tick(1000);
    await scrollTo(feed, 2);
    await tick(50);
    const view = logged().slice(before).find((e) => e.reelShortcode === 'BBBBBBBBBBB');
    expect(view.watchDurationMs).toBeLessThan(5_000);
  });

  it('caps an unattended loop at the idle threshold', async () => {
    await scrollTo(feed, 2);
    const before = logged().length;
    window.dispatchEvent(new Event('wheel'));
    await tick(5 * 60_000); // no interaction for five minutes
    window.dispatchEvent(new Event('wheel'));
    await scrollTo(feed, 1);
    await tick(50);
    const view = logged().slice(before)[0];
    expect(view.reelShortcode).toBe('CCCCCCCCCCC');
    expect(view.watchDurationMs).toBeLessThanOrEqual(90_000 + 1_100);
  });

  it('records nothing on a private route and nothing while paused', async () => {
    await scrollTo(feed, 1);
    const before = logged().length;
    history.pushState({}, '', '/direct/inbox/');
    await tick(3000);
    await scrollTo(feed, 2);
    await tick(3000);
    history.pushState({}, '', '/reels/start/');
    await tick(1100);
    await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: false } });
    await tick(1100);
    await scrollTo(feed, 0);
    await tick(5000);
    await scrollTo(feed, 1);
    await tick(1100);
    const recorded = logged().slice(before);
    expect(recorded.filter((e) => e.reelShortcode === 'AAAAAAAAAAA')).toHaveLength(0);
  });

  it('never sends a negative or over-long duration', async () => {
    await scrollTo(feed, 1);
    await tick(2 * 60_000);
    await scrollTo(feed, 2);
    await tick(260);
    await scrollTo(feed, 0);
    expect(logged()).toHaveLength(3);
    for (const e of logged()) {
      expect(e.watchDurationMs).toBeGreaterThanOrEqual(250);
      expect(e.endedAt).toBeGreaterThanOrEqual(e.startedAt);
      expect(e.watchDurationMs).toBeLessThanOrEqual(10 * 60_000);
    }
  });
});

describe('minimal collection: the durable pending copy', () => {
  const pendingFor = (id) => storage[`doomscroll:pendingView:${id}`]?.event;

  async function watchOne(from, to) {
    const before = logged().length;
    await scrollTo(feed, from);
    await tick(3000);
    await scrollTo(feed, to);
    await tick(50);
    return logged().slice(before).at(-1);
  }

  it('keeps the full text in standard mode (baseline for the cases below)', async () => {
    await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: true } });
    await tick(1100);
    const view = await watchOne(0, 1);
    expect(view.captionText).toBeTruthy();
    expect(pendingFor(view.id).captionText).toBe(view.captionText);
  });

  it('writes no page text to disk in minimal mode, while the live message still carries it', async () => {
    await chrome.storage.local.set({
      'doomscroll:settings': { trackingEnabled: true, collectionMode: 'minimal' },
    });
    await tick(1100);
    const view = await watchOne(1, 2);
    // Live, in-memory message: full text, so the worker can classify it.
    expect(view.captionText).toBeTruthy();
    expect(view.authorHandle).toBeTruthy();
    // Disk copy: timing only.
    const stored = pendingFor(view.id);
    expect(stored).toMatchObject({
      id: view.id,
      startedAt: view.startedAt,
      watchDurationMs: view.watchDurationMs,
      reelShortcode: 'unknown|',
      captionText: null,
      hashtags: [],
      audioName: null,
      authorHandle: null,
      minimized: true,
    });
    const disk = JSON.stringify(stored);
    for (const secret of [view.captionText, view.authorHandle, view.reelShortcode, ...view.hashtags]) {
      expect(disk).not.toContain(secret);
    }
  });

  it('fails closed to the text-free copy while settings cannot be read', async () => {
    // Mode last known as standard; then settings become unreadable. Tracking
    // pauses, and anything recorded before it resumes uses the text-free copy.
    await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: true } });
    await tick(1100);
    failSettingsReads = 1;
    await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: true } });
    await tick(50);
    expect(document.documentElement.getAttribute('data-reel-watch')).toBe('off');
    await tick(1100); // retry succeeds
    expect(failSettingsReads).toBe(0);
    const view = await watchOne(0, 1);
    expect(pendingFor(view.id).captionText).toBe(view.captionText); // standard again
  });
});
