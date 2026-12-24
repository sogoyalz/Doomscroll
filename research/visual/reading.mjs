// Experiment 3: preparing a frame before the existing recognizer reads it.
//
//   node research/visual/reading.mjs train|test|second [--ways "today;larger"] [--json out.json]
//
// Reads frames taken out of the encoded clips, and plain photographs without
// lettering, with the recognizer and data files the experimental build uses.
// Every read is also kept in .dev/visual/reads for the region experiment.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { CLIP } from './choices.mjs';
import { strength } from './clips.mjs';
import { alike, clean, edits, isInterface } from './lines.mjs';
import { confidentText, keepNearWhite, shipped, withReaders } from './ocr.mjs';
import { findRegions, halfGray } from './regions.mjs';
import { framesOf, loadClips, report } from './video.mjs';

const { width: W, height: H, fps } = CLIP;
const raw = (data, width = W, height = H, channels = 4) => sharp(Buffer.from(data.buffer, data.byteOffset, data.length), { raw: { width, height, channels } });

/** One frame in the middle of every text, and two of every clip without any. */
export function moments(clip) {
  const mids = clip.texts.filter((t) => t.role !== 'interface' && t.role !== 'static').map((t) => (t.from + Math.min(t.to, CLIP.seconds * 1000)) / 2);
  return (mids.length ? mids : [2500, 7500]).map((t) => Math.round((t * fps) / 1000));
}

