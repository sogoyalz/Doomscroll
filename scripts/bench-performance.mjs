// Speed, memory and recovery of the built extension, in one command.
//
//   npm run build && node scripts/bench-performance.mjs [--parts history,views,page,recovery]
//     [--sizes 10000,50000,100000] [--dist DIR] [--json out.json] [--views 1000]
//
// Runs the real build in Chromium against a made-up feed and made-up history
// (see lib/bench-extension.mjs). To compare two builds, keep a copy of the old
// dist folder and run them in turn with --dist. Numbers describe this computer.
//
//   history   loading, saving, export, pruning, relabelling and deletion with a large history
//   retention shortening history to 30 days during live saves (--arrivals 20 for 10/s)
//   views     1,000 views in a row, bursts from one and five tabs, memory before and after
//   page      cost to the page while scrolling, and growth over a long session (--reels 1000)
//   recovery  worker stopped with views waiting; every view must be saved exactly once
import { writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { resolve } from 'node:path';
import { launch, median, quantile, round, seed, storedTemplates } from './lib/bench-extension.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const parts = flag('--parts', 'history,views,page,recovery').split(',');
const sizes = flag('--sizes', '10000,50000,100000').split(',').map(Number);
const viewCount = Number(flag('--views', 1000));
const reels = Number(flag('--reels', 100));
const dist = resolve(flag('--dist', 'dist'));

const LEXICON_KEY = 'doomscroll:lexiconVersionWithEvidence';
const PENDING = 'doomscroll:pendingView:';
const results = {};
const report = (name, value) => {
  results[name] = value;
  console.log(name, JSON.stringify(value));
};
/** Views that began before a deletion are ignored, and the made-up ones begin a second ago. */
const clear = async () => {
  const { ms } = await ask('CLEAR_DATA');
  await control.waitForTimeout(1500);
  return round(ms);
};
const spread = (times) => ({ p50: round(quantile(times, 0.5)), p95: round(quantile(times, 0.95)), max: round(Math.max(...times)) });

const bench = await launch(dist);
const { control, ask } = bench;
const storage = (fn, ...rest) => control.evaluate(fn, ...rest);
// Names only: reading every waiting view here would slow down the recovery being timed.
const pendingCount = () => storage(async (prefix) =>
  (await chrome.storage.local.getKeys()).filter((key) => key.startsWith(prefix)).length, PENDING);
const rowCount = () => storage(() => new Promise((ok) => {
  const open = indexedDB.open('doomscroll');
  open.onsuccess = () => {
    const count = open.result.transaction('reelEvents').objectStore('reelEvents').count();
    count.onsuccess = () => { open.result.close(); ok(count.result); };
  };
}));
async function until(done, limitMs = 600_000, everyMs = 25) {
  const started = performance.now();
  while (!(await done())) {
    if (performance.now() - started > limitMs) throw new Error('Took too long');
    await control.waitForTimeout(everyMs);
  }
  return round(performance.now() - started);
}

/** Saves views from a tab as the content script does: durable copy and message together. */
const saveFromTab = (tab, options) => tab.inContentScript(async ({ from, count, everyMs, build, prefix, wait }) => {
  const captions = ['easy pasta recipe for dinner', 'crying again, feeling so lonely', 'okay so this one', 'gym workout at home'];
  const day = (ms) => { const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const times = [];
  const errors = [];
  const running = [];
  for (let i = from; i < from + count; i++) {
    const now = Date.now();
    const event = { id: `view-${i}`, contentBuild: build, reelShortcode: `VIEW${String(i).padStart(7, '0')}`, sessionId: 'doomscroll:unassigned',
      startedAt: now - 1000, endedAt: now, watchDurationMs: 1000, captionText: `${captions[i % 4]} ${i}`, hashtags: ['fyp', 'food'],
      audioName: 'Example Artist · Example Track', authorHandle: `creator${i % 300}`, captionCompleteness: 'complete',
      calendar: { startDay: day(now - 1000), zone: 'UTC', watchMsByDay: { [day(now - 1000)]: 1000 } } };
    const started = performance.now();
    const one = Promise.all([
      chrome.storage.local.set({ [prefix + event.id]: { event, queuedAt: now } }),
      chrome.runtime.sendMessage({ type: 'REEL_VIEW_LOGGED', payload: event }),
    ]).then(([, reply]) => { times.push(performance.now() - started); if (!reply?.ok) errors.push(reply?.error ?? 'no reply'); },
      (error) => errors.push(String(error)));
    if (everyMs) { running.push(one); await new Promise((ok) => setTimeout(ok, everyMs)); } else if (wait) await one; else running.push(one);
  }
  if (wait) await Promise.all(running);
  return { times, errors };
}, options);

/** Opens an extension page and returns how long it took to show its numbers. */
async function openPage(url, ready) {
  const page = await bench.context.newPage();
  await page.addInitScript(() => {
    window.longTasks = [];
    new PerformanceObserver((list) => list.getEntries().forEach((e) => window.longTasks.push(e.duration))).observe({ entryTypes: ['longtask'] });
  });
  await page.goto(url);
  const handle = await page.waitForFunction(ready, null, { polling: 'raf', timeout: 120_000 });
  const ms = await handle.jsonValue();
  await page.waitForTimeout(50);
  const longest = Math.max(0, ...(await page.evaluate(() => window.longTasks)));
  return { page, ms, longest: round(longest) };
}
const popupReady = () => document.querySelector('#root')?.innerText && !document.body.innerText.includes('Loading') && performance.now();
const dashboardReady = () => document.querySelectorAll('.session').length > 0 && performance.now();
async function openTimes(url, ready, runs = 5) {
  const times = [], tasks = [];
  for (let i = 0; i < runs; i++) {
    const { page, ms, longest } = await openPage(url, ready);
    times.push(ms); tasks.push(longest);
    await page.close();
  }
  return { ms: round(median(times)), slowest: round(Math.max(...times)), longestTaskMs: median(tasks) };
}
async function repeat(type, payload, runs = 5) {
  const times = [];
  for (let i = 0; i < runs; i++) times.push((await ask(type, payload)).ms);
  return round(median(times));
}

/**
 * What an update makes everything else wait for: the worker looks for days
 * without a summary, and the next request is answered only after that.
 */
async function updateScan() {
  const times = [];
  for (let i = 0; i < 5; i++) {
    const worker = bench.context.serviceWorkers().at(-1);
    await worker.evaluate(() => chrome.runtime.onInstalled.dispatch({ reason: 'update', previousVersion: chrome.runtime.getManifest().version }));
    times.push((await ask('GET_SESSIONS', { limit: 1 })).ms);
  }
  return round(median(times));
}

async function relabel(build) {
  const tab = await bench.feed();
  await bench.stopWorker();
  await storage((key) => chrome.storage.local.remove([key, 'doomscroll:reclassifyProgress']), LEXICON_KEY);
  const started = performance.now();
  // Any message starts the worker, which starts the pass.
  const saves = await saveFromTab(tab, { from: 5_000_000, count: 20, everyMs: 0, wait: true, build, prefix: PENDING });
  await until(() => storage(async (key) => (await chrome.storage.local.get(key))[key] !== undefined, LEXICON_KEY), 300_000, 50);
  const ms = round(performance.now() - started);
  await tab.page.close();
  return { ms, savesMeanwhile: spread(saves.times), errors: saves.errors.length };
}

async function retention(build, templates) {
  for (const size of sizes) {
    await clear();
    await ask('UPDATE_SETTINGS', { retentionDays: 90 });
    await seed(bench, templates, size);
    const tab = await bench.feed();
    const before = await rowCount();
    const arrivals = Number(flag('--arrivals', 1));
    if (!Number.isInteger(arrivals) || arrivals < 1) throw new Error('Invalid --arrivals');
    const inspect = () => storage(([start, count]) => new Promise((resolve, reject) => {
      const request = indexedDB.open('doomscroll');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('reelEvents');
        const rows = tx.objectStore('reelEvents');
        const cutoff = new Date();
        cutoff.setHours(0, 0, 0, 0);
        cutoff.setDate(cutoff.getDate() - 30);
        const expired = rows.index('by-startedAt').count(IDBKeyRange.upperBound(+cutoff, true));
        const saved = Array.from({ length: count }, (_, i) => rows.getKey(`view-${start + i}`));
        tx.oncomplete = () => { db.close(); resolve({ expired: expired.result, saved: saved.every(key => key.result !== undefined) }); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    }), [size, arrivals]);
    const expected = await inspect();
    const pruning = ask('UPDATE_SETTINGS', { retentionDays: 30 });
    await control.waitForTimeout(100);
    const save = saveFromTab(tab, { from: size, count: arrivals, everyMs: arrivals > 1 ? 100 : 0, wait: true, build, prefix: PENDING });
    const [{ ms }, { times, errors }] = await Promise.all([pruning, save]);
    const after = await rowCount();
    const actual = await inspect();
    if (errors.length || before !== size || !expected.expired || actual.expired || !actual.saved ||
        times.length !== arrivals || after !== before + arrivals - expected.expired) throw new Error('Unexpected retention or save result');
    report(`retention ${size}`, { pruneMs: round(ms), arrivals, concurrentSaveMs: spread(times), removed: before + arrivals - after });
    await tab.page.close();
  }
}

async function history(build, templates) {
  for (const size of sizes) {
    const row = {};
    await seed(bench, templates, size);
    // Changing the session gap rebuilds every daily summary.
    row.rebuildSummariesMs = round((await ask('UPDATE_SETTINGS', { sessionGapThresholdMs: 180_000 })).ms);
    row.rebuildSummariesMs = round((await ask('UPDATE_SETTINGS', { sessionGapThresholdMs: 120_000 })).ms);
    row.popup = await openTimes(bench.popupUrl, popupReady);
    row.dashboard = await openTimes(bench.optionsUrl, dashboardReady);
    row.statsMs = await repeat('GET_STATS', { range: '30d' });
    row.sessionsMs = await repeat('GET_SESSIONS', { limit: 15 });
    row.updateScanMs = await updateScan();
    row.reportsMs = await repeat('GET_HISTORY_REPORTS', { tuningLimit: 24, authorLimit: 10 }, 3);
    const { page } = await openPage(bench.optionsUrl, dashboardReady);
    const exportStarted = performance.now();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 300_000 }),
      page.getByRole('button', { name: 'Export reels' }).click()]);
    row.exportMs = round(performance.now() - exportStarted);
    await download.cancel().catch(() => undefined);
    row.exportLongestTaskMs = round(Math.max(0, ...(await page.evaluate(() => window.longTasks))));
    await page.close();
    const tab = await bench.feed();
    const saves = await saveFromTab(tab, { from: size, count: 100, everyMs: 0, wait: true, build, prefix: PENDING });
    row.save = spread(saves.times);
    await tab.page.close();
    row.countSessionMs = await storage(async (sessionId) => {
      const db = await new Promise((ok) => { const open = indexedDB.open('doomscroll'); open.onsuccess = () => ok(open.result); });
      const started = performance.now();
      for (let i = 0; i < 100; i++) await new Promise((ok) => {
        const count = db.transaction('reelEvents').objectStore('reelEvents').index('by-session-time')
          .count(IDBKeyRange.bound([sessionId, 0], [sessionId, Number.MAX_SAFE_INTEGER]));
        count.onsuccess = ok;
      });
      db.close();
      return Math.round(performance.now() - started) / 100;
    }, 'seed-0-0');
    row.workerHeapMb = await bench.workerHeap();
    row.storageMb = await storage(async () => Math.round((await navigator.storage.estimate()).usage / 1e5) / 10);
    const before = await rowCount();
    row.pruneMs = round((await ask('UPDATE_SETTINGS', { retentionDays: 30 })).ms);
    row.pruned = before - (await rowCount());
    row.deleteMs = await clear();
    await ask('UPDATE_SETTINGS', { retentionDays: 90 });
    await seed(bench, templates, size, { stale: true });
    row.relabel = await relabel(build);
    await clear();
    report(`history ${size}`, row);
  }
}

