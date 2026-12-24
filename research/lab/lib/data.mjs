// The texts the lab runs on. Every source is turned into the same samples:
//   { id, input: { captionText, hashtags, audioName }, gold, group }
// `gold` has the axes of the content contract. In the made-up sets it is the
// topic the author meant while writing the sentence, not a human annotation.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { linkedGroups, NO_TOPIC, split as splitOf } from '../../../scripts/lib/annotation.mjs';

export const FILES = ['knowledge', 'entertainment', 'active', 'living', 'people', 'outside'];
export const SEED = 'recognition-lab-1';
export const LANGUAGE = { en: 'en', hi: 'hi-deva', hl: 'hi-latn' };
const TONES = ['humorous', 'uplifting', 'romantic', 'sad', 'breakup', 'anxious', 'angry'];
const FORMATS = ['talking-head', 'tutorial', 'sketch', 'meme', 'edit', 'montage', 'vlog', 'animation', 'performance', 'podcast-clip', 'advertisement'];

export const sha = (text) => createHash('sha256').update(text).digest('hex');
const url = (path) => new URL(path, import.meta.url);
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const hashtagsIn = (text) => [...text.matchAll(/#([\p{L}\p{M}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase());

/** One line: `en: caption text {tone format +secondary-topic amb}`. The braces are optional. */
export function parseCaptions(text) {
  const samples = [];
  let topic = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) { topic = line.slice(3).trim(); continue; }
    const found = /^(en|hi|hl): (.*?)(?: \{([^}]*)\})?$/u.exec(line);
    if (!found) { if (line.trim() && !line.startsWith('# ')) throw new Error(`cannot read: ${line.slice(0, 40)}`); continue; }
    const [, language, caption, marks = ''] = found;
    const words = marks.split(' ').filter(Boolean);
    const wrong = words.filter((w) => !TONES.includes(w) && !FORMATS.includes(w) && w !== 'amb' && !w.startsWith('+'));
    if (wrong.length) throw new Error(`unknown mark ${wrong.join(', ')}`);
    // Two tones written down: the first is the main one.
    const tones = words.filter((w) => TONES.includes(w));
    samples.push({
      id: `m-${sha(`${topic}\n${caption}`).slice(0, 12)}`,
      input: { captionText: caption, hashtags: hashtagsIn(caption), audioName: null },
      gold: {
        topic, secondary: words.filter((w) => w.startsWith('+')).map((w) => w.slice(1)),
        tone: tones[0] ?? 'none-evident', format: words.find((w) => FORMATS.includes(w)) ?? 'unknown',
        language: LANGUAGE[language], ambiguous: words.includes('amb'),
      },
    });
  }
  return samples;
}

/** Same creator or nearly the same text: never on both sides of a split. */
export function withGroups(samples, creatorOf = (s) => s.id) {
  const tasks = { samples: samples.map((s) => ({ id: s.id, caption: s.input.captionText ?? '', hashtags: s.input.hashtags })) };
  const groups = linkedGroups(tasks, { samples: samples.map((s) => ({ id: s.id, group: creatorOf(s) })) });
  const of = new Map(groups.flatMap((ids) => ids.map((id) => [id, ids[0]])));
  return samples.map((s) => ({ ...s, group: of.get(s.id) }));
}

const captionText = () => FILES.map((name) => readFileSync(url(`../captions/${name}.txt`), 'utf8')).join('\n');

/** Halves every topic within every language, by a seeded hash. Groups stay whole. */
export function halve(samples, seed = SEED) {
  const cells = new Map();
  for (const s of samples) {
    const cell = `${s.gold.topic}/${s.gold.language}`;
    cells.set(cell, [...(cells.get(cell) ?? []), s]);
  }
  const heldout = new Set();
  let extra = 0;
  for (const [, list] of [...cells].sort(([a], [b]) => compare(a, b))) {
    const order = [...new Set(list.map((s) => s.group))].sort((a, b) => compare(sha(`${seed}:${a}`), sha(`${seed}:${b}`)));
    // Odd cells give their extra caption to each half in turn.
    const take = Math.floor(order.length / 2) + (order.length % 2 ? extra++ % 2 : 0);
    for (const group of order.slice(0, take)) heldout.add(group);
  }
  return { dev: samples.filter((s) => !heldout.has(s.group)).map((s) => s.id).sort(), heldout: samples.filter((s) => heldout.has(s.group)).map((s) => s.id).sort() };
}

// Comparing every pair for near-copies takes over a second, so it is done once per process.
let grouped;
const groupedOnce = (text) => (grouped ??= withGroups(parseCaptions(text)));

/** The made-up set. `half` is `dev` or `heldout`; the split was written before any classifier ran on it. */
export function madeUp(half) {
  const text = captionText();
  const locked = JSON.parse(readFileSync(url('../captions/split.json'), 'utf8'));
  if (sha(text) !== locked.captions) throw new Error('The captions changed after the split was made.');
  const ids = new Set(half ? locked[half] : [...locked.dev, ...locked.heldout]);
  return groupedOnce(text).filter((s) => ids.has(s.id));
}
export const lockOf = () => { const text = captionText(); return { seed: SEED, captions: sha(text), ...halve(groupedOnce(text)) }; };

export { NO_TOPIC, splitOf };
