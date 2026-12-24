// Shared by scripts/bench-performance.mjs: the packaged extension in Chromium,
// a made-up Reels page, made-up history, and memory read after a forced
// garbage collection. Nothing here opens Instagram or reads real history.
import { chromium } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const median = (values) => quantile(values, 0.5);
export function quantile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
}
export const round = (n, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;

/**
 * An endless feed that keeps nine Reels mounted, as the real one does: older
 * sections are removed while scrolling and new ones appended. `churn` unrelated
 * changes a second stand in for the rest of the page re-rendering.
 */
const feedPage = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0}#feed{height:100vh;overflow-y:auto;overflow-anchor:none}section{height:100vh;position:relative}
.zero-wrap{height:0}[aria-label="Video player"]{position:absolute;height:70vh}video{width:200px;height:100px}
</style></head><body><div id="shell"><nav id="side"></nav><div><div id="feed"></div></div></div><script>
const words = ${JSON.stringify(['easy pasta recipe tonight', 'crying again, so lonely', 'gym workout for beginners',
    'yaar ye scene dekho', 'phone review after a month', 'okay so this one', 'cricket match highlights', 'goa trip vlog'])};
const tags = ['food','sad','gym','fyp','tech','viral','cricket','travel'];
const feed = document.getElementById('feed');
let next = 0;
window.code = i => 'BENCH' + String(i).padStart(6, '0');
function add() {
  const i = next++;
  const el = document.createElement('section');
  el.dataset.reel = i;
  let html = '<div class="zero-wrap"><div aria-label="Video player"><video preload="none" src="https://media.example.invalid/' + i + '.mp4"></video></div>'
    + '<a aria-label="creator' + i % 50 + ' reels" href="/creator' + i % 50 + '/reels/">creator</a>'
    + '<div dir="auto">' + words[i % 8] + ' number ' + i + ' <a href="/explore/tags/' + tags[i % 8] + '/">#' + tags[i % 8] + '</a></div>'
    + '<a href="/reels/audio/123/"><span dir="auto">Example Artist · Example Track</span></a></div>';
  for (let k = 0; k < 40; k++) html += '<div><span>' + k + '</span></div>';
  el.innerHTML = html;
  let node = { memoizedProps: { media: { code: code(i) } }, return: null };
  for (let depth = 0; depth < 60; depth++) node = { memoizedProps: {}, return: node };
  el.querySelector('video').__reactFiber$bench = node;
  el.__reactFiber$bench = node;
  feed.append(el);
}
for (let i = 0; i < 9; i++) add();
window.current = 0;
window.advance = () => {
  // After recycling starts, scrollTop stays fixed. Model the interaction
  // behind each advance so the idle clock still sees a viewer.
  feed.dispatchEvent(new WheelEvent('wheel', { deltaY: innerHeight, bubbles: true }));
  current++;
  if (current > 4) { feed.firstChild.remove(); current--; add(); }
  feed.scrollTop = innerHeight * current;
};
window.churn = perSecond => { clearInterval(window.churning); if (!perSecond) return;
  const side = document.getElementById('side');
  window.churning = setInterval(() => { side.replaceChildren(document.createElement('div')); }, 1000 / perSecond); };