async function views(build) {
  await clear();
  const dashboard = await openPage(bench.optionsUrl, () => document.body.innerText.length > 100 && performance.now());
  const tab = await bench.feed();
  await saveFromTab(tab, { from: 900_000, count: 5, everyMs: 0, wait: true, build, prefix: PENDING });
  const heaps = async () => ({ page: await bench.heap('instagram.com'), worker: await bench.workerHeap(), dashboard: await bench.heap('options/index.html') });
  const start = await heaps();
  const first = await saveFromTab(tab, { from: 0, count: 100, everyMs: 0, wait: true, build, prefix: PENDING });
  const rest = await saveFromTab(tab, { from: 100, count: viewCount - 100, everyMs: 0, wait: true, build, prefix: PENDING });
  const all = [...first.times, ...rest.times];
  if ((await rowCount()) !== viewCount + 5) throw new Error('Views were lost');
  report('views in a row', { first100: spread(first.times), all: spread(all), last100: spread(all.slice(-100)),
    errors: first.errors.length + rest.errors.length, saved: await rowCount(), pending: await pendingCount() });
  report('memory MB', { start, end: await heaps() });
  const burst = await saveFromTab(tab, { from: 10_000, count: 100, everyMs: 100, wait: true, build, prefix: PENDING });
  report('burst, 10 a second, one tab', { ...spread(burst.times), errors: burst.errors.length });
  for (const count of [2, 5]) {
    const tabs = [];
    for (let i = 0; i < count; i++) tabs.push(await bench.feed());
    const before = await rowCount();
    const done = await Promise.all(tabs.map((t, i) =>
      saveFromTab(t, { from: 20_000 + count * 10_000 + i * 1000, count: 100, everyMs: 100, wait: true, build, prefix: PENDING })));
    report(`burst, 10 a second, ${count} tabs`, { ...spread(done.flatMap((d) => d.times)),
      errors: done.flatMap((d) => d.errors).length, saved: (await rowCount()) - before });
    for (const t of tabs) await t.page.close();
  }
  await tab.page.close();
  await dashboard.page.close();
}

