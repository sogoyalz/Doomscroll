// Draws the made-up clips and encodes them, so frames carry real compression.
//
//   node research/visual/make-clips.mjs train|test|second
//
// Needs ffmpeg and the pictures from fetch-pictures.mjs. Writes .dev/visual/clips.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CLIP, SEEDS } from './choices.mjs';
import { paint, planClips } from './clips.mjs';

const set = process.argv[2];
if (!SEEDS[set]) throw new Error('Say train, test or second');
const pictures = JSON.parse(readFileSync(new URL('./pictures.json', import.meta.url), 'utf8')).filter((p) => p.background === set);
const { width: W, height: H, fps, seconds, bitrate } = CLIP;
const clips = SEEDS[set].flatMap((seed) => planClips(set, seed, pictures.map((p) => p.file)));
mkdirSync('.dev/visual/clips', { recursive: true });

const browser = await chromium.launch({ channel: 'chromium', headless: true });
let next = 0;
try {
  await Promise.all(Array.from({ length: 3 }, async () => {
    const page = await browser.newPage();
    await page.evaluate(async ({ files, code, W, H }) => {
      window.photos = {};
      for (const [name, url] of files) { const i = new Image(); i.src = url; await i.decode(); window.photos[name] = i; }
      window.paint = (0, eval)(`(${code})`);
      const c = document.createElement('canvas'); c.width = W; c.height = H; window.x = c.getContext('2d', { willReadFrequently: true });
    }, { files: pictures.map((p) => [p.file, `data:image/jpeg;base64,${readFileSync(`.dev/visual/pictures/${p.file}`).toString('base64')}`]), code: paint.toString(), W, H });
    while (next < clips.length) {
      const clip = clips[next++];
      const ffmpeg = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', '-', '-c:v', 'libvpx', '-b:v', bitrate, '-deadline', 'realtime', '-cpu-used', '6', '-threads', '2', `.dev/visual/clips/${clip.id}.webm`], { stdio: ['pipe', 'inherit', 'inherit'] });
      const done = new Promise((ok, bad) => ffmpeg.on('close', (code) => (code ? bad(new Error(`ffmpeg ${code}`)) : ok())));
      const times = Array.from({ length: seconds * fps }, (_, n) => (n * 1000) / fps);
      for (let i = 0; i < times.length; i += 20) {
        const frames = await page.evaluate(({ clip, times, W, H }) => times.map((t) => { window.paint(window.x, clip, t, window.photos, W, H); return window.x.canvas.toDataURL('image/jpeg', 0.95).slice(23); }), { clip, times: times.slice(i, i + 20), W, H });
        for (const f of frames) ffmpeg.stdin.write(Buffer.from(f, 'base64'));
      }
      ffmpeg.stdin.end(); await done;
    }
  }));
} finally { await browser.close(); }
writeFileSync(`.dev/visual/clips/${set}.json`, JSON.stringify(clips));
console.log(`${clips.length} ${set} clips`);
