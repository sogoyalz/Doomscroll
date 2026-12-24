// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www.instagram.com/reels/start/"}
//
// Cut-off captions, with both real content scripts on one page: the bridge in
// the page's world and the tracker. The made-up page copies the shape seen
// signed out in December 2026: `media` is only a reference, `mediaId` names
// the Reel, and the component above the caption element holds the whole text.
// The "… more" form is what signed-in exports show. All text is made up.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const H = innerHeight || 800;
const FIBER = '__reactFiber$test';
const sent = [];
const storage = { 'doomscroll:settings': { trackingEnabled: true } };
let feed;
let active = 0;
let serial = 0;
let main;

/** One Reel as React would have drawn it. `held` is the text its component holds. */
function draw(section, { n, shown, held = null, author = 'maker', stale = null }) {
  section.querySelector('video').setAttribute('src', `https://cdn.example.invalid/v${n}.mp4`);
  const link = section.querySelector('a');
  link.setAttribute('aria-label', `${author} reels`);
  link.setAttribute('href', `/${author}/reels/`);
  section.querySelector('div[dir="auto"]')?.remove();
  const player = { memoizedProps: { mediaId: String(7_000_000_000_000_000_000n + BigInt(n)), media: 'reference' }, return: null, stateNode: null };
  section.querySelector('video')[FIBER] = player;
  if (shown === null) return;
  const el = document.createElement('div');
  el.dir = 'auto';
  el.textContent = shown;
  section.append(el);
  const component = {
    memoizedProps: { text: held, collapsedLines: 1, isExpanded: false },
    alternate: stale ? { memoizedProps: { text: stale } } : null,
    return: { memoizedProps: {}, stateNode: section, return: { memoizedProps: { text: 'Something else on the page' }, return: null } },
  };
  let node = component;
  for (let i = 0; i < 5; i++) node = { memoizedProps: { className: 'x' }, return: node };
  el[FIBER] = node;
}
function reel(index, content) {
  const section = document.createElement('section');
  section.innerHTML = '<div aria-label="Video player"><video></video></div><a>maker</a>';
  Object.defineProperty(section, 'clientHeight', { configurable: true, get: () => H });
  section.getBoundingClientRect = () => {
    const top = (index - active) * H;
    return { top, bottom: top + H, height: H, width: 400, left: 0, right: 400, x: 0, y: top, toJSON() {} };
  };
  draw(section, { n: ++serial, ...content });
  return section;
}
const tick = (ms) => vi.advanceTimersByTimeAsync(ms);
const show = async (...reels) => {
  active = 0;
  feed?.remove();
  feed = document.createElement('div');
  Object.defineProperty(feed, 'clientHeight', { configurable: true, get: () => H });
  Object.defineProperty(feed, 'scrollHeight', { configurable: true, get: () => H * 10 });
  feed.append(...reels.map((content, i) => reel(i, content)));
  document.body.append(feed);
  await tick(6500); // finds the new feed
  sent.length = 0;
};
const swipe = async (to = active + 1) => { active = to; feed.dispatchEvent(new Event('scroll')); await tick(30); };
const views = () => sent.filter((m) => m.type === 'REEL_VIEW_LOGGED').map((m) => m.payload);
const caption = (i) => feed.children[i].querySelector('div[dir="auto"]');

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date', 'requestAnimationFrame'], now: Date.UTC(2026, 11, 24, 15) });
  globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  document.hasFocus = () => true;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  globalThis.chrome = {
    runtime: { id: 'ext', onMessage: { addListener() {} }, async sendMessage(message) {
      if (message.type === 'CHECK_BUILD') return { ok: true, data: { compatible: true, build: message.payload.build } };
      sent.push(message);
      return { ok: true, data: { queued: true } };
    } },
    storage: { onChanged: { addListener() {} }, local: {
      async get(key) { return key == null ? { ...storage } : key in storage ? { [key]: storage[key] } : {}; },
      async set(values) { Object.assign(storage, values); },
      async remove(keys) { for (const key of [keys].flat()) delete storage[key]; },
    } },
  };
  main = await import('../src/content/main-world.ts');
  await import('../src/content/index.ts');
  await tick(1100);
});
beforeEach(async () => {
  // A test that closed the page, or failed while it was closed, must not stop the next.
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  window.dispatchEvent(new Event('wheel'));
  await tick(1100);
});
afterAll(async () => {
  // Both scripts watch the page; stop them before the page is taken away.
  window.dispatchEvent(new Event('pagehide'));
  document.documentElement.setAttribute('data-reel-watch', 'off');
  await tick(1100);
  vi.useRealTimers();
});

const last = { shown: 'the end' };