async function recovery(build) {
  for (const count of [100, 1000]) {
    await clear();
    await bench.stopWorker();
    const tab = await bench.feed();
    // Send everything at once, then stop the worker part of the way through.
    await saveFromTab(tab, { from: 0, count, everyMs: 0, wait: false, build, prefix: PENDING });
    await until(async () => (await rowCount()) > count / 10);
    const stopped = await bench.stopWorker();
    const savedBefore = await rowCount();
    const waiting = await pendingCount();
    const started = performance.now();
    await ask('GET_SETTINGS');
    await until(async () => (await pendingCount()) === 0, 600_000, 100);
    const recoverMs = round(performance.now() - started);
    const { data } = await ask('GET_STATS', { range: 'today' });
    report(`recovery ${count}`, { stopped, savedBefore, waiting, recoverMs, saved: await rowCount(),
      counted: data.reduce((sum, day) => sum + day.totalReels, 0) });
    await tab.page.close();
  }
}

/** What the page itself pays, with tracking on and off, then growth over a long session. */
async function page() {
  const tab = await bench.feed();
  await tab.page.bringToFront();
  await tab.session.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await tab.session.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const scroll = (count, everyMs) => tab.page.evaluate(async ([count, everyMs]) => {
    for (let i = 0; i < count; i++) { window.advance(); await new Promise((ok) => setTimeout(ok, everyMs)); }
  }, [count, everyMs]);
  for (const [name, count, everyMs] of [['normal scrolling', 20, 500], ['fast scrolling, 10 a second', 100, 100]]) {
    const cost = {};
    for (const tracking of [false, true, false, true]) {
      await ask('UPDATE_SETTINGS', { trackingEnabled: tracking });
      await tab.page.bringToFront();
      await tab.page.evaluate(() => { window.long.length = 0; window.churn(30); });
      await tab.page.waitForTimeout(1200);
      const before = await metrics();
      await scroll(count, everyMs);
      const after = await metrics();
      const diff = (key) => after[key] - before[key];
      const seconds = diff('Timestamp');
      const row = { scriptMsPerS: round(diff('ScriptDuration') * 1000 / seconds, 2), layoutMsPerS: round((diff('LayoutDuration') + diff('RecalcStyleDuration')) * 1000 / seconds, 2),
        taskMsPerS: round(diff('TaskDuration') * 1000 / seconds, 2), layoutsPerS: round(diff('LayoutCount') / seconds),
        longTasks: await tab.page.evaluate(() => window.long.length) };
      cost[tracking ? 'on' : 'off'] = [...(cost[tracking ? 'on' : 'off'] ?? []), row];
    }
    report(name, cost);
  }
  // Start the sustained run independently of the rapid-scroll and consent toggles.
  // A count reminder is capped at 500 and would pause a 1,000-Reel run.
  await ask('UPDATE_SETTINGS', { reelReminderCount: 0 });
  await clear();
  await tab.page.reload();
  await tab.page.bringToFront();
  await tab.page.evaluate(() => window.churn(30));
  await tab.page.waitForTimeout(1200);
  const measure = async () => {
    const heap = await bench.heap('instagram.com');
    const m = await metrics();
    return { views: await rowCount(), pageHeapMb: heap, workerHeapMb: await bench.workerHeap(), nodes: m.Nodes, listeners: m.JSEventListeners,
      settingsBytes: await storage(() => chrome.storage.local.getBytesInUse()), storageKeys: await storage(async () => Object.keys(await chrome.storage.local.get(null)).length) };
  };
  await tab.page.bringToFront();
  await scroll(10, 400);
  const growth = [await measure()];
  for (let done = 0; done < reels; done += Math.max(1, reels / 4)) {
    await tab.page.bringToFront();
    await scroll(Math.max(1, reels / 4), 400);
    // Leave the feed and come back, as people do.
    await tab.page.evaluate(() => history.pushState({}, '', '/direct/inbox/'));
    await tab.page.waitForTimeout(1200);
    await tab.page.evaluate(() => history.pushState({}, '', '/reels/'));
    await tab.page.waitForTimeout(1200);
    const next = await measure();
    if (next.views <= growth.at(-1).views) throw new Error(`Feed stalled at ${next.views} saved views`);
    growth.push(next);
  }
  report('long session', { growth, longTasks: await tab.page.evaluate(() => window.long.map(Math.round)) });
  await tab.page.close();
}

try {
  await ask('UPDATE_SETTINGS', { trackingEnabled: true, retentionDays: 90, reelReminderCount: 100_000 }).catch(() =>
    ask('UPDATE_SETTINGS', { trackingEnabled: true, retentionDays: 90 }));
  const { build } = (await ask('CHECK_BUILD', { build: 'x' })).data;
  console.log(JSON.stringify({ build, dist, cpu: cpus()[0]?.model, memoryGb: Math.round(totalmem() / 2 ** 30) }));
  const templates = await storedTemplates(bench, build);
  if (parts.includes('retention')) await retention(build, templates);
  if (parts.includes('views')) await views(build);
  if (parts.includes('recovery')) await recovery(build);
  if (parts.includes('page')) await page();
  if (parts.includes('history')) await history(build, templates);
  const out = flag('--json');
  if (out) writeFileSync(out, JSON.stringify({ build, results }, null, 1));
} finally {
  await bench.close();
}
