// Numbers scripts/lib/metrics.mjs does not have: how well a score orders right
// before wrong, and in-scope before out-of-scope. Null when undefined.

/** Highest confidence first, equal ones together. */
const levels = (items) => {
  const by = new Map();
  for (const { confidence, wrong } of items) { const l = by.get(confidence) ?? { confidence, n: 0, wrong: 0 }; l.n++; l.wrong += wrong ? 1 : 0; by.set(confidence, l); }
  return [...by.values()].sort((a, b) => b.confidence - a.confidence);
};

/** Share wrong, averaged over answering 1, 2, … all captions in order of confidence. Lower is better. Ties count as their expected order. */
export function aurc(items) {
  if (!items.length) return null;
  let n = 0; let wrong = 0; let total = 0;
  for (const l of levels(items)) { for (let i = 1; i <= l.n; i++) total += (wrong + (l.wrong * i) / l.n) / (n + i); n += l.n; wrong += l.wrong; }
  return total / n;
}

/** Chance that a random `yes` scores above a random `no`; a tie is half. */
export function auroc(yes, no) {
  if (!yes.length || !no.length) return null;
  const all = [...yes.map((s) => [s, 1]), ...no.map((s) => [s, 0])].sort((a, b) => a[0] - b[0]);
  let ranks = 0;
  for (let i = 0; i < all.length;) { let j = i; while (j < all.length && all[j][0] === all[i][0]) j++; for (let k = i; k < j; k++) if (all[k][1]) ranks += (i + j + 1) / 2; i = j; }
  return (ranks - (yes.length * (yes.length + 1)) / 2) / (yes.length * no.length);
}

/** The lowest limit whose answers are at least `needed` right, or Infinity. `least` stops a lucky handful from setting it. */
export function limitFor(items, needed, least = 10) {
  let n = 0; let wrong = 0; let limit = Infinity;
  for (const l of levels(items)) { n += l.n; wrong += l.wrong; if (n >= least && (n - wrong) / n >= needed) limit = l.confidence; }
  return limit;
}

/** Share answered and share right at a limit. */
export function atLimit(items, limit) {
  const kept = items.filter((x) => x.confidence >= limit);
  const right = kept.filter((x) => !x.wrong).length;
  return { answered: items.length ? kept.length / items.length : null, right: kept.length ? right / kept.length : null, n: kept.length };
}

/** The temperature that makes the shares fit the labels best (golden-section search on log loss). */
export function temperature(rows) {
  const loss = (t) => rows.reduce((s, { logits, at }) => { const top = Math.max(...logits); return s + Math.log(logits.reduce((a, z) => a + Math.exp((z - top) / t), 0)) - (logits[at] - top) / t; }, 0);
  let [a, b] = [Math.log(0.05), Math.log(20)];
  const g = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 40; i++) { const c = b - g * (b - a); const d = a + g * (b - a); if (loss(Math.exp(c)) < loss(Math.exp(d))) b = d; else a = c; }
  return Math.exp((a + b) / 2);
}
