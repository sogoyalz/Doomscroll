// Experiment 3b and the sum of all parts: words from several frames of a clip.
//
//   node research/visual/whole.mjs train|test|second [--json out.json]
//
// `lines`: five frames of every clip are read, then repeated lines are joined,
// app buttons dropped and subtitles told from static text.
// `whole`: today's one frame and reading, against up to three chosen frames,
// skipping frames without a text region, and the chosen reading.
import { BUDGETS, CLIP, SAME_TEXT } from './choices.mjs';
import { strength } from './clips.mjs';
import { ways } from './frames.mjs';
import { alike, clean, isInterface, joinLines } from './lines.mjs';
import { withReaders } from './ocr.mjs';
import { stack, WAYS } from './reading.mjs';
import { framesOf, loadClips, report } from './video.mjs';

const set = process.argv[2], { fps } = CLIP, SURE = 80;

/** The lines read from one frame, each with its height on the screen. */
async function readLines(read, pixels, frame) {
  const found = await stack(pixels, { ink: true, yellow: true });
  if (!found) return [];
  const words = ((await read(found.image, '11')).blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))).filter((w) => w.confidence >= SURE && /[\p{L}\p{N}]/u.test(w.text));
  return found.strips.flatMap(({ y, from, to }) => {
    const rows = [];
    for (const w of words.filter((x) => (x.bbox.y0 + x.bbox.y1) / 2 >= from && (x.bbox.y0 + x.bbox.y1) / 2 < to).sort((a, b) => a.bbox.y0 - b.bbox.y0)) {
      const middle = (w.bbox.y0 + w.bbox.y1) / 2, row = rows.find((r) => Math.abs(r.middle - middle) < (w.bbox.y1 - w.bbox.y0) * 0.6);
      if (row) row.words.push(w); else rows.push({ middle, words: [w] });
    }
    return rows.map((r) => ({ text: r.words.sort((a, b) => a.bbox.x0 - b.bbox.x0).map((w) => w.text).join(' '), y, frame, confidence: Math.min(...r.words.map((w) => w.confidence)) }));
  });
}

const best = (line, texts) => texts.map((t) => [alike(line, t.text), t]).sort((a, b) => b[0] - a[0])[0] ?? [0];
/** Of the words of a text, the share that was read. A text is found from 0.6. */
const found = (text, said) => { const w = clean(text).split(' '); return w.filter((x) => said.some((y) => alike(x, y) >= 0.8)).length / w.length >= 0.6; };

const jobs = [];
await loadClips(set, async (clip, file) => {
  const frames = await framesOf(file), looks = {}, picks = ways(frames, 10000, looks), copy = (list) => list.map((n) => [n, Uint8ClampedArray.from(frames[n])]);
  jobs.push({ clip, five: copy([8, 24, 40, 56, 72]), one: copy(picks['today, 1 frame']), several: copy(picks[`follows the picture, up to ${BUDGETS[1]}`]) });
});
const lines = { lines: 0, repeats: 0, repeatsLeft: 0, texts: 0, joinedWrongly: 0, buttons: 0, buttonsLeft: 0, real: 0, realDropped: 0, subtitles: 0, subtitlesRight: 0, statics: 0, staticsRight: 0 };
const whole = {};
await withReaders(jobs, async (read, { clip, five, one, several }) => {
  const from = performance.now();
  const today = await WAYS.today(read, one[0][1]);
  const middle = performance.now();
  const all = (await several.reduce(async (list, [n, p]) => [...(await list), ...(await readLines(read, p, n))], [])).filter((l) => !isInterface(l.text));
  const after = performance.now();
  const joined = joinLines(all, SAME_TEXT);
  const real = clip.texts.filter((t) => t.role !== 'interface');
  for (const [way, said, ms, count] of [['today: 1 frame', clean(today).split(' '), middle - from, 1], ['new: up to 3 frames', joined.flatMap((g) => clean(g.text).split(' ')), after - middle, several.length]]) {
    for (const key of ['all', clip.language, `kind ${clip.kind}`]) {
      const row = ((whole[way] ??= {})[key] ??= { clips: 0, texts: 0, found: 0, frames: 0, times: [] });
      row.clips++; row.texts += real.length; row.found += real.filter((t) => found(t.text, said)).length; row.frames += count; row.times.push(ms);
    }
  }

  const raw = [];
  for (const [n, p] of five) raw.push(...(await readLines(read, p, n)));
  // What each line really is, from the drawing plan. Unrecognisable lines are left out of the counts.
  const known = raw.map((l) => { const [near, text] = best(l.text, clip.texts.filter((t) => strength(t, (l.frame * 1000) / fps) > 0)); return { ...l, truth: near >= 0.6 ? text : null }; }).filter((l) => l.truth);
  const words = known.filter((l) => l.truth.role !== 'interface');
  lines.buttons += known.length - words.length; lines.buttonsLeft += known.filter((l) => l.truth.role === 'interface' && !isInterface(l.text)).length;
  lines.real += words.length; lines.realDropped += words.filter((l) => isInterface(l.text)).length;
  const groups = joinLines(words, SAME_TEXT), distinct = new Set(words.map((l) => l.truth)).size;
  lines.lines += words.length; lines.texts += distinct; lines.repeats += words.length - distinct;
  lines.joinedWrongly += groups.reduce((s, g) => s + new Set(g.lines.map((l) => l.truth)).size - 1, 0);
  lines.repeatsLeft += groups.length - new Set(groups.map((g) => g.lines[0].truth)).size;
  if (clip.kind === 'subtitles') for (const g of groups) {
    const role = g.lines[0].truth.role;
    if (role === 'subtitle') { lines.subtitles++; lines.subtitlesRight += g.role === 'subtitle'; } else { lines.statics++; lines.staticsRight += g.role === 'static'; }
  }
});
for (const by of Object.values(whole)) for (const r of Object.values(by)) {
  r.times.sort((a, b) => a - b); r.foundPct = r.texts ? +((100 * r.found) / r.texts).toFixed(1) : null; r.framesPerClip = +(r.frames / r.clips).toFixed(2);
  r.medianMs = Math.round(r.times[r.times.length >> 1]); r.totalMs = Math.round(r.times.reduce((a, n) => a + n, 0)); delete r.times; delete r.frames;
}
console.log(JSON.stringify(lines, null, 1));
for (const [way, by] of Object.entries(whole)) { console.log(way); console.table(by); }
report({ experiment: 'whole', set, lines, whole });
