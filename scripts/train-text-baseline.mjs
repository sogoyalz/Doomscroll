// Offline supervised baselines for reel topic/tone classification.
//
//   node scripts/train-text-baseline.mjs data.json [--json report.json] [--export model.json]
//                                        [--allow-leakage]
//
// Compares, on the SAME frozen test rows:
//   rules   the shipped weighted lexicon (classify())
//   logreg  TF-IDF (word 1–2-grams, hashtags, char 3–5-grams) + softmax logistic regression
//   svm     same features, one-vs-rest linear SVM (Pegasos)
//   nb      multinomial Naive Bayes on raw counts
//
// Input: the labelled format of scripts/eval-classifier.mjs (JSON array or CSV)
// with `split` = train | dev | test. With no `train` rows, `dev` rows train the
// models and no temperature is fitted (reported as such). Optional `group`
// column (creator or session) keeps related reels on one side of the split.
//
// Before anything is trained the split is checked for leakage: shared groups,
// identical normalised text and near-duplicate text across train/test. Any of
// these stops the run unless --allow-leakage is given, and is always reported.
//
// Synthetic rows (annotator or guideline marked "synthetic") produce a report
// stamped SYNTHETIC: it demonstrates the pipeline and is not evidence of
// accuracy. No real labelled data exists in this repository.
//
// Never prints captions.
import { readFileSync, writeFileSync } from 'node:fs';
import { inputOf, loadModule, readRecords } from './lib/sheet.mjs';
import { ABSTAIN, bootstrapCI, classificationReport } from './lib/metrics.mjs';

const [, , file, ...rest] = process.argv;
const flag = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
if (!file) {
  console.error('Usage: node scripts/train-text-baseline.mjs data.json [--json out.json] [--export model.json] [--allow-leakage]');
  process.exit(1);
}

const L = await loadModule('src/shared/linear-model.ts');
const C = await loadModule('src/shared/classifier.ts');
const T = await loadModule('src/shared/taxonomy.ts');
const S = await loadModule('src/shared/similarity.ts');

const raw = file.endsWith('.json') ? JSON.parse(readFileSync(file, 'utf8')) : readRecords(file);
const rows = raw.filter((row) => row.goldCategory && row.goldCategory !== 'unsure' && row.goldCategory !== ABSTAIN);
const synthetic = rows.some((row) => /synthetic/i.test(`${row.annotator ?? ''} ${row.guidelineVersion ?? ''}`));
const bySplit = (split) => rows.filter((row) => row.split === split);
let train = bySplit('train');
let validation = bySplit('dev');
const test = bySplit('test');
const notes = [];
if (!train.length) {
  train = validation;
  validation = [];
  notes.push('No train split: models trained on dev rows; temperature not fitted (T = 1).');
}
if (!train.length || !test.length) throw new Error('Need training rows (train or dev) and test rows');

// ── leakage ──────────────────────────────────────────────────────────────
const normalised = (row) => `${row.captionText ?? ''} ${row.hashtags ?? ''}`.toLowerCase().replace(/\s+/g, ' ').trim();
const group = (row) => row.group || row.authorHandle || row.id;
const trainGroups = new Set(train.map(group));
const trainTexts = new Set(train.map(normalised).filter(Boolean));
const trainVectors = train.map((row) => S.textVector(row.captionText || null, inputOf(row).hashtags)).filter(Boolean);
const leakage = { sharedGroups: 0, exactDuplicates: 0, nearDuplicates: 0 };
for (const row of test) {
  if (trainGroups.has(group(row)) && (row.group || row.authorHandle)) leakage.sharedGroups++;
  if (normalised(row) && trainTexts.has(normalised(row))) leakage.exactDuplicates++;
  const v = S.textVector(row.captionText || null, inputOf(row).hashtags);
  if (v && trainVectors.some((t) => S.cosine(t.vector, v.vector) >= S.NEAR_DUPLICATE)) leakage.nearDuplicates++;
}
const leaking = leakage.sharedGroups + leakage.exactDuplicates + leakage.nearDuplicates > 0;
if (leaking && !rest.includes('--allow-leakage')) {
  console.error(`Leakage between train and test: ${JSON.stringify(leakage)}. Fix the split or pass --allow-leakage.`);
  process.exit(2);
}