window.long = [];
new PerformanceObserver(list => list.getEntries().forEach(e => long.push(e.duration))).observe({ entryTypes: ['longtask'] });
</script></body></html>`;

export async function launch(dist) {
  const profile = await mkdtemp(join(tmpdir(), 'doomscroll-perf-'));
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--remote-debugging-port=0'],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;
  await context.route('https://www.instagram.com/**', (route) => route.fulfill({ contentType: 'text/html', body: feedPage }));
  await context.route('https://media.example.invalid/**', (route) => route.abort());
  const devtools = await connect(profile);
  const optionsUrl = `chrome-extension://${id}/src/options/index.html`;
  // Everything the benchmark itself does runs in a blank page of the extension,
  // so it keeps working when the worker is stopped.
  const control = await context.newPage();
  await openPage(control, `chrome-extension://${id}/manifest.json`);
  const bench = {
    context, control, id, optionsUrl, popupUrl: `chrome-extension://${id}/src/popup/index.html`,
    async close() {
      devtools.close();
      await context.close();
      await rm(profile, { recursive: true, force: true });
    },
    /** One request through the real message router: reply and time. */
    ask: (type, payload = {}) => control.evaluate(async ([type, payload]) => {
      const started = performance.now();
      const reply = await chrome.runtime.sendMessage({ type, payload });
      if (!reply?.ok) throw new Error(reply?.error ?? 'No reply');
      return { data: reply.data, ms: performance.now() - started };
    }, [type, payload]),
    /** Used heap in MB after garbage collection, for the page or worker whose address contains `part`. */
    async heap(part, type = 'page') {
      const { targetInfos } = await devtools.send('Target.getTargets');
      const target = targetInfos.find((t) => t.type === type && t.url.includes(part));
      if (!target) return null;
      const { sessionId } = await devtools.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
      await devtools.send('HeapProfiler.enable', {}, sessionId);
      for (let i = 0; i < 3; i++) await devtools.send('HeapProfiler.collectGarbage', {}, sessionId);
      const { usedSize } = await devtools.send('Runtime.getHeapUsage', {}, sessionId);
      await devtools.send('Target.detachFromTarget', { sessionId });
      return round(usedSize / 2 ** 20, 2);
    },
    workerHeap: () => bench.heap(id, 'service_worker'),
    /** Stops the service worker the way Chrome does when it is idle. */
    async stopWorker() {
      const session = await context.newCDPSession(control);
      const versions = [];
      session.on('ServiceWorker.workerVersionUpdated', (e) => versions.push(...e.versions));
      await session.send('ServiceWorker.enable');
      await control.waitForTimeout(100);
      const running = versions.findLast((v) => v.scriptURL.includes(id) && v.runningStatus === 'running');
      if (running) await session.send('ServiceWorker.stopWorker', { versionId: running.versionId });
      await session.detach();
      return !!running;
    },
    /** A tab on the made-up feed, with a way to run code as the extension's content script. */
    async feed() {
      const page = await context.newPage();
      const session = await context.newCDPSession(page);
      const worlds = [];
      session.on('Runtime.executionContextCreated', ({ context: world }) => worlds.push(world));
      await session.send('Runtime.enable');
      await page.goto('https://www.instagram.com/reels/');
      const world = () => worlds.findLast((w) => w.origin.startsWith('chrome-extension://'));
      while (!world()) await page.waitForTimeout(20);
      const inContentScript = async (fn, ...args) => {
        const reply = await session.send('Runtime.evaluate', {
          contextId: world().id, awaitPromise: true, returnByValue: true,
          expression: `(${fn})(...${JSON.stringify(args)})`,
        });
        if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? 'Page error');
        return reply.result.value;
      };
      return { page, session, inContentScript };
    },
  };
  return bench;
}

/** Chrome opens its own welcome tab after an install and can interrupt ours. */
async function openPage(page, url) {
  for (let attempt = 1; ; attempt++) {
    try { return await page.goto(url); } catch (error) {
      if (attempt === 4) throw error;
      await page.waitForTimeout(300);
    }
  }
}

async function connect(profile) {
  const [port, path] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  const waiting = new Map();
  let next = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const request = waiting.get(message.id);
    if (!request) return;
    waiting.delete(message.id);
    if (message.error) request.fail(new Error(message.error.message));
    else request.ok(message.result);
  };
  return {
    send: (method, params = {}, sessionId) => new Promise((ok, fail) => {
      waiting.set(++next, { ok, fail });
      socket.send(JSON.stringify({ id: next, method, params, sessionId }));
    }),
    close: () => socket.close(),
  };
}

/** Made-up captions, a few topics and tones, some Hinglish, some with nothing to find. */
const CAPTIONS = [
  ['easy pasta recipe for a quick dinner tonight, save this one', ['food', 'recipe']],
  ['crying again tonight, feeling so lonely without you', ['sad', 'fyp']],
  ['full body gym workout for beginners at home, no equipment needed', ['gym', 'fitness']],
  ['yaar ye scene dekho, kya ho gaya aaj office mein', ['viral', 'trending']],
  ['okay so this one took me three weeks and nobody asked', ['fyp']],
  ['phone review after one month: camera, battery and screen', ['tech', 'review']],
  ['last over finish in the cricket match, what a catch', ['cricket']],
  ['three days in goa on a small budget, full plan below', ['travel', 'goa']],
  ['dil tut gaya phir se, ab kuch nahi bacha', ['breakup', 'sadstatus']],
  ['wait for it', []],
];

