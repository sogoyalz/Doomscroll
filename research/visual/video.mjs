// Decoding clips, and saving results.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { CLIP } from './choices.mjs';

/** All frames of a clip as RGBA pixels. */
export function framesOf(file) {
  const size = CLIP.width * CLIP.height * 4;
  return new Promise((ok, bad) => {
    const run = spawn('ffmpeg', ['-loglevel', 'error', '-threads', '1', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
    run.once('error', bad);
    const parts = [];
    run.stdout.on('data', (d) => parts.push(d));
    run.on('close', (code) => {
      if (code) return bad(new Error(`ffmpeg ${code}`));
      const all = Buffer.concat(parts);
      const count = CLIP.seconds * CLIP.fps;
      if (all.length !== size * count) return bad(new Error(`${file}: expected ${count} complete frames`));
      ok(Array.from({ length: count }, (_, n) => new Uint8ClampedArray(all.buffer, all.byteOffset + n * size, size)));
    });
  });
}

/** Every clip of a set, three at a time so that memory stays small. */
export async function loadClips(set, work) {
  const clips = JSON.parse(readFileSync(`.dev/visual/clips/${set}.json`, 'utf8'));
  let next = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < clips.length) { const clip = clips[next++]; await work(clip, `.dev/visual/clips/${clip.id}.webm`); }
  }));
}

export function report(result) {
  const at = process.argv.indexOf('--json');
  if (at > 0) writeFileSync(process.argv[at + 1], JSON.stringify(result, null, 1) + '\n');
}
