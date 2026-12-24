// What one look costs inside Chromium, on a playing-size video frame.
//
//   node research/visual/look-speed.mjs [--json out.json]
//
// Alternates today's lettering score with the new look on the same frames.
// Copying the frame out of the video is timed apart, because both need it.
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { readdirSync, readFileSync } from 'node:fs';
import { CLIP } from './choices.mjs';
import { report } from './video.mjs';

const bundle = async (entry, globalName) => (await build({ entryPoints: [entry], bundle: true, format: 'iife', globalName, write: false })).outputFiles[0].text;
const clips = readdirSync('.dev/visual/clips').filter((f) => f.startsWith('test-') && f.endsWith('.webm')).filter((_, i) => i % 6 === 0);
const browser = await chromium.launch({ channel: 'chromium', headless: true });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: await bundle('src/content/frame-text.ts', 'Today') });
  await page.addScriptTag({ content: await bundle('research/visual/select.mjs', 'Lab') });
  const times = { copy: [], today: [], look: [] };
  for (const file of clips) {
    const part = await page.evaluate(async ({ url, W, H }) => {
      const v = document.createElement('video'); v.muted = true; v.src = url;
      await new Promise((ok, bad) => { v.onloadeddata = ok; v.onerror = bad; });
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d', { willReadFrequently: true }), out = { copy: [], today: [], look: [] };
      for (let i = 0; i < 20; i++) {
        await new Promise((ok) => { v.onseeked = ok; v.currentTime = 0.3 + i * 0.45; });
        const t0 = performance.now(); x.drawImage(v, 0, 0, W, H); const { data } = x.getImageData(0, 0, W, H);
        out.copy.push(performance.now() - t0);
        for (const way of i % 2 ? ['today', 'look'] : ['look', 'today']) {
          const t = performance.now();
          if (way === 'today') globalThis.Today.textScore(data, W, H); else globalThis.Lab.lookAt(data, W, H);
          out[way].push(performance.now() - t);
        }
      }
      return out;
    }, { url: `data:video/webm;base64,${readFileSync(`.dev/visual/clips/${file}`).toString('base64')}`, W: CLIP.width, H: CLIP.height });
    for (const k of Object.keys(times)) times[k].push(...part[k]);
  }
  const table = Object.fromEntries(Object.entries(times).map(([k, t]) => { t.sort((a, b) => a - b); const at = (q) => +t[Math.floor(t.length * q)].toFixed(1); return [k, { looks: t.length, medianMs: at(0.5), p95Ms: at(0.95) }]; }));
  console.table(table);
  report({ experiment: 'look-speed', browser: browser.version(), table });
} finally { await browser.close(); }
