// How well on-screen words are read from drawn frames (roadmap B16, prototype).
//
//   node scripts/bench-reading.mjs [--seed 20261229] [--ways before,shipped] [--json out.json]
//
// Draws made-up frames in Chromium, saves them exactly as the extension does,
// and reads them with the same recognizer, data files and word filter
// (src/shared/reading.ts). Compares three ways:
//
//   before     one search for scattered words, as shipped until 23 December 2026
//   nearWhite  the same search with only near-white pixels kept
//   blocks     whole blocks first, scattered words only if that finds nothing
//   shipped    as `blocks`, with only near-white pixels kept for the second look
//
// The rule was written before the first run: change the way of reading only if,
// on two unseen seeds, it finds at least 5 points more of the words in English
// and in Hindi, and adds no more words on frames that have none.
// Seed 20261224 was used to look for a better way. nearWhite and blocks each
// failed on 20261225 and 20261226. With one bar of 65 for both looks the shipped
// way failed the last part on 20261228, so the second look now needs 80. That was
// judged on 20261229 and 20261230.
//
// Drawn frames are cleaner than real Reels. This compares ways of reading; it
// is not the accuracy anyone would see on Instagram.
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createWorker, OEM } from 'tesseract.js';
import { flagsOf } from './lib/prediction-run.mjs';
import { loadModule } from './lib/sheet.mjs';

const flag = flagsOf(process.argv.slice(2));
const seed = Number(flag('--seed', 20261229));
const { confidentText, keepNearWhite, PAGE_MODE, readFrame } = await loadModule('src/shared/reading.ts');

const browser = await chromium.launch({ channel: 'chromium', headless: true });
let frames;
try {
  const page = await browser.newPage();
  frames = await page.evaluate(([start, keep]) => {
    const keepNearWhite = (0, eval)(`(${keep})`);
    const W = 540, H = 960;
    let s = start;
    const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32);
    const lines = {
      en: ['Cooking a tasty meal', 'Five exam tips for you', 'My cat hates Mondays', 'Easy morning workout', 'Cheap weekend trip ideas', 'How to save money'],
      hi: ['घर का स्वादिष्ट खाना', 'दोस्तों के साथ यात्रा', 'परीक्षा की तैयारी कैसे करें', 'आज का आसान व्यायाम', 'पैसे कैसे बचाएं', 'मेरी प्यारी बिल्ली'],
      hinglish: ['ghar ka khana', 'exam ki taiyari kaise kare', 'dosto ke saath trip', 'aaj ka workout', 'paise kaise bachaye', 'meri pyari billi'],
    };
    const canvas = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
    const backgrounds = {
      plain: (x) => { x.fillStyle = `hsl(${r() * 360} 40% ${15 + r() * 35}%)`; x.fillRect(0, 0, W, H); },
      shapes: (x) => { backgrounds.plain(x); for (let i = 0; i < 40; i++) { x.fillStyle = `hsl(${r() * 360} 60% ${r() * 100}%)`; x.beginPath(); x.arc(r() * W, r() * H, 10 + r() * 90, 0, 7); x.fill(); } },
      texture: (x) => { backgrounds.plain(x); for (let i = 0; i < 6000; i++) { x.fillStyle = `hsl(100 40% ${r() * 100}%)`; x.fillRect(r() * W, r() * H, 3 + r() * 9, 3 + r() * 9); } },
    };
    const styles = {
      outlined: (x, text, size, y) => { x.lineWidth = size / 6; x.strokeStyle = 'black'; x.fillStyle = 'white'; x.strokeText(text, 24, y); x.fillText(text, 24, y); },
      boxed: (x, text, size, y) => { x.fillStyle = 'white'; x.fillRect(14, y - size, x.measureText(text).width + 20, size * 1.4); x.fillStyle = 'black'; x.fillText(text, 24, y); },
    };
    /** Black where the frame is near white, white elsewhere. */
    const nearWhite = (from) => {
      const c = canvas(); const x = c.getContext('2d'); x.drawImage(from, 0, 0);
      const d = x.getImageData(0, 0, W, H);
      keepNearWhite(d.data);
      x.putImageData(d, 0, 0); return c;
    };
    const out = [];
    const add = (c, about) => out.push({ ...about, asIs: c.toDataURL('image/jpeg', 0.87), nearWhite: nearWhite(c).toDataURL('image/png') });
    for (const [background, paint] of Object.entries(backgrounds)) {
      for (const [language, texts] of Object.entries(lines)) for (const [style, write] of Object.entries(styles)) for (const text of texts.slice(0, 4)) {
        const c = canvas(); const x = c.getContext('2d'); paint(x);
        let size = 30 + r() * 22; x.font = `bold ${size}px sans-serif`;
        const wide = x.measureText(text).width; if (wide > W - 48) { size *= (W - 48) / wide; x.font = `bold ${size}px sans-serif`; }
        write(x, text, size, 120 + r() * (H - 240));
        add(c, { background, language, style, text });
      }
      for (let i = 0; i < 6; i++) { const c = canvas(); paint(c.getContext('2d')); add(c, { background, language: 'none', style: 'none', text: '' }); }
    }
    return out;
  }, [seed, keepNearWhite.toString()]);
} finally {
  await browser.close();
}

