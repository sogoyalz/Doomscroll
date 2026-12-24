// TF-IDF vocabulary and softmax logistic regression, shared by the offline
// baselines. Deterministic: the same rows always give the same model.

const MAX_FEATURES = 30000;

/** `counts` is one feature→count map per training row (linear-model.ts featureCounts). */
export function buildVocabulary(counts) {
  const df = new Map();
  for (const c of counts) for (const feature of c.keys()) df.set(feature, (df.get(feature) ?? 0) + 1);
  const minDf = counts.length >= 500 ? 2 : 1;
  const kept = [...df].filter(([, n]) => n >= minDf).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, MAX_FEATURES);
  return {
    vocabulary: Object.fromEntries(kept.map(([feature], i) => [feature, i])),
    idf: kept.map(([, n]) => Math.log((1 + counts.length) / (1 + n)) + 1),
  };
}

/** Full batch, L2. X: sparse column→value maps, y: class index per row, K classes, D columns. */
export function trainLogReg(X, y, K, D, softmax, { epochs = 300, rate = 1, lambda = 1e-4 } = {}) {
  const W = Array.from({ length: K }, () => new Float64Array(D));
  const b = new Float64Array(K);
  const classes = Array.from({ length: K }, (_, k) => k);
  for (let epoch = 0; epoch < epochs; epoch++) {
    const gW = classes.map(() => new Map());
    const gb = new Float64Array(K);
    X.forEach((x, i) => {
      const p = softmax(classes.map((k) => { let s = b[k]; for (const [j, v] of x) s += W[k][j] * v; return s; }));
      for (const k of classes) {
        const err = p[k] - (y[i] === k ? 1 : 0);
        gb[k] += err;
        for (const [j, v] of x) gW[k].set(j, (gW[k].get(j) ?? 0) + err * v);
      }
    });
    const n = X.length;
    for (const k of classes) {
      for (let j = 0; j < D; j++) W[k][j] *= 1 - rate * lambda;
      for (const [j, g] of gW[k]) W[k][j] -= (rate * g) / n;
      b[k] -= (rate * gb[k]) / n;
    }
  }
  return { weights: W.map((r) => Array.from(r)), bias: Array.from(b) };
}
