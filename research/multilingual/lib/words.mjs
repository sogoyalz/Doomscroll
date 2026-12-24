// Is a word English or Hindi? By script first, then letter groups and one
// weight each (logistic regression). Small enough to be a 64 kB table.
import { groups } from './encoders.mjs';

const SIZE = 1 << 16;
const slot = (group) => { let h = 2166136261; for (const c of group) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h ^ (h >>> 16)) & (SIZE - 1); };
const features = (word) => groups(word).map(slot);
const guess = (weights, slots) => slots.reduce((s, i) => s + weights[i], 0) / Math.sqrt(slots.length || 1);

/** rows: [word, share of uses that are Hindi, weight]. The order of rows is the order of training. */
export function learnWords(rows, { epochs = 4, rate = 0.3 } = {}) {
  const weights = new Float32Array(SIZE);
  const ready = rows.map(([word, hindi, weight = 1]) => [features(word), Number(hindi), weight]);
  for (let epoch = 0; epoch < epochs; epoch++) for (const [slots, y, weight] of ready) {
    const step = weight * (rate / (1 + epoch)) * (y - 1 / (1 + Math.exp(-guess(weights, slots)))) / Math.sqrt(slots.length || 1);
    for (const i of slots) weights[i] += step;
  }
  return { score: (word) => guess(weights, features(word)) };
}

/**
 * 'hindi', 'hinglish' (Hindi in Latin letters), 'english' or 'none' for each word.
 * With `context`, the words on both sides count for that share each.
 */
export function tagWords(text, model, context = 0) {
  const words = text.match(/[\p{L}\p{M}]+/gu) ?? [];
  const own = words.map((w) => (/^[A-Za-z]+$/.test(w) ? model.score(w) : null));
  return words.map((word, i) => {
    if (own[i] === null) return [word, /\p{Script=Devanagari}/u.test(word) ? 'hindi' : 'none'];
    const near = [own[i - 1], own[i + 1]].filter((s) => s != null);
    return [word, own[i] + context * near.reduce((a, b) => a + b, 0) > 0 ? 'hinglish' : 'english'];
  });
}
