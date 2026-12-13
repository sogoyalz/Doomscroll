// Classification metrics for research evaluation (audit DS-RES-001).
// Pure functions; no I/O. Every function tolerates empty input and returns a
// defined value (null where a metric is undefined, e.g. precision with no
// predictions of a class) instead of NaN.

export const ABSTAIN = '__abstain__';

const safeDiv = (a, b) => (b === 0 ? null : a / b);

/** 95% Wilson score interval for k successes in n trials. */
export function wilson(k, n, z = 1.96) {
  if (n === 0) return null;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
}

/** Confusion counts: matrix[gold][predicted]. */
export function confusion(pairs) {
  const matrix = {};
  for (const { gold, predicted } of pairs) {
    matrix[gold] ??= {};
    matrix[gold][predicted] = (matrix[gold][predicted] ?? 0) + 1;
  }
  return matrix;
}

/**
 * Full report over (gold, predicted) pairs. Predictions equal to ABSTAIN count
 * as wrong for accuracy but are reported separately as abstentions; coverage
 * is the share of pairs with a non-abstaining prediction.
 */
export function classificationReport(pairs, { charged = [] } = {}) {
  const n = pairs.length;
  const labels = [...new Set(pairs.flatMap((p) => [p.gold, p.predicted]))].filter((l) => l !== ABSTAIN).sort();
  const perClass = {};
  for (const label of labels) {
    const tp = pairs.filter((p) => p.gold === label && p.predicted === label).length;
    const fp = pairs.filter((p) => p.gold !== label && p.predicted === label).length;
    const fn = pairs.filter((p) => p.gold === label && p.predicted !== label).length;
    const precision = safeDiv(tp, tp + fp);
    const recall = safeDiv(tp, tp + fn);
    const f1 = precision === null || recall === null || precision + recall === 0 ? (tp === 0 && (fp > 0 || fn > 0) ? 0 : null) : (2 * precision * recall) / (precision + recall);
    perClass[label] = { support: tp + fn, tp, fp, fn, precision, recall, f1, recallCI: wilson(tp, tp + fn) };
  }
  const goldLabels = labels.filter((l) => perClass[l].support > 0);
  const correct = pairs.filter((p) => p.gold === p.predicted).length;
  const abstained = pairs.filter((p) => p.predicted === ABSTAIN).length;
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const defined = (xs) => xs.filter((x) => x !== null);
  const macroF1 = mean(defined(goldLabels.map((l) => perClass[l].f1 ?? 0)));
  const tpAll = goldLabels.reduce((s, l) => s + perClass[l].tp, 0);
  const fpAll = labels.reduce((s, l) => s + perClass[l].fp, 0);
  const fnAll = goldLabels.reduce((s, l) => s + perClass[l].fn, 0);
  const microP = safeDiv(tpAll, tpAll + fpAll);
  const microR = safeDiv(tpAll, tpAll + fnAll);
  const weightedF1 = n ? goldLabels.reduce((s, l) => s + (perClass[l].f1 ?? 0) * perClass[l].support, 0) / goldLabels.reduce((s, l) => s + perClass[l].support, 0) : null;

  // Charged vs not: the product's binary question.
  const chargedSet = new Set(charged);
  const isC = (l) => chargedSet.has(l);
  const ctp = pairs.filter((p) => isC(p.gold) && isC(p.predicted)).length;
  const cfp = pairs.filter((p) => !isC(p.gold) && isC(p.predicted)).length;
  const cfn = pairs.filter((p) => isC(p.gold) && !isC(p.predicted)).length;
  const ctn = pairs.filter((p) => !isC(p.gold) && !isC(p.predicted)).length;

  return {
    n,
    accuracy: safeDiv(correct, n),
    accuracyCI: wilson(correct, n),
    balancedAccuracy: mean(defined(goldLabels.map((l) => perClass[l].recall))),
    macroPrecision: mean(defined(goldLabels.map((l) => perClass[l].precision))),
    macroRecall: mean(defined(goldLabels.map((l) => perClass[l].recall))),
    macroF1,
    microF1: microP === null || microR === null || microP + microR === 0 ? null : (2 * microP * microR) / (microP + microR),
    weightedF1,
    coverage: safeDiv(n - abstained, n),
    abstentionRate: safeDiv(abstained, n),
    charged: charged.length
      ? {
          precision: safeDiv(ctp, ctp + cfp),
          recall: safeDiv(ctp, ctp + cfn),
          falsePositiveRate: safeDiv(cfp, cfp + ctn),
          falseNegativeRate: safeDiv(cfn, cfn + ctp),
          precisionCI: wilson(ctp, ctp + cfp),
          recallCI: wilson(ctp, ctp + cfn),
          support: ctp + cfn,
        }
      : null,
    perClass,
    confusion: confusion(pairs),
  };
}

/**
 * Cohen's kappa for two annotators over the same items. Items either
 * annotator left blank are excluded and counted.
 */
export function cohensKappa(a, b) {
  const pairs = a.map((x, i) => [x, b[i]]).filter(([x, y]) => x && y);
  const n = pairs.length;
  if (n === 0) return { kappa: null, n: 0, excluded: a.length, observed: null, expected: null };
  const labels = [...new Set(pairs.flat())];
  const observed = pairs.filter(([x, y]) => x === y).length / n;
  let expected = 0;
  for (const l of labels) {
    expected += (pairs.filter(([x]) => x === l).length / n) * (pairs.filter(([, y]) => y === l).length / n);
  }
  const kappa = expected === 1 ? (observed === 1 ? 1 : null) : (observed - expected) / (1 - expected);
  return { kappa, n, excluded: a.length - n, observed, expected };
}

/** Percentile bootstrap CI for a statistic of resampled pairs (seeded). */
export function bootstrapCI(pairs, statistic, { iterations = 2000, seed = 1 } = {}) {
  if (!pairs.length) return null;
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const values = [];
  for (let i = 0; i < iterations; i++) {
    const sample = Array.from({ length: pairs.length }, () => pairs[Math.floor(rand() * pairs.length)]);
    const v = statistic(sample);
    if (v !== null) values.push(v);
  }
  values.sort((x, y) => x - y);
  return [values[Math.floor(values.length * 0.025)], values[Math.floor(values.length * 0.975)]];
}