const root = resolve('public/runtime');
const scattered = async (recognize) => confidentText(await recognize('scattered'), 'blocks'); // the old bar
const WAYS = {
  before: { second: 'asIs', read: scattered },
  nearWhite: { second: 'nearWhite', read: scattered },
  blocks: { second: 'asIs', read: readFrame },
  shipped: { second: 'nearWhite', read: readFrame },
};
const only = flag('--ways')?.split(',');
if (only) for (const way of Object.keys(WAYS)) if (!only.includes(way)) delete WAYS[way];
const jobs = frames.flatMap((f) => Object.keys(WAYS).map((way) => ({ f, way })));
let next = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  const reader = await createWorker(['eng', 'hin'], OEM.LSTM_ONLY, { langPath: root, cacheMethod: 'none' });
  while (next < jobs.length) {
    const job = jobs[next++];
    const { second, read } = WAYS[job.way];
    const started = performance.now();
    job.read = await read(async (look) => {
      await reader.setParameters({ tessedit_pageseg_mode: PAGE_MODE[look] });
      const image = job.f[look === 'blocks' ? 'asIs' : second];
      return (await reader.recognize(Buffer.from(image.split(',')[1], 'base64'), {}, { text: true, blocks: true })).data;
    });
    job.ms = performance.now() - started;
  }
  await reader.terminate();
}));

const words = (t) => t.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}]{2,}/gu) ?? [];
const report = { seed, frames: frames.length };
for (const way of Object.keys(WAYS)) {
  const rows = {};
  for (const { f, read, way: w } of jobs) {
    if (w !== way) continue;
    const said = words(read);
    for (const key of [f.language, `${f.language}/${f.background}/${f.style}`]) {
      const row = (rows[key] ??= { frames: 0, words: 0, found: 0, extra: 0 });
      const real = words(f.text);
      row.frames++; row.words += real.length;
      row.found += real.filter((x) => said.includes(x)).length;
      row.extra += said.filter((x) => !real.includes(x)).length;
    }
  }
  report[way] = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, `${v.found}/${v.words} found, ${v.extra} extra, ${v.frames} frames`]));
}
report.readMs = Object.fromEntries(Object.keys(WAYS).map((way) => {
  const times = jobs.filter((j) => j.way === way).map((j) => j.ms).sort((a, b) => a - b);
  return [way, { median: Math.round(times[times.length >> 1]), p95: Math.round(times[Math.floor(times.length * 0.95)]) }];
}));
console.log(JSON.stringify(report, null, 1));
const at = flag('--json');
if (at) writeFileSync(at, JSON.stringify(report, null, 2) + '\n');
