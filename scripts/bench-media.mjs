// Times the experimental build's OCR, speech and text model in Chrome.
//
//   DOOMSCROLL_MODEL=1 npm run package
//   node scripts/bench-media.mjs speech.pcm [--json out.json] [--only speech] [--repeat 5]
//
// speech.pcm: 2.1 to 5.1 seconds of raw 16 kHz mono signed 16-bit little-endian
// audio that you are allowed to use, for example generated speech. Requests use
// the production handshake, and mismatched ones must be refused. Recognised
// words are printed only as a length: this measures time, not accuracy.
import { chromium } from '@playwright/test';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildId, sourceId } from './lib/build-id.mjs';
import { builtEngine, isModelManifest, textModel } from './lib/build-variant.mjs';
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const dist = resolve('dist');
const [pcmPath] = process.argv.slice(2);
const outPath = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
if (!pcmPath || pcmPath.startsWith('--')) throw Error('Expected a raw 16 kHz 16-bit mono PCM file');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const repeat = process.argv.includes('--repeat') ? Number(process.argv[process.argv.indexOf('--repeat') + 1]) : 2;
const sound = await readFile(pcmPath);
if (sound.length % 2 || sound.length < 64_002 || sound.length > 165_000)
  throw Error(`Expected 2.1 to 5.1 seconds of 16-bit PCM, got ${sound.length} bytes`);
