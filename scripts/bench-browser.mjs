// Real-Chromium history benchmark for the built extension.
//
//   npm run build && node scripts/bench-browser.mjs [--sizes 1000,10000] [--legacy] [--json out.json]
//
// By default each row carries a stored analysis, as views saved by this
// version do. --legacy seeds rows without one: history saved before analyses
// were stored, as seen between an update and the end of the background pass.
//
// Loads dist/ unpacked into Playwright's Chromium, seeds IndexedDB inside the
// extension's own service worker with synthetic reels (generated, never real
// captions), and times the dashboard's heaviest requests through the real
// message router. Measures this machine; numbers are not portable claims.
import { chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir, cpus, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { buildId } from './lib/build-id.mjs';
import { isModelManifest } from './lib/build-variant.mjs';

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const sizes = (flag('--sizes') ?? '1000,10000,50000,100000').split(',').map(Number);
const legacy = args.includes('--legacy');
const versionOf = (file, name) => {
  const match = readFileSync(file, 'utf8').match(new RegExp(`export const ${name} = (\\d+)`));
  return match ? Number(match[1]) : undefined;
};
const versions = {
  classifierVersion: versionOf('src/shared/lexicon.ts', 'LEXICON_VERSION'),
  taxonomyVersion: versionOf('src/shared/taxonomy.ts', 'TAXONOMY_VERSION'),
};
const dist = resolve('dist');
if (!existsSync(join(dist, 'manifest.json'))) throw new Error('Run npm run build first');
const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));

const profile = await mkdtemp(join(tmpdir(), 'doomscroll-bench-'));
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
const results = [];
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/src/options/index.html`);
  await page.waitForSelector('text=Record the reels I watch');

  const send = (type, payload = {}) =>
    page.evaluate(async ({ type, payload }) => {
      const started = performance.now();
      const reply = await chrome.runtime.sendMessage({ type, payload });
      if (!reply?.ok) throw new Error(reply?.error ?? 'no reply');
      return { ms: performance.now() - started, bytes: JSON.stringify(reply.data).length };
    }, { type, payload });

  for (const n of sizes) {
    const seeded = await worker.evaluate(async ({ n, legacy, versions }) => {
      const words = ['recipe', 'pasta', 'cricket', 'match', 'gym', 'workout', 'phone', 'review', 'goa',
        'trip', 'makeup', 'skincare', 'investing', 'stocks', 'news', 'update', 'sad', 'lonely', 'happy',
        'birthday', 'dance', 'song', 'cover', 'cat', 'dog', 'movie', 'trailer', 'yaar', 'kya', 'scene'];
      let seed = 12345;
      const rand = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
      const pick = () => words[Math.floor(rand() * words.length)];
      const open = () => new Promise((ok, fail) => {
        const req = indexedDB.open('doomscroll');
        req.onsuccess = () => ok(req.result);
        req.onerror = () => fail(req.error);
      });
      const db = await open();
      const clear = db.transaction(['reelEvents', 'sessions'], 'readwrite');
      clear.objectStore('reelEvents').clear();
      clear.objectStore('sessions').clear();
      await new Promise((ok) => (clear.oncomplete = ok));
      const started = performance.now();
      const tx = db.transaction(['reelEvents', 'sessions'], 'readwrite');
      const now = Date.now();
      for (let i = 0; i < n; i++) {
        const sessionId = `bench-${Math.floor(i / 40)}`;
        const startedAt = now - (n - i) * 8000;
        tx.objectStore('reelEvents').put({
          id: `bench-${i}`, reelShortcode: `B${i}`, sessionId, startedAt, endedAt: startedAt + 7000,
          watchDurationMs: 7000, captionText: Array.from({ length: 8 }, pick).join(' '),
          hashtags: [pick(), pick()], audioName: rand() < 0.5 ? `${pick()} ${pick()}` : null,
          authorHandle: `creator${i % 300}`, category: null, categoryConfidence: null, subtags: [],
          captionCompleteness: 'complete', measurementVersion: 2,
          ...(legacy ? {} : { analysis: {
            status: 'classified', topic: 'food', secondaryTopics: [], tone: null, toneStatus: 'none-detected',
            score: 0.6, sources: ['caption', 'hashtags'],
            inputs: { caption: 'complete', hashtags: 2, audio: true, emojiOnly: false, script: 'latin', hinglish: false },
            engine: 'local-rules', ...versions,
          } }),
        });
        if (i % 40 === 0) {
          tx.objectStore('sessions').put({ id: sessionId, startedAt, endedAt: startedAt + 40 * 8000,
            reelCount: Math.min(40, n - i), totalDurationMs: 280000, dominantCategory: null });
        }
      }
      await new Promise((ok, fail) => { tx.oncomplete = ok; tx.onerror = () => fail(tx.error); });
      const insertMs = performance.now() - started;
      const readStarted = performance.now();
      const all = await new Promise((ok) => {
        const req = db.transaction('reelEvents').objectStore('reelEvents').getAll();
        req.onsuccess = () => ok(req.result.length);
      });
      const getAllMs = performance.now() - readStarted;
      // Storage growth: the serialised size of one row, and what Chromium
      // reports for the whole origin. The estimate is approximate by design
      // (it may be rounded or padded) and includes the bundled files' cache.
      const sample = await new Promise((ok) => {
        const req = db.transaction('reelEvents').objectStore('reelEvents').get(`bench-${n - 1}`);
        req.onsuccess = () => ok(req.result);
      });
      const rowBytes = JSON.stringify(sample).length;
      const analysisBytes = sample?.analysis ? JSON.stringify(sample.analysis).length : 0;
      const { usage } = await navigator.storage.estimate();
      db.close();
      return { insertMs, getAllMs, count: all, rowBytes, analysisBytes, originUsageMB: Math.round((usage ?? 0) / 1e5) / 10 };
    }, { n, legacy, versions });
    const history = await send('GET_HISTORY_REPORTS', { tuningLimit: 24, authorLimit: 10 });
    const sessions = await send('GET_SESSIONS', { limit: 15 });
    const stats = await send('GET_STATS', { range: '30d' });
    results.push({ events: n, legacy, ...seeded, historyReportsMs: history.ms, sessionsMs: sessions.ms, statsMs: stats.ms });
    console.log(JSON.stringify(results.at(-1)));
  }
  const environment = {
    // Correct only when dist/ was built from the current source.
    build: buildId(manifest.version, isModelManifest(manifest)),
    browser: context.browser()?.version() ?? 'chromium (persistent context)',
    cpus: cpus()[0]?.model, cores: cpus().length, memoryGb: Math.round(totalmem() / 2 ** 30),
    node: process.version, platform: process.platform,
  };
  const out = flag('--json');
  if (out) writeFileSync(out, JSON.stringify({ environment, results }, null, 2));
  console.log(JSON.stringify(environment));
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
