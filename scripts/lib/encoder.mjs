// Three ways to turn sentence vectors into labels, for scripts/predict-encoder.mjs.
// Pure functions: the caller supplies the vectors, so tests need no model.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NO_TOPIC } from './annotation.mjs';

export const METHODS = ['describe', 'centroid', 'logreg'];
/** A label with fewer training Reels than this is not learned. */
export const MIN_SUPPORT = 5;
/** Cosines sit close together, so they are spread before becoming shares. The usual value for these models. */
const SCALE = 20;

/** What each topic means, in words, for the method that uses no training data. */
export const TOPIC_DESCRIPTIONS = {
  education: 'studying, school and university', careers: 'jobs, internships and career advice',
  technology: 'computers, software and gadgets', science: 'science and space', finance: 'money, saving and investing',
  news: 'current events and politics', 'film-tv': 'movies and television series', celebrity: 'famous people',
  music: 'songs and musicians', dance: 'dancing', gaming: 'video games', art: 'painting, drawing and crafts',
  'everyday-humour': 'funny everyday situations', sports: 'sports matches and athletes', fitness: 'workouts and the gym',
  health: 'health and medicine', food: 'cooking and food', travel: 'travel and places', fashion: 'clothes and outfits',
  beauty: 'makeup, hair and skincare', home: 'home decoration and housework', 'pets-nature': 'animals and nature',
  vehicles: 'cars and motorbikes', lifestyle: 'daily routines', relationships: 'dating and love', family: 'family and children',
  'culture-religion': 'festivals, culture and religion',
};

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const length = (v) => Math.sqrt(dot(v, v));
const unit = (v) => { const n = length(v) || 1; return Array.from(v, (x) => x / n); };
const mean = (vectors) => { const out = new Float64Array(vectors[0].length); for (const v of vectors) v.forEach((x, i) => { out[i] += x / vectors.length; }); return out; };
export function softmax(scores) {
  const top = Math.max(...scores);
  const e = scores.map((s) => Math.exp(s - top));
  const total = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / total);
}

/** Nearest direction: class vectors are descriptions, or the average training Reel of each class. */
export const nearest = (labels, vectors) => {
  const classes = vectors.map(unit);
  return { labels, weights: classes, shares: (v) => softmax(classes.map((c) => SCALE * dot(c, unit(v)))) };
};

/** Logistic regression on frozen vectors. Deterministic: starts at zero, full batch. */
export function logistic(labels, X, y, { epochs = 400, rate = 1.5, lambda = 1e-4 } = {}) {
  // These vectors all point roughly the same way; what differs is left after removing the average.
  const centre = mean(X);
  const moved = X.map((v) => Array.from(v, (x, i) => x - centre[i]));
  const size = moved.reduce((s, v) => s + length(v), 0) / moved.length || 1;
  const rows = moved.map((v) => v.map((x) => x / size));
  const D = centre.length;
  const W = labels.map(() => new Float64Array(D));
  const b = new Float64Array(labels.length);
  const share = (x) => softmax(labels.map((_, k) => b[k] + dot(W[k], x)));
  for (let epoch = 0; epoch < epochs; epoch++) {
    const gW = labels.map(() => new Float64Array(D));
    const gb = new Float64Array(labels.length);
    rows.forEach((x, i) => share(x).forEach((p, k) => {
      const err = p - (y[i] === k ? 1 : 0);
      gb[k] += err;
      for (let j = 0; j < D; j++) gW[k][j] += err * x[j];
    }));
    for (let k = 0; k < labels.length; k++) {
      for (let j = 0; j < D; j++) W[k][j] -= rate * (gW[k][j] / rows.length + lambda * W[k][j]);
      b[k] -= (rate * gb[k]) / rows.length;
    }
  }
  return { labels, weights: [Array.from(centre), size, W.map((w) => Array.from(w)), Array.from(b)],
    shares: (v) => share(Array.from(v, (x, i) => (x - centre[i]) / size)) };
}

/**
 * One classifier for one axis from training rows `{ vector, label }`, or null
 * when fewer than two labels have enough examples to learn from.
 */
export function learn(method, rows) {
  const count = new Map();
  for (const { label } of rows) count.set(label, (count.get(label) ?? 0) + 1);
  const labels = [...count].filter(([, n]) => n >= MIN_SUPPORT).map(([label]) => label).sort();
  if (labels.length < 2) return null;
  const used = rows.filter((r) => labels.includes(r.label));
  if (method === 'logreg') return logistic(labels, used.map((r) => r.vector), used.map((r) => labels.indexOf(r.label)));
  return nearest(labels, labels.map((label) => mean(used.filter((r) => r.label === label).map((r) => unit(r.vector)))));
}

/** The best label and its share, or a stated reason for silence. Shares are not probabilities. */
export function answer(model, vector, accept) {
  if (!model) return { reason: 'not-measured' };
  const shares = model.shares(vector);
  const best = shares.indexOf(Math.max(...shares));
  if (shares[best] < accept) return { reason: 'weak-evidence' };
  return model.labels[best] === NO_TOPIC ? { reason: NO_TOPIC } : { label: model.labels[best], score: Math.min(1, shares[best]) };
}

/** Every candidate model: the published ones, and the smaller copy made by scripts/shrink-encoder.py. */
export const pinnedEncoders = () => Object.assign({}, ...['encoder-models.json', 'small-encoder.json']
  .map((file) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'))));

/** Stops unless every model file is exactly the pinned one. */
export function checkFiles(folder, files) {
  for (const [file, expected] of Object.entries(files)) {
    let found;
    try { found = createHash('sha256').update(readFileSync(join(folder, file))).digest('hex'); } catch { throw new Error(`${file} is missing from ${folder}`); }
    if (found !== expected) throw new Error(`${file} is not the pinned version`);
  }
}
