// Run after the experimental build. Use only locally generated PCM.
import { chromium } from '@playwright/test';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
const dist = resolve('dist');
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
  const pcm = (await readFile(process.argv[2])).toString('base64');
  await worker.evaluate(() =>
    chrome.offscreen.createDocument({
      url: 'src/model/index.html',
      reasons: ['WORKERS'],
      justification: 'Controlled local inference benchmark',
    }),
  );
  const stats = () => {
    const rows = execFileSync('ps', ['-axo', 'rss=,time=,command='], {
      encoding: 'utf8',
      maxBuffer: 16000000,
    })
      .split('\n')
      .filter((l) => l.includes('--user-data-dir=' + profile));
    let rss = 0,
      cpu = 0;
    for (const line of rows) {
      const [mem, t] = line.trim().split(/\s+/);
      rss += Number(mem);
      cpu += t.split(':').reduce((a, b) => 60 * a + Number(b), 0);
    }
    return { processes: rows.length, rssMiB: Math.round(rss / 1024), cpu };
  };
  console.log('base', stats());
  const stages = {
    ocr: { media: { frame, audio: 'unavailable' } },
    speech: { media: { pcm, audio: 'sampled' } },
    nli: { input: { captionText: 'Cooking a tasty meal', hashtags: [], audioName: null } },
  };
  for (const [name, data] of Object.entries(stages)) {
    for (let i = 0; i < 2; i++) {
      const before = stats();
      const start = performance.now();
      const result = worker.evaluate(
        (d) => chrome.runtime.sendMessage({ target: 'doomscroll-model', ...d }),
        data,
      );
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
      if (!reply?.ok) throw Error(reply?.error ?? 'no response');
      const ms = Math.round(performance.now() - start),
        after = stats();
      console.log(name, i, {
        ms,
        cpuSeconds: +(after.cpu - before.cpu).toFixed(2),
        rssMiB: after.rssMiB,
        maxTickMs: Math.round(ping),
        status: reply.data.report ?? reply.data.category,
      });
    }
  }
  // Deliberately generate a burst through the extension router. No raw media
  // passes the settings-page caller boundary. Use distinct synthetic topics.
  const result = await page.evaluate(async () => {
    const send = async (type, payload) => {
      const response = await chrome.runtime.sendMessage({ type, payload });
      if (!response?.ok) throw Error(response?.error ?? 'queue failed');
      return response.data;
    };
    const rows = [];
    for (const classificationMode of ['local-rules', 'local-ml']) {
      await send('UPDATE_SETTINGS', { classificationMode });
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
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
  await rm(profile, { recursive: true, force: true });
}
