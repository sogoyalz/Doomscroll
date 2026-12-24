// Experiment 2: does skipping frames without a text region lose words?
//
//   node research/visual/regions-check.mjs train|test|second [--json out.json]
//
// Needs the reads of reading.mjs for the same set. "Lost" words are ones the
// recognizer read correctly on a frame that would have been skipped.
import { readFileSync } from 'node:fs';
import { alike, clean } from './lines.mjs';
import { findRegions, halfGray } from './regions.mjs';
import { samples } from './reading.mjs';
import { textScore } from './today.mjs';
import { CLIP } from './choices.mjs';
import { report } from './video.mjs';

const set = process.argv[2], { width: W, height: H } = CLIP;
const reads = new Map(JSON.parse(readFileSync(`.dev/visual/reads/${set}.json`, 'utf8')).filter((r) => r.way === 'today').map((r) => [r.id, r]));
const finders = {
  "today's lettering score above 0": (p) => textScore(p, W, H) > 0,
  'new regions': (p) => findRegions(halfGray(p, W, H)).length > 0,
};
const table = {};
for (const s of await samples(set)) {
  const read = reads.get(s.id), said = clean(read.text).split(' ');
  const words = s.shown.filter((t) => t.role !== 'interface').flatMap((t) => clean(t.text).split(' '));
  const right = words.filter((w) => said.some((x) => alike(x, w) >= 0.8)).length;
  for (const [name, find] of Object.entries(finders)) {
    const found = find(s.pixels), at = (table[name] ??= {});
    for (const key of ['all', s.shown.length ? 'with text' : 'without text', `kind ${s.kind}`]) {
      const row = (at[key] ??= { frames: 0, skipped: 0, words: 0, lostWords: 0, ms: 0, savedMs: 0 });
      row.frames++; row.words += right; row.ms += read.ms;
      if (!found) { row.skipped++; row.lostWords += right; row.savedMs += read.ms; }
    }
  }
}
for (const [name, by] of Object.entries(table)) {
  for (const r of Object.values(by)) { r.lostPct = r.words ? +((100 * r.lostWords) / r.words).toFixed(1) : null; r.savedPct = +((100 * r.savedMs) / r.ms).toFixed(1); r.ms = Math.round(r.ms); r.savedMs = Math.round(r.savedMs); }
  console.log(name); console.table(by);
}
report({ experiment: 'regions', set, table });