describe('the whole caption is on the page', () => {
  it('stores a complete caption as it is, and does not call it recovered', async () => {
    await show({ shown: 'Dal in ten minutes', held: 'Dal in ten minutes' }, last);
    await swipe();
    expect(views()[0]).toMatchObject({ captionText: 'Dal in ten minutes', captionCompleteness: 'complete' });
    expect(views()[0].captionRecovered).toBeUndefined();
  });

  it.each([
    ['English', 'Save this… more', 'Save this\n\nDal recipe for two #recipe'],
    ['Hindi', 'इसे सेव करें… और', 'इसे सेव करें\n\nदो लोगों के लिए दाल #recipe'],
    ['Hindi, longer label', 'इसे सेव करें… और देखें', 'इसे सेव करें\n\nदो लोगों के लिए दाल #recipe'],
  ])('completes a cut-off caption: %s', async (_, shown, held) => {
    await show({ shown, held }, last);
    await swipe();
    expect(views()[0]).toMatchObject({ captionText: held, captionCompleteness: 'complete', captionRecovered: true, hashtags: ['recipe'] });
  });

  it('completes every caption while swiping fast, each with its own', async () => {
    const texts = Array.from({ length: 6 }, (_, i) => ({ shown: `Part one… more`, held: `Part one\nof story number ${i}` }));
    await show(...texts, last);
    for (let i = 1; i <= 6; i++) { await tick(280); await swipe(i); }
    expect(views().map((v) => v.captionText)).toEqual(texts.map((t) => t.held));
    expect(new Set(views().map((v) => v.reelShortcode)).size).toBe(6);
  });

  it('completes the caption when the tab closes on it', async () => {
    await show({ shown: 'First line… more', held: 'First line\nand the rest' }, last);
    await tick(400);
    window.dispatchEvent(new Event('pagehide'));
    await tick(10);
    expect(views()).toHaveLength(1);
    expect(views()[0]).toMatchObject({ captionText: 'First line\nand the rest', captionCompleteness: 'complete' });
  });
});

describe('the whole caption is not on the page', () => {
  it('keeps the visible part and says it is cut off', async () => {
    await show({ shown: 'Only this… more', held: null }, last);
    await swipe();
    expect(views()[0]).toMatchObject({ captionText: 'Only this', captionCompleteness: 'truncated' });
  });
  it('stores nothing for a Reel without a caption', async () => {
    await show({ shown: null }, last);
    await swipe();
    expect(views()[0]).toMatchObject({ captionText: null, captionCompleteness: 'missing' });
  });
  it('reads a caption that is drawn late', async () => {
    await show({ shown: null }, last);
    const el = document.createElement('div');
    el.dir = 'auto';
    el.textContent = 'Arrived a moment later';
    feed.children[0].append(el);
    await swipe();
    expect(views()[0]).toMatchObject({ captionText: 'Arrived a moment later', captionCompleteness: 'complete' });
  });
});

describe('a person opens the caption', () => {
  it('keeps the whole text although it is closed again before the next heartbeat', async () => {
    await show({ shown: 'Look at this… more' }, last);
    await tick(1000 - (Date.now() % 1000) + 50); // just after a heartbeat
    caption(0).textContent = 'Look at this\nview from the alps #travel';
    await tick(100);
    caption(0).textContent = 'Look at this… more';
    await tick(100);
    await swipe();
    expect(views()).toHaveLength(1);
    expect(views()[0]).toMatchObject({ captionText: 'Look at this\nview from the alps #travel', captionCompleteness: 'complete', hashtags: ['travel'] });
  });
  it('sees text that is changed in place', async () => {
    await show({ shown: 'Look at this… more' }, last);
    await tick(1000 - (Date.now() % 1000) + 50);
    caption(0).firstChild.data = 'Look at this whole view';
    await tick(100);
    caption(0).firstChild.data = 'Look at this… more';
    await swipe();
    expect(views()[0].captionText).toBe('Look at this whole view');
  });
});

describe('never the caption of another Reel', () => {
  it('does not carry a caption into the next Reel of the same creator in a reused container', async () => {
    await show({ shown: 'New video… more', held: 'New video\nabout cricket' }, last);
    const section = feed.children[0];
    await tick(500);
    draw(section, { n: ++serial, shown: 'New video… more', held: 'New video\nabout chemistry' });
    await tick(1500);
    await swipe();
    expect(views().map((v) => v.captionText)).toEqual(['New video\nabout cricket', 'New video\nabout chemistry']);
    expect(views()[0].reelShortcode).not.toBe(views()[1].reelShortcode);
  });
  it('gives the first Reel no text from the second when only the second is whole', async () => {
    await show({ shown: 'New video… more' }, last);
    await tick(500);
    draw(feed.children[0], { n: ++serial, shown: 'New video about chemistry' });
    await tick(1500);
    await swipe();
    expect(views().map((v) => [v.captionText, v.captionCompleteness])).toEqual([['New video', 'truncated'], ['New video about chemistry', 'complete']]);
  });
  it('refuses when React still holds another text that also fits', async () => {
    await show({ shown: 'New video… more', held: 'New video\nabout cricket', stale: 'New video\nabout chemistry' }, last);
    await swipe();
    expect(views()[0]).toMatchObject({ captionText: 'New video', captionCompleteness: 'truncated' });
  });
  it('refuses text that does not begin with the visible words, and text held outside the Reel', async () => {
    await show({ shown: 'Something else… more', held: 'Different words entirely' }, last);
    await swipe();
    expect(views()[0]).toMatchObject({ captionText: 'Something else', captionCompleteness: 'truncated' });
  });
  it('refuses while the container still carries the last Reel’s code', async () => {
    await show({ shown: 'New video… more', held: 'New video\nabout cricket' }, last);
    const section = feed.children[0];
    const got = [];
    const { CAPTION_REQUEST, CAPTION_RESPONSE } = await import('../src/content/dom.ts');
    section.addEventListener(CAPTION_RESPONSE, (e) => got.push(e.detail));
    draw(section, { n: ++serial, shown: 'New video… more', held: 'New video\nabout chemistry' });
    section.dispatchEvent(new Event(CAPTION_REQUEST, { bubbles: true }));
    expect(got).toEqual([]);
    main.tagContainers();
    section.dispatchEvent(new Event(CAPTION_REQUEST, { bubbles: true }));
    expect(got).toEqual(['New video\nabout chemistry']);
  });
});
