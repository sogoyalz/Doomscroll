// When not to answer. Models learn the 27 topics only; captions with another
// subject or none are never shown to them. Every signal then has to tell, by
// itself, which answers are right. Limits come from captions of the training
// folds that the inner models did not see.
import { expectedCalibrationError } from '../../../scripts/lib/metrics.mjs';
import { clusterIntervals } from '../../../scripts/lib/evaluation.mjs';
import { NO_TOPIC } from './data.mjs';
import { NOTHING, ONE, sentence, SEVERAL } from './descriptions.mjs';
import { foldsOf } from './folds.mjs';
import { argmax, cholesky, dot, forward, logSumExp, mean, minus, softmax, sum, unit } from './math.mjs';
import { atLimit, auroc, aurc, limitFor, temperature } from './measure.mjs';
import { describe, prototypes, ridgeHead, softmaxHead, wordHead } from './scorers.mjs';

export const NEEDED = 0.75;
const inScope = (s) => s.gold.topic !== NO_TOPIC && s.gold.topic !== 'other';
const MODELS = {
  softmax: softmaxHead({ lambda: 3e-4 }), ridge: ridgeHead({ lambda: 1 }), centroid: prototypes({}), mix: prototypes({ pull: 5 }),
  'words-letters': wordHead({ lambda: 1e-3 }), 'describe-average': describe({ words: SEVERAL, centred: true, average: true }),
};
/** The same head, but shown captions with another subject or none as two more classes. */
const TAUGHT = { 'softmax, shown others': softmaxHead({ lambda: 3e-4 }), 'words-letters, shown others': wordHead({ lambda: 1e-3 }) };

/** Distances in the space of sentence vectors, from the training captions alone. */
export function geometry(train, ctx) {
  const vectors = train.map((s) => ctx.vector(s.text));
  const all = mean(vectors);
  const points = vectors.map((v) => unit(minus(v, all)));
  const topics = [...new Set(train.map((s) => s.gold.topic))].sort();
  const own = topics.map((t) => mean(vectors.filter((_, i) => train[i].gold.topic === t)));
  const D = all.length;
  // Fewer captions than dimensions: half of the spread is replaced by the same amount in every direction.
  const spread = (centres) => {
    const S = Array.from({ length: D }, () => new Float64Array(D));
    vectors.forEach((v, r) => { const x = minus(v, centres(r)); for (let i = 0; i < D; i++) for (let j = 0; j <= i; j++) S[i][j] += (x[i] * x[j]) / vectors.length; });
    const size = sum(S.map((r, i) => r[i])) / D;
    return cholesky(S.map((r, i) => { const c = r.map((x) => x / 2); c[i] += size / 2; return c; }));
  };
  const within = spread((r) => own[topics.indexOf(train[r].gold.topic)]);
  const overall = spread(() => all);
  const far = (L, d) => { const z = forward(L, d); return dot(z, z); };
  const lines = [...Object.keys(ONE).flatMap((t) => SEVERAL[t].map(sentence)), ...NOTHING].map(ctx.vector);
  const middle = mean(lines);
  const placed = lines.map((v) => unit(minus(v, middle)));
  const about = placed.slice(0, -NOTHING.length);
  const nothing = placed.slice(-NOTHING.length);
  return (s) => {
    const v = ctx.vector(s.text);
    const x = unit(minus(v, all));
    const nearest = -Math.min(...own.map((c) => far(within, minus(v, c))));
    return {
      'nearest caption': Math.max(...points.map((p) => dot(x, p))),
      'distance to topic': nearest,
      'distance, relative': nearest + far(overall, minus(v, all)),
      'topic or nothing': Math.max(...about.map((c) => dot(x, c))) - Math.max(...nothing.map((c) => dot(x, c))),
    };
  };
}

export function fromLogits(logits, t = 1) {
  const p = softmax(logits, t);
  const sorted = [...p].sort((a, b) => b - a);
  return { 'highest share': sorted[0], margin: sorted[0] - (sorted[1] ?? 0), entropy: sum(p.map((x) => (x > 0 ? x * Math.log(x) : 0))), energy: logSumExp(logits), 'highest score': Math.max(...logits) };
}

/** Every signal for `test`, from what `train` allows. */
function rowsFor(train, test, ctx) {
  const known = train.filter(inScope);
  const place = geometry(known, ctx);
  const spots = test.map(place);
  const rows = [];
  const add = (model, sample, topic, signals, extra) => rows.push({ model, sample, topic, wrong: topic !== sample.gold.topic, signals, ...extra });
  for (const [name, scorer] of Object.entries(MODELS)) {
    const m = scorer(known, ctx);
    test.forEach((s, i) => {
      let z = m.logits(s);
      let { labels } = m;
      if (labels.includes(NO_TOPIC)) { z = z.filter((_, j) => labels[j] !== NO_TOPIC); labels = labels.filter((l) => l !== NO_TOPIC); }
      add(name, s, labels[argmax(z)], { ...fromLogits(z), ...spots[i] }, { logits: z, at: labels.indexOf(s.gold.topic) });
    });
  }
  for (const [name, scorer] of Object.entries(TAUGHT)) {
    const m = scorer(train, ctx);
    for (const s of test) {
      const p = softmax(m.logits(s));
      const best = argmax(p.map((x, j) => (m.labels[j] === NO_TOPIC || m.labels[j] === 'other' ? -1 : x)));
      add(name, s, m.labels[best], { 'highest share': p[best] });
    }
  }
  return rows;
}