// ── features ─────────────────────────────────────────────────────────────
const labels = [...new Set(train.map((row) => row.goldCategory))].sort();
const counts = (row) => L.featureCounts(inputOf(row));
const trainCounts = train.map(counts);
const df = new Map();
for (const c of trainCounts) for (const feature of c.keys()) df.set(feature, (df.get(feature) ?? 0) + 1);
const minDf = train.length >= 500 ? 2 : 1;
const MAX_FEATURES = 30000;
const kept = [...df].filter(([, n]) => n >= minDf).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, MAX_FEATURES);
const vocabulary = Object.fromEntries(kept.map(([feature], i) => [feature, i]));
const idf = kept.map(([, n]) => Math.log((1 + train.length) / (1 + n)) + 1);
const vec = (c) => L.vectorize(c, vocabulary, idf);
const X = trainCounts.map(vec);
const y = train.map((row) => labels.indexOf(row.goldCategory));
const D = kept.length;
const K = labels.length;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── softmax logistic regression (full batch, L2, deterministic) ──────────
function trainLogReg({ epochs = 300, rate = 1, lambda = 1e-4 } = {}) {
  const W = Array.from({ length: K }, () => new Float64Array(D));
  const b = new Float64Array(K);
  for (let epoch = 0; epoch < epochs; epoch++) {
    const gW = Array.from({ length: K }, () => new Map());
    const gb = new Float64Array(K);
    X.forEach((x, i) => {
      const p = L.softmax(labels.map((_, k) => { let s = b[k]; for (const [j, v] of x) s += W[k][j] * v; return s; }));
      for (let k = 0; k < K; k++) {
        const err = p[k] - (y[i] === k ? 1 : 0);
        gb[k] += err;
        for (const [j, v] of x) gW[k].set(j, (gW[k].get(j) ?? 0) + err * v);
      }
    });
    const n = X.length;
    for (let k = 0; k < K; k++) {
      for (let j = 0; j < D; j++) W[k][j] *= 1 - rate * lambda;
      for (const [j, g] of gW[k]) W[k][j] -= (rate * g) / n;
      b[k] -= (rate * gb[k]) / n;
    }
  }
  return { format: L.LINEAR_MODEL_FORMAT, labels, features: L.DEFAULT_FEATURES, vocabulary, idf, weights: W.map((r) => Array.from(r)), bias: Array.from(b), temperature: 1 };
}

// ── one-vs-rest linear SVM (Pegasos) ─────────────────────────────────────
const BIAS_RATE = 0.01;
function trainSvm({ epochs = 30, lambda = 1e-3, seed = 7 } = {}) {
  const r = rng(seed);
  const order = X.map((_, i) => i);
  const W = Array.from({ length: K }, () => new Float64Array(D));
  const b = new Float64Array(K);
  let t = 0;
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (const i of order) {
      t++;
      const eta = 1 / (lambda * t);
      for (let k = 0; k < K; k++) {
        const target = y[i] === k ? 1 : -1;
        let s = b[k];
        for (const [j, v] of X[i]) s += W[k][j] * v;
        const scale = 1 - eta * lambda;
        for (let j = 0; j < D; j++) W[k][j] *= scale;
        if (target * s < 1) {
          for (const [j, v] of X[i]) W[k][j] += eta * target * v;
          // The bias is not regularised, so it must not take Pegasos' 1/(λt)
          // step: at t = 1 that is a step of 1/λ, which no later shrinkage
          // undoes, and the class updated first wins every prediction. (That
          // is how the first run scored 0.010: it predicted one class.)
          b[k] += BIAS_RATE * target;
        }
      }
    }
  }
  return (x) => labels[argmax(labels.map((_, k) => { let s = b[k]; for (const [j, v] of x) s += W[k][j] * v; return s; }))];
}

// ── multinomial Naive Bayes ──────────────────────────────────────────────
function trainNb(alpha = 1) {
  const featureTotals = Array.from({ length: K }, () => new Float64Array(D));
  const totals = new Float64Array(K);
  const prior = new Float64Array(K);
  trainCounts.forEach((c, i) => {
    prior[y[i]]++;
    for (const [feature, n] of c) {
      const j = vocabulary[feature];
      if (j === undefined) continue;
      featureTotals[y[i]][j] += n;
      totals[y[i]] += n;
    }
  });
  return (c) => labels[argmax(labels.map((_, k) => {
    let s = Math.log(prior[k] / train.length);
    for (const [feature, n] of c) {
      const j = vocabulary[feature];
      if (j !== undefined) s += n * Math.log((featureTotals[k][j] + alpha) / (totals[k] + alpha * D));
    }
    return s;
  }))];
}

function argmax(xs) {
  let best = 0;
  for (let i = 1; i < xs.length; i++) if (xs[i] > xs[best]) best = i;
  return best;
}

const logreg = trainLogReg();
if (validation.length) {
  // Temperature by grid search on validation negative log-likelihood.
  let best = { T: 1, nll: Infinity };
  for (const T of [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6]) {
    let nll = 0;
    for (const row of validation) {
      const p = L.softmax(L.scores(logreg, vec(counts(row))), T);
      const k = labels.indexOf(row.goldCategory);
      nll -= Math.log(Math.max(1e-12, k >= 0 ? p[k] : 1e-12));
    }
    if (nll < best.nll) best = { T, nll };
  }
  logreg.temperature = best.T;
}
const svm = trainSvm();
const nb = trainNb();