const manifest = await json('dist/manifest.json');
if (!isModelManifest(manifest)) throw Error('dist/ is the rules build, which has no media or model code');
// The build itself says which text engine it carries; each checks its own model version.
const engine = builtEngine(dist);
const build = buildId(manifest.version, true, sourceId(undefined, engine));
const revisions = {
  media: (await json('scripts/whisper-assets.json')).revision,
  input: textModel(engine).revision,
};
const report = { build, engine, revisions, chrome: '', cpu: cpus()[0]?.model, audioSeconds: sound.length / 32000, rejected: {}, stages: [] };
const profile = await mkdtemp(join(tmpdir(), 'doomscroll-media-'));
const browser = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  args: ['--disable-extensions-except=' + dist, '--load-extension=' + dist],
});
try {
  const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker'));
  const page = await browser.newPage();
  await page.goto(new URL('src/options/index.html', worker.url()).href);
  await page.waitForSelector('text=Record the reels I watch');
  const frame = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 720;
    const c = canvas.getContext('2d');
    c.fillStyle = 'white';
    c.fillRect(0, 0, 640, 720);
    c.fillStyle = 'black';
    c.font = 'bold 44px Arial';
    c.fillText('Cooking a tasty meal', 40, 340);
    return canvas.toDataURL('image/jpeg');
  });
  const pcm = sound.toString('base64');
  await worker.evaluate(() =>
    chrome.offscreen.createDocument({
      url: 'src/model/index.html',
      reasons: ['WORKERS'],
      justification: 'Controlled local inference benchmark',
    }),
  );
  const stats = () => {
    const rows = execFileSync('ps', ['-axo', 'pid=,rss=,time=,command='], {
      encoding: 'utf8',
      maxBuffer: 16000000,
    })
      .split('\n')
      .filter((l) => l.includes('--user-data-dir=' + profile));
    let rss = 0,
      cpu = 0;
    for (const line of rows) {
      const [, mem, t] = line.trim().split(/\s+/);
      rss += Number(mem);
      cpu += t.split(':').reduce((a, b) => 60 * a + Number(b), 0);
    }
    return { processes: rows.length, rssMiB: Math.round(rss / 1024), ...footprint(rows), cpu };
  };
  // Resident memory misses what macOS has compressed, so also ask it for the
  // footprint. `peak` is the highest each process has reached so far, added up.
  function footprint(rows) {
    if (process.platform !== 'darwin') return {};
    const text = execFileSync('footprint', ['--noCategories', '-f', 'bytes', ...rows.map((l) => l.trim().split(/\s+/)[0])], { encoding: 'utf8' });
    const sum = (name) => Math.round([...text.matchAll(new RegExp(`${name}: (\\d+)`, 'g'))].reduce((n, m) => n + Number(m[1]), 0) / 1048576);
    return { footprintMiB: sum('phys_footprint'), peakMiB: sum('phys_footprint_peak') };
  }
  report.chrome = browser.browser()?.version() ?? (await page.evaluate(() => navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1]));
  const request = (message) =>
    worker.evaluate((m) => chrome.runtime.sendMessage({ target: 'doomscroll-model', ...m }), message);
  const envelope = (data) => ({
    build,
    revision: revisions['media' in data ? 'media' : 'input'],
    requestId: crypto.randomUUID(),
    ...data,
  });
  const text = { input: { captionText: 'Cooking a tasty meal', hashtags: [], audioName: null } };
  for (const [name, change] of Object.entries({
    'wrong build': { build: build.replace(/.$/, (c) => (c === '0' ? '1' : '0')) },
    'wrong revision': { revision: 'other' },
    'no request ID': { requestId: undefined },
    'invalid sample': { input: undefined, media: { audio: 'sampled', pcm: 'AA==' }, revision: revisions.media },
  })) {
    const reply = await request({ ...envelope(text), ...change });
    if (reply?.ok !== false) throw Error(`A request with ${name} was not refused`);
    report.rejected[name] = reply.error;
  }
  report.base = stats();
  console.log('refused', report.rejected);
  console.log('base', report.base);
  const stages = {
    ocr: { media: { frame, audio: 'unavailable' } },
    speech: { media: { pcm, audio: 'sampled' } },
    text,
  };
  if (only && !stages[only]) throw Error('--only must be one of: ' + Object.keys(stages).join(', '));
  for (const [name, data] of Object.entries(stages).filter(([name]) => !only || name === only)) {
    for (let i = 0; i < repeat; i++) {
      const before = stats();
      const start = performance.now();
      const sent = envelope(data);
      const result = request(sent);
      const ping = await page.evaluate(
        () =>
          new Promise((done) => {
            let max = 0,
              t = performance.now(),
              n = 0;
            const timer = setInterval(() => {
              const now = performance.now();
              max = Math.max(max, now - t);
              t = now;
              if (++n >= 12) {
                clearInterval(timer);
                done(max);
              }
            }, 10);
          }),
      );
      const reply = await result;
      if (!reply?.ok) throw Error(`${name}: ${reply?.error ?? 'no response'}`);
      if (reply.build !== build || reply.revision !== sent.revision || reply.requestId !== sent.requestId)
        throw Error(`${name}: reply does not match its request`);
      const ms = Math.round(performance.now() - start),
        after = stats();
      const row = {
        stage: name,
        run: i ? 'warm' : 'cold',
        ms,
        cpuSeconds: +(after.cpu - before.cpu).toFixed(2),
        rssMiB: after.rssMiB,
        footprintMiB: after.footprintMiB,
        peakMiB: after.peakMiB,
        maxTickMs: Math.round(ping),
        status: reply.data.report ?? reply.data.category,
        characters: (reply.data.ocr ?? '').length + (reply.data.speech ?? '').length,
      };
      report.stages.push(row);
      console.log(row);
    }
  }
  // Deliberately generate a burst through the extension router. No raw media
  // passes the settings-page caller boundary. Use distinct synthetic topics.
  const burst = () => page.evaluate(async () => {
    const send = async (type, payload) => {
      const response = await chrome.runtime.sendMessage({ type, payload });
      if (!response?.ok) throw Error(response?.error ?? 'queue failed');
      return response.data;
    };
    const rows = [];
    for (const classificationMode of ['local-rules', 'local-ml']) {
      await send('UPDATE_SETTINGS', { trackingEnabled: true, classificationMode });
      const now = Date.now();
      const times = await Promise.all(
        ['cooking recipe', 'gym workout', 'football sports', 'movie trailer'].map(
          async (captionText, i) => {
            const start = performance.now();
            await send('REEL_VIEW_LOGGED', {
              id: classificationMode + i,
              sessionId: 'bench',
              reelShortcode: 'BENCHCODE0' + i,
              startedAt: now - 5000 + i * 1000,
              endedAt: now - 4000 + i * 1000,
              watchDurationMs: 1000,
              captionText,
              hashtags: [],
              audioName: null,
              authorHandle: null,
            });
            return Math.round(performance.now() - start);
          },
        ),
      );
      const all = await new Promise((ok, fail) => {
        const db = indexedDB.open('doomscroll');
        db.onsuccess = () => {
          const tx = db.result.transaction('reelEvents');
          const read = tx.objectStore('reelEvents').getAll();
          read.onsuccess = () => ok(read.result);
          read.onerror = () => fail(read.error);
          tx.oncomplete = () => db.result.close();
        };
        db.onerror = () => fail(db.error);
      });
      const saved = all.filter((r) => r.id.startsWith(classificationMode));
      rows.push({
        classificationMode,
        times,
        categories: saved.map((r) => [r.id, r.category]),
        bytes: new TextEncoder().encode(JSON.stringify(saved)).length,
      });
    }
    return rows;
  });
  if (!only) {
    report.burst = await burst();
    console.log(JSON.stringify(report.burst));
  }
  if (outPath) await writeFile(outPath, JSON.stringify(report, null, 2) + '\n');
} finally {
  await browser.close();
  await rm(profile, { recursive: true, force: true });
}