export function silence(samples, ctx, pair = null) {
  const done = [];
  const pairs = pair ? [{ ...pair, repeat: 0 }] : foldsOf(samples, 5, 100).map((f) => ({ ...f, repeat: 0 }));
  for (const { train, test, repeat } of pairs) {
    const inner = foldsOf(train, 3, 5).flatMap((f) => rowsFor(f.train, f.test, ctx));
    const outer = rowsFor(train, test, ctx);
    for (const model of new Set(outer.map((r) => r.model))) {
      const seen = inner.filter((r) => r.model === model);
      const fitted = seen[0].logits ? temperature(seen.filter((r) => r.at >= 0)) : null;
      for (const row of outer.filter((r) => r.model === model)) done.push({ ...row, repeat, warm: fitted && Math.max(...softmax(row.logits, fitted)), fitted, limits: null });
      for (const signal of Object.keys(seen[0].signals)) {
        const limit = limitFor(seen.map((r) => ({ confidence: r.signals[signal], wrong: r.wrong })), NEEDED);
        for (const row of done.filter((r) => r.repeat === repeat && r.model === model && test.includes(r.sample))) (row.limits ??= {})[signal] = limit;
      }
    }
  }
  const out = { needed: NEEDED, models: {} };
  for (const model of new Set(done.map((r) => r.model))) {
    const rows = done.filter((r) => r.model === model);
    const repeats = [...new Set(rows.map((r) => r.repeat))];
    const average = (f) => { const v = repeats.map((k) => f(rows.filter((r) => r.repeat === k))); return v.some((x) => x === null) ? null : sum(v) / v.length; };
    const signals = {};
    for (const signal of Object.keys(rows[0].signals)) {
      const items = (list) => list.map((r) => ({ confidence: r.signals[signal], wrong: r.wrong }));
      const groups = new Map();
      for (const r of rows.filter((x) => x.repeat === 0)) groups.set(r.sample.group, [...(groups.get(r.sample.group) ?? []), r]);
      const kept = rows.filter((r) => r.signals[signal] >= r.limits[signal]);
      const versus = (outside) => average((list) => auroc(list.filter((r) => inScope(r.sample)).map((r) => r.signals[signal]), list.filter((r) => r.sample.gold.topic === outside).map((r) => r.signals[signal])));
      signals[signal] = {
        aurc: average((list) => aurc(items(list))), aurcInterval: clusterIntervals([...groups.values()], { a: (list) => aurc(items(list)) }, { iterations: 200 }).a,
        otherSubject: versus('other'), noSubject: versus(NO_TOPIC),
        bestPossible: average((list) => atLimit(items(list), limitFor(items(list), NEEDED)).answered),
        reached: { answered: kept.length / rows.length, right: kept.length ? kept.filter((r) => !r.wrong).length / kept.length : null },
      };
    }
    const shares = rows.filter((r) => inScope(r.sample) && r.logits);
    out.models[model] = {
      rightInScope: average((list) => { const s = list.filter((r) => inScope(r.sample)); return s.filter((r) => !r.wrong).length / s.length; }),
      calibration: shares.length ? {
        temperature: sum(rows.map((r) => r.fitted)) / rows.length,
        errorBefore: expectedCalibrationError(shares.map((r) => ({ confidence: r.signals['highest share'], correct: !r.wrong })), 10).ece,
        errorAfter: expectedCalibrationError(shares.map((r) => ({ confidence: r.warm, correct: !r.wrong })), 10).ece,
      } : null,
      signals,
    };
  }
  return out;
}
const p = (x) => (x === null ? 'n/a' : (100 * x).toFixed(1));
silence.table = (r) => ['| Model | Signal | AURC [95%] | AUROC other subject | AUROC no subject | Answered at 75%, best possible | Answered / right, limit from training folds |', '|---|---|---|---|---|---|---|',
  ...Object.entries(r.models).flatMap(([m, { signals }]) => Object.entries(signals).sort((a, b) => a[1].aurc - b[1].aurc).map(([s, v]) => `| ${m} | ${s} | ${v.aurc.toFixed(3)} [${v.aurcInterval.map((x) => x.toFixed(3)).join(', ')}] | ${v.otherSubject?.toFixed(2)} | ${v.noSubject?.toFixed(2)} | ${p(v.bestPossible)} | ${p(v.reached.answered)} / ${p(v.reached.right)} |`)),
  '', ...Object.entries(r.models).filter(([, m]) => m.calibration).map(([m, { rightInScope, calibration: c }]) => `${m}: right in scope ${p(rightInScope)}, temperature ${c.temperature.toFixed(2)}, calibration error ${c.errorBefore.toFixed(3)} → ${c.errorAfter.toFixed(3)}`)].join('\n');