// ── evaluation ───────────────────────────────────────────────────────────
const charged = [...T.CHARGED_CATEGORIES];
const pairsFor = (predictFn) => test.map((row) => ({ gold: row.goldCategory, predicted: predictFn(row) ?? ABSTAIN }));
const rulesPairs = pairsFor((row) => C.classify(inputOf(row))?.category ?? null);
const lrProbs = test.map((row) => {
  const p = L.softmax(L.scores(logreg, vec(counts(row))), logreg.temperature);
  return { p, k: argmax(p), gold: labels.indexOf(row.goldCategory) };
});
const lrPairs = test.map((row, i) => ({ gold: row.goldCategory, predicted: labels[lrProbs[i].k] }));
const svmPairs = pairsFor((row) => svm(vec(counts(row))));
const nbPairs = pairsFor((row) => nb(counts(row)));

// Floors any model must clear before its number means anything.
const majority = Object.entries(Object.fromEntries(labels.map((l) => [l, train.filter((r) => r.goldCategory === l).length])))
  .sort((a, b) => b[1] - a[1])[0][0];
const majorityPairs = test.map((row) => ({ gold: row.goldCategory, predicted: majority }));
// Fit to the training rows themselves: near 1 with a poor test score is
// memorisation; low on both is a model that is not learning at all.
const fitOnTrain = {
  logreg: train.filter((row, i) => labels[argmax(L.scores(logreg, X[i]))] === row.goldCategory).length / train.length,
  svm: train.filter((row, i) => svm(X[i]) === row.goldCategory).length / train.length,
  nb: train.filter((row, i) => nb(trainCounts[i]) === row.goldCategory).length / train.length,
};
// Per-class support. Below MIN_PER_CLASS training rows a class has not been
// learnt from data in any useful sense, and a single test row decides its F1.
const MIN_PER_CLASS = 20;
const support = Object.fromEntries(labels.map((l) => [l, {
  train: train.filter((r) => r.goldCategory === l).length,
  test: test.filter((r) => r.goldCategory === l).length,
}]));
const thinClasses = labels.filter((l) => support[l].train < MIN_PER_CLASS);
if (thinClasses.length) {
  notes.push(`${thinClasses.length} of ${labels.length} classes have fewer than ${MIN_PER_CLASS} training rows; no comparison with the rules is meaningful until they do.`);
}
const testOnly = [...new Set(test.map((r) => r.goldCategory))].filter((l) => !labels.includes(l));
if (testOnly.length) notes.push(`Test labels never seen in training: ${testOnly.join(', ')}.`);

const macro = (pairs) => classificationReport(pairs, { charged }).macroF1;
const summarize = (pairs) => {
  const r = classificationReport(pairs, { charged });
  return {
    n: r.n,
    accuracy: r.accuracy,
    accuracyCI: r.accuracyCI,
    macroF1: r.macroF1,
    macroF1CI: bootstrapCI(pairs, macro, { iterations: 1000 }),
    coverage: r.coverage,
    chargedPrecision: r.charged?.precision ?? null,
    chargedRecall: r.charged?.recall ?? null,
  };
};

// Calibration of the logistic model on test (ECE over 10 bins, Brier).
const bins = Array.from({ length: 10 }, () => ({ n: 0, conf: 0, acc: 0 }));
let brier = 0;
for (const { p, k, gold } of lrProbs) {
  const bin = bins[Math.min(9, Math.floor(p[k] * 10))];
  bin.n++;
  bin.conf += p[k];
  bin.acc += k === gold ? 1 : 0;
  brier += p.reduce((s, q, j) => s + (q - (j === gold ? 1 : 0)) ** 2, 0);
}
const ece = bins.reduce((s, b) => s + (b.n ? (b.n / lrProbs.length) * Math.abs(b.acc / b.n - b.conf / b.n) : 0), 0);
const riskCoverage = [0, 0.3, 0.5, 0.7, 0.9].map((threshold) => {
  const accepted = lrProbs.filter(({ p, k }) => p[k] >= threshold);
  const correct = accepted.filter(({ k, gold }) => k === gold).length;
  return { threshold, coverage: accepted.length / lrProbs.length, precision: accepted.length ? correct / accepted.length : null };
});

const report = {
  stamp: synthetic ? 'SYNTHETIC — demonstrates the pipeline; not evidence of accuracy' : 'labelled data',
  rows: { train: train.length, validation: validation.length, test: test.length },
  labels: labels.length,
  features: D,
  leakage,
  notes,
  temperature: logreg.temperature,
  support,
  fitOnTrain,
  results: {
    majorityClass: { label: majority, ...summarize(majorityPairs) },
    rules: summarize(rulesPairs),
    logreg: { ...summarize(lrPairs), ece, brier: brier / lrProbs.length, riskCoverage },
    svm: summarize(svmPairs),
    nb: summarize(nbPairs),
  },
};

const out = flag('--json');
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
const exportPath = flag('--export');
if (exportPath) {
  writeFileSync(exportPath, JSON.stringify(logreg));
  report.exportedBytes = Buffer.byteLength(JSON.stringify(logreg));
}
console.log(JSON.stringify(report, null, 2));