/** Saves one view of each caption through the real worker, and returns the rows as it stored them. */
export async function storedTemplates(bench, build) {
  const now = Date.now();
  for (const [i, [captionText, hashtags]] of CAPTIONS.entries()) {
    await bench.ask('REEL_VIEW_LOGGED', view({ id: `template-${i}`, captionText, hashtags, build, now: now - i * 9000 }));
  }
  const rows = await bench.control.evaluate(() => new Promise((ok, fail) => {
    const open = indexedDB.open('doomscroll');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const all = open.result.transaction('reelEvents').objectStore('reelEvents').getAll();
      all.onsuccess = () => { open.result.close(); ok(all.result); };
    };
  }));
  if (rows.length !== CAPTIONS.length) throw new Error(`Only ${rows.length} sample views were saved`);
  await bench.ask('CLEAR_DATA');
  return rows;
}

export function view({ id, captionText, hashtags, build, now, watchMs = 6000, n = 0 }) {
  return {
    id, contentBuild: build, reelShortcode: `VIEW${String(n).padStart(7, '0')}`, sessionId: 'doomscroll:unassigned',
    startedAt: now - watchMs, endedAt: now, watchDurationMs: watchMs, captionText, hashtags,
    audioName: 'Example Artist · Example Track', authorHandle: `creator${n % 300}`, captionCompleteness: 'complete',
    calendar: { startDay: localDay(now - watchMs), zone: 'UTC', watchMsByDay: { [localDay(now - watchMs)]: watchMs } },
  };
}

function localDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Writes `count` rows over the last 89 days, one Reel every nine seconds, in
 * sessions of 40, by copying the templates. `stale` marks their analysis as made
 * by older word lists, which is what an update leaves behind.
 */
export function seed(bench, templates, count, { stale = false } = {}) {
  return bench.control.evaluate(async ([templates, count, stale]) => {
    const db = await new Promise((ok, fail) => {
      const open = indexedDB.open('doomscroll');
      open.onsuccess = () => ok(open.result);
      open.onerror = () => fail(open.error);
    });
    const day = (ms) => { const d = new Date(ms);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const perDay = Math.ceil(count / 89);
    const now = Date.now();
    for (let from = 0; from < count; from += 5000) {
      const tx = db.transaction(['reelEvents', 'sessions'], 'readwrite');
      for (let i = from; i < Math.min(count, from + 5000); i++) {
        const back = Math.floor(i / perDay);
        const inDay = i % perDay;
        const session = Math.floor(inDay / 40);
        // Six minutes between sessions, counted back from the same time each day.
        const end = now - 60_000 - back * 86_400_000 - inDay * 9000 - session * 360_000;
        const startedAt = end - 6000;
        const sessionId = `seed-${back}-${session}`;
        const template = templates[(i * 7 + session) % templates.length];
        const row = { ...template, id: `seed-${i}`, sessionId, startedAt, endedAt: end,
          reelShortcode: `SEED${String(i).padStart(7, '0')}`, authorHandle: `creator${i % 300}`,
          captionText: template.captionText + ' ' + (i % 997), captureDays: [day(startedAt)],
          calendar: { startDay: day(startedAt), zone: 'UTC', watchMsByDay: { [day(startedAt)]: 6000 } } };
        if (stale) row.analysis = { ...row.analysis, classifierVersion: row.analysis.classifierVersion - 1 };
        tx.objectStore('reelEvents').put(row);
        if (inDay % 40 === 0) {
          const reels = Math.min(40, perDay - inDay, count - i);
          tx.objectStore('sessions').put({ id: sessionId, startedAt: startedAt - (reels - 1) * 9000, endedAt: end,
            reelCount: reels, totalDurationMs: reels * 6000, dominantCategory: null });
        }
      }
      await new Promise((ok, fail) => { tx.oncomplete = ok; tx.onerror = () => fail(tx.error); });
    }
    db.close();
  }, [templates, count, stale]);
}
