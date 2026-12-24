import { generator, shuffled } from './math.mjs';

/** Whole groups into folds, spread evenly over the topics. The same seed gives the same folds for every candidate. */
export function foldsOf(samples, folds, seed) {
  const random = generator(seed);
  const groups = new Map();
  for (const s of samples) groups.set(s.group, [...(groups.get(s.group) ?? []), s]);
  const byTopic = new Map();
  for (const key of [...groups.keys()].sort()) {
    const { topic } = groups.get(key)[0].gold;
    byTopic.set(topic, [...(byTopic.get(topic) ?? []), key]);
  }
  const fold = new Map();
  let next = 0;
  for (const topic of [...byTopic.keys()].sort()) for (const key of shuffled(byTopic.get(topic), random)) fold.set(key, next++ % folds);
  return Array.from({ length: folds }, (_, k) => ({
    train: samples.filter((s) => fold.get(s.group) !== k),
    test: samples.filter((s) => fold.get(s.group) === k),
  }));
}

/** At most `k` training samples per topic, drawn by seed. */
export function fewShot(samples, k, seed) {
  const seen = new Map();
  return shuffled([...samples].sort((a, b) => (a.id < b.id ? -1 : 1)), generator(seed)).filter((s) => {
    const n = seen.get(s.gold.topic) ?? 0;
    seen.set(s.gold.topic, n + 1);
    return n < k;
  });
}
