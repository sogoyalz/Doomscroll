// Which Reels are worth a person's time next. Pure; scripts/pick-to-label.mjs
// does the file handling.
import { similar, words } from './annotation.mjs';

const near = (x, y) => {
  if (similar(x, y)) return 1;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return x.size + y.size ? shared / (x.size + y.size - shared) : 0;
};

/** 1 when two classifiers name different groups, a half when only one names any, 0 when they agree or both stay silent. */
export const disagreement = (a, b) => (a === b ? 0 : a === null || b === null ? 0.5 : 1);

/**
 * `pool`: `{ task, disagreement, uncertainty }`, both 0 to 1, already in an
 * order that means nothing (sample IDs come from a random secret). `done`:
 * tasks labelled before. Returns `Map id → 'random' | 'disagreement' | 'uncertainty'`.
 *
 * The random part is taken first, from everything, so it stays a fair sample
 * of the feed. Without it, nobody could tell how a classifier does on ordinary
 * Reels. The rest is picked one at a time: hard for the classifiers, and unlike
 * what was already picked or labelled.
 */
export function pickNext(pool, { size, random = 0.3, done = [] }) {
  const picked = new Map();
  const wanted = Math.min(size, pool.length);
  const rest = pool.map((p) => ({ ...p, words: new Set(words(p.task)), nearest: 0 }));
  const taken = done.map((task) => new Set(words(task)));
  const take = (p, why) => {
    picked.set(p.task.id, why);
    rest.splice(rest.indexOf(p), 1);
    for (const other of rest) other.nearest = Math.max(other.nearest, near(other.words, p.words));
  };
  for (const p of rest) for (const text of taken) p.nearest = Math.max(p.nearest, near(p.words, text));
  for (const p of rest.slice(0, Math.ceil(wanted * random))) take(p, 'random');
  const value = (p) => p.disagreement + p.uncertainty + (1 - p.nearest);
  while (picked.size < wanted) {
    const best = rest.reduce((a, b) => (value(b) > value(a) ? b : a));
    take(best, best.disagreement >= best.uncertainty && best.disagreement > 0 ? 'disagreement' : 'uncertainty');
  }
  return picked;
}
