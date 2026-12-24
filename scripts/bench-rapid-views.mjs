// Many quick views at once, with image and sound, in the experimental build.
//
//   DOOMSCROLL_MODEL=1 npm run package
//   node scripts/bench-rapid-views.mjs speech.pcm [--views 30] [--every 700] [--dist DIR]
//
// Views go through the real content-script channel, with a generated frame and
// the given audio (see bench-media.mjs). Shows how long it takes to save a view, how long
// its analysis waits, what was skipped and why, and that every view is saved. Memory is the resident size
// of all browser processes, so compare two builds on one machine; do not read
// it as the extension's own use.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const views = Number(flag('--views', 30));
const every = Number(flag('--every', 700));
const dist = resolve(flag('--dist', 'dist'));
if (!args[0] || args[0].startsWith('--')) throw Error('Expected a raw 16 kHz 16-bit mono PCM file');
const pcm = (await readFile(args[0])).toString('base64');
const profile = await mkdtemp(join(tmpdir(), 'doomscroll-rapid-'));
const memoryMb = () => execFileSync('ps', ['-axo', 'rss=,command='], { encoding: 'utf8', maxBuffer: 1e8 })
  .split('\n').filter((line) => line.includes(profile)).reduce((sum, line) => sum + Number.parseInt(line, 10), 0) / 1024;
const browser = await chromium.launchPersistentContext(profile, {
  channel: 'chromium', headless: true, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
try {
  const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker'));
  await browser.route('https://www.instagram.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }));
  const options = await browser.newPage();
  await options.goto(new URL('src/options/index.html', worker.url()).href);
  await options.waitForSelector('text=Record the reels I watch');
  const ask = (type, payload = {}) => options.evaluate(async ([type, payload]) => {
    const started = performance.now();
    const reply = await chrome.runtime.sendMessage({ type, payload });
    if (!reply?.ok) throw new Error(reply?.error ?? 'No reply');
    return { data: reply.data, ms: performance.now() - started };
  }, [type, payload]);
  await ask('UPDATE_SETTINGS', { trackingEnabled: true, classificationMode: 'local-ml', mediaAnalysis: true });
  const { build } = (await ask('CHECK_BUILD', { build: 'x' })).data;

  // Messages count as live only when they come from the content script itself.
  const page = await browser.newPage();
  const session = await browser.newCDPSession(page);
  const worlds = [];
  session.on('Runtime.executionContextCreated', ({ context }) => worlds.push(context));
  await session.send('Runtime.enable');
  await page.goto('https://www.instagram.com/reels/');
  const world = () => worlds.findLast((c) => c.origin.startsWith('chrome-extension://'));
  while (!world()) await page.waitForTimeout(50);
  const contextId = world().id;
  const run = (expression) => session.send('Runtime.evaluate', { contextId, expression, awaitPromise: true, returnByValue: true });
  await run(`globalThis.bench = { pcm: ${JSON.stringify(pcm)}, done: 0, errors: [], saved: [] };
    (() => { const c = document.createElement('canvas'); c.width = 540; c.height = 960; const x = c.getContext('2d');
      x.fillStyle = 'white'; x.fillRect(0, 0, 540, 960); x.fillStyle = 'black'; x.font = 'bold 40px Arial';
      x.fillText('Cooking a tasty meal', 40, 340); bench.frame = c.toDataURL('image/jpeg'); })();`);

  let peak = 0;
  let slowestReply = 0;
  const watch = async () => {
    peak = Math.max(peak, memoryMb());
    slowestReply = Math.max(slowestReply, (await ask('GET_SETTINGS')).ms);
  };
  const started = Date.now();
  for (let i = 0; i < views; i++) {
    // One in three captions names its topic. One in five views is very short.
    const text = i % 3 === 0 ? `easy pasta recipe number ${i} for dinner` : `okay so this one ${i}`;
    const watchMs = i % 5 === 4 ? 1500 : 6000;
    await run(`(() => { const now = Date.now(); chrome.runtime.sendMessage({ type: 'REEL_VIEW_LOGGED', payload: {
      id: 'bench-${i}', contentBuild: ${JSON.stringify(build)}, reelShortcode: 'BENCH${String(i).padStart(6, '0')}', sessionId: 'unassigned',
      startedAt: now - ${watchMs}, endedAt: now, watchDurationMs: ${watchMs}, captionText: ${JSON.stringify(text)},
      hashtags: ${i % 3 === 0 ? "['food', 'recipe']" : '[]'}, audioName: null, authorHandle: null, captionCompleteness: 'complete',
    }, media: { frame: bench.frame, pcm: bench.pcm, audio: 'sampled' } })
      .then((r) => { bench.done++; bench.saved.push(Date.now() - now); if (!r?.ok) bench.errors.push(r?.error ?? 'no reply'); }, (e) => { bench.done++; bench.errors.push(String(e)); }); })()`);
    if (i % 5 === 0) await watch();
    await page.waitForTimeout(every);
  }
  const state = async () => (await run('({ done: bench.done, errors: bench.errors.slice(0, 3) })')).result.value;
  while ((await state()).done < views && Date.now() - started < 240_000) {
    await watch();
    await page.waitForTimeout(500);
  }
  const read = () => worker.evaluate(() => new Promise((done) => {
    const open = indexedDB.open('doomscroll');
    open.onsuccess = () => {
      const all = open.result.transaction('reelEvents').objectStore('reelEvents').getAll();
      all.onsuccess = () => done(all.result.map(({ id, audit, category }) => ({ id, media: audit?.media, queueMs: audit?.queueMs, category, at: audit?.at })));
    };
  }));
  // A build that saves first marks views it has not finished as pending.
  let rows = await read();
  while (rows.some((r) => r.media === 'pending') && Date.now() - started < 240_000) {
    await watch();
    await page.waitForTimeout(500);
    rows = await read();
  }
  const finalLabelsMs = Date.now() - started;
  const saved = (await run('bench.saved')).result.value.sort((a, b) => a - b);
  const queue = rows.map((r) => r.queueMs).sort((a, b) => a - b);
  const media = {};
  for (const r of rows) media[r.media] = (media[r.media] ?? 0) + 1;
  console.log(JSON.stringify({
    build, browser: browser.browser()?.version() ?? 'chromium', cpu: cpus()[0]?.model, views, everyMs: every,
    saved: rows.length, ...(await state()), savedAfterMs: { median: saved[saved.length >> 1], slowest: saved.at(-1) },
    finalLabelsSeconds: Math.round(finalLabelsMs / 100) / 10,
    waitForAnalysisMs: { median: queue[queue.length >> 1], slowest: queue.at(-1) }, media,
    slowestReplyMs: Math.round(slowestReply), peakMemoryMb: Math.round(peak),
  }, null, 1));
} finally {
  await browser.close();
  await rm(profile, { recursive: true, force: true });
}