export async function samples(set) {
  const out = [];
  await loadClips(set, async (clip, file) => {
    const wanted = moments(clip), frames = await framesOf(file);
    for (const n of wanted) {
      const shown = clip.texts.filter((t) => strength(t, (n * 1000) / fps) >= 0.9);
      out.push({ id: `${clip.id}@${n}`, language: clip.language, kind: clip.kind, shown, pixels: Uint8ClampedArray.from(frames[n]) });
    }
  });
  const photos = JSON.parse(readFileSync(new URL('./pictures.json', import.meta.url), 'utf8')).filter((p) => !p.lettering && p.half === set);
  for (const p of photos) {
    const { data } = await sharp(`.dev/visual/pictures/${p.file}`).resize(W, H, { fit: 'cover' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    out.push({ id: p.file, language: 'none', kind: 'photo', shown: [], pixels: new Uint8ClampedArray(data) });
  }
  return out;
}

const jpeg = (pixels) => raw(pixels).jpeg({ quality: 87 }).toBuffer();
const nearWhite = (pixels) => { const copy = Uint8ClampedArray.from(pixels); keepNearWhite(copy); return raw(copy).png().toBuffer(); };

/**
 * The text regions, enlarged and stacked in one picture, or null. `ink` also
 * turns light letters into black on white. `strips` says where each came from.
 */
export async function stack(pixels, { ink, most = 6, pad = 10, yellow = false } = {}) {
  const boxes = findRegions(halfGray(pixels, W, H)).slice(0, most).sort((a, b) => a.y - b.y);
  if (!boxes.length) return null;
  const strips = [];
  for (const b of boxes) {
    const left = Math.max(0, b.x - pad), top = Math.max(0, b.y - pad);
    const width = Math.min(W, b.x + b.w + pad) - left, height = Math.min(H, b.y + b.h + pad) - top;
    const gray = new Uint8Array(width * height), count = new Uint32Array(256);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const p = ((top + y) * W + left + x) * 4;
      // The stronger of red and green is full for yellow letters as well as white ones.
      count[(gray[y * width + x] = yellow ? Math.max(pixels[p], pixels[p + 1]) : (pixels[p] * 3 + pixels[p + 1] * 6 + pixels[p + 2]) / 10)]++;
    }
    if (ink) {
      let high = 255, sum = 0;
      while (sum + count[high] < gray.length * 0.02) sum += count[high--];
      const light = count.slice(Math.max(0, high - 30)).reduce((a, n) => a + n, 0) / gray.length;
      // Mostly light: dark words on a light box, already readable. Otherwise keep only the lightest letters.
      if (light < 0.5) for (let i = 0; i < gray.length; i++) gray[i] = 255 - Math.max(0, Math.min(255, ((gray[i] - (high - 70)) * 255) / 50));
    }
    const zoom = b.h <= 48 ? 2 : 1.5;
    strips.push(await raw(gray, width, height, 1).resize(Math.round(width * zoom), Math.round(height * zoom), { kernel: 'cubic' }).toColourspace('b-w').png().toBuffer({ resolveWithObject: true }));
  }
  const width = Math.max(...strips.map((s) => s.info.width)) + 40;
  let top = 20;
  const parts = strips.map((s) => { const at = { input: s.data, left: 20, top }; top += s.info.height + 24; return at; });
  const image = await sharp({ create: { width, height: top, channels: 3, background: 'white' } }).composite(parts).png().toBuffer();
  return { image, strips: boxes.map((b, i) => ({ y: (b.y + b.h / 2) / H, from: parts[i].top - 12, to: parts[i].top + strips[i].info.height + 12 })) };
}

const regionsOnly = (ink, mode = '6', more = {}, bar = 'blocks') => async (read, pixels) => { const found = await stack(pixels, { ink, ...more }); return found ? confidentText(await read(found.image, mode), bar) : ''; };
const asToday = async (read, pixels) => shipped(read, await jpeg(pixels), () => nearWhite(pixels));
export const WAYS = {
  today: asToday,
  larger: async (read, pixels) => shipped(read, await raw(pixels).resize(W * 2).png().toBuffer(), async () => sharp(await nearWhite(pixels)).resize(W * 2).png().toBuffer()),
  contrast: async (read, pixels) => shipped(read, await raw(pixels).removeAlpha().greyscale().normalise().sharpen({ sigma: 1.2 }).png().toBuffer(), () => nearWhite(pixels)),
  regions: regionsOnly(false),
  'regions, ink': regionsOnly(true),
  'regions, ink, mode 11': regionsOnly(true, '11'),
  // The way of the first test. A frame without a region is not read at all.
  'first test': regionsOnly(true, '11', { yellow: true }),
  // The same with the bar the extension uses for scattered words.
  chosen: regionsOnly(true, '11', { yellow: true }, 'scattered'),
  'chosen, then today if empty': async (read, pixels) => (await WAYS.chosen(read, pixels)) || (findRegions(halfGray(pixels, W, H)).length ? asToday(read, pixels) : ''),
};

/** Letters wrong per letter shown, against the best-fitting stretch of what was read. Never above 1. */
const errors = (shown, read) => { const s = clean(shown); return Math.min([...s].length, edits(s, clean(read), true)); };

export function score(rows) {
  const by = {};
  for (const { language, kind, shown, text, ms } of rows) {
    const real = shown.filter((t) => t.role !== 'interface');
    const said = clean(text).split(' ').filter((w) => [...w].length > 1 && !isInterface(w));
    const known = shown.flatMap((t) => clean(t.text).split(' '));
    const invented = said.filter((w) => !known.some((k) => alike(k, w) >= 0.6)).length;
    for (const key of [language, `kind ${kind}`, 'all']) {
      const row = (by[key] ??= { frames: 0, letters: 0, wrong: 0, invented: 0, times: [] });
      row.frames++; row.invented += invented; row.times.push(ms);
      for (const t of real) { row.letters += [...clean(t.text)].length; row.wrong += errors(t.text, text); }
    }
  }
  return Object.fromEntries(Object.entries(by).map(([k, r]) => { r.times.sort((a, b) => a - b); return [k, { frames: r.frames, errorPct: r.letters ? +((100 * r.wrong) / r.letters).toFixed(1) : null, inventedWords: r.invented, medianMs: Math.round(r.times[r.times.length >> 1]), totalMs: Math.round(r.times.reduce((a, n) => a + n, 0)) }]; }));
}

if (process.argv[1].endsWith('/reading.mjs')) {
  const flag = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
  const set = process.argv[2], only = flag('--ways')?.split(';') ?? Object.keys(WAYS);
  const all = await samples(set), table = {}, reads = [];
  // Ways take turns on every frame, so a busy moment on the computer touches all of them.
  const jobs = all.flatMap((sample) => only.map((way) => ({ sample, way })));
  await withReaders(jobs, async (read, job) => {
    const from = performance.now();
    const text = await WAYS[job.way](read, job.sample.pixels);
    const { id, language, kind, shown } = job.sample;
    reads.push({ way: job.way, id, language, kind, shown, text, ms: performance.now() - from });
  });
  for (const way of only) table[way] = score(reads.filter((r) => r.way === way));
  for (const key of ['en', 'hi', 'hinglish', 'none', 'all']) { console.log(key); console.table(Object.fromEntries(only.map((way) => [way, table[way][key]]))); }
  mkdirSync('.dev/visual/reads', { recursive: true });
  writeFileSync(`.dev/visual/reads/${set}.json`, JSON.stringify(reads));
  report({ experiment: 'reading', set, table });
}
