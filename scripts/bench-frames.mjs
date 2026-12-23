// Which frame is kept for reading on-screen text (roadmap B16, prototype).
//
//   node scripts/bench-frames.mjs [--json out.json]
//
// Draws made-up scenes in Chromium, each with words that appear at a known
// time, and compares two rules on the same pictures: always the first frame
// (the earlier behaviour) and the frame with the most lettering. It counts how
// often the kept frame shows the words, and times one look. It does not read
// the words, and drawn scenes are not real Reels: this checks the choice, not
// recognition accuracy.
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';

const { outputFiles } = await build({ entryPoints: ['src/content/frame-text.ts'], bundle: true, format: 'iife', globalName: 'F', write: false });
const browser = await chromium.launch({ channel: 'chromium', headless: true });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles[0].text });
  const report = await page.evaluate(() => {
    const W = 540, H = 960, TIMES = [450, 1800, 3600];
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true });
    let seed = 20261223;
    const r = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
    const scenes = {
      plain: () => { x.fillStyle = `hsl(${r() * 360} 40% ${20 + r() * 60}%)`; x.fillRect(0, 0, W, H); },
      gradient: () => { const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, `hsl(${r() * 360} 60% 30%)`); g.addColorStop(1, `hsl(${r() * 360} 60% 75%)`); x.fillStyle = g; x.fillRect(0, 0, W, H); },
      shapes: () => { scenes.gradient(); for (let i = 0; i < 40; i++) { x.fillStyle = `hsl(${r() * 360} 60% ${r() * 100}%)`; x.beginPath(); x.arc(r() * W, r() * H, 10 + r() * 90, 0, 7); x.fill(); } },
      // The hard case: fine detail that is not text, such as leaves or a crowd.
      texture: () => { scenes.gradient(); for (let i = 0; i < 6000; i++) { x.fillStyle = `hsl(100 40% ${r() * 100}%)`; x.fillRect(r() * W, r() * H, 3 + r() * 9, 3 + r() * 9); } },
      // Harder still: the amount of fine detail changes from one look to the next.
      changing: () => { scenes.gradient(); const many = 500 + r() * 12000; for (let i = 0; i < many; i++) { x.fillStyle = `hsl(100 40% ${r() * 100}%)`; x.fillRect(r() * W, r() * H, 2 + r() * 6, 2 + r() * 6); } },
    };
    const lines = ['Cooking a tasty meal', 'दोस्तों के साथ यात्रा', 'wait till the end', 'ghar ka khana', 'Exam tips for you'];
    const write = () => {
      const size = 26 + r() * 30, y = 120 + r() * (H - 240);
      x.font = `bold ${size}px sans-serif`; x.lineWidth = size / 7; x.strokeStyle = 'black'; x.fillStyle = 'white';
      const text = lines[Math.floor(r() * lines.length)];
      x.strokeText(text, 30, y); x.fillText(text, 30, y);
    };
    const out = {}; const ms = [];
    for (const [name, paint] of Object.entries(scenes)) {
      const row = { scenes: 0, first: 0, chosen: 0, lostGoodFirst: 0 };
      for (let n = 0; n < 60; n++) {
        const from = [0, 1000, 2500][n % 3], until = n % 2 ? from + 1500 : Infinity;
        const shows = TIMES.map((t) => t >= from && t < until);
        if (!shows.some(Boolean)) continue;
        let kept = null, pick = 0;
        shows.forEach((on, i) => {
          paint(); if (on) write();
          const t = performance.now();
          const score = globalThis.F.textScore(x.getImageData(0, 0, W, H).data, W, H);
          ms.push(performance.now() - t);
          if (globalThis.F.isBetterFrame(score, kept)) { kept = score; pick = i; }
        });
        row.scenes++; row.first += shows[0]; row.chosen += shows[pick];
        if (shows[0] && !shows[pick]) row.lostGoodFirst++;
      }
      out[name] = row;
    }
    ms.sort((a, b) => a - b);
    return { framesWithWords: out, lookMs: { median: +ms[ms.length >> 1].toFixed(1), p95: +ms[Math.floor(ms.length * 0.95)].toFixed(1) } };
  });
  console.log(JSON.stringify(report, null, 1));
  const at = process.argv.indexOf('--json');
  if (at > 0) writeFileSync(process.argv[at + 1], JSON.stringify(report, null, 2) + '\n');
} finally {
  await browser.close();
}
