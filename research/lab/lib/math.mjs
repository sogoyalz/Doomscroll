// Small numeric tools for the lab. Everything is deterministic for a seed.

export const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
export const mean = (rows) => { const m = new Float64Array(rows[0].length); for (const r of rows) for (let i = 0; i < m.length; i++) m[i] += r[i] / rows.length; return m; };
export const minus = (a, b) => Float64Array.from(a, (x, i) => x - b[i]);
export const unit = (v) => { const n = Math.sqrt(dot(v, v)) || 1; return Float64Array.from(v, (x) => x / n); };
export const sum = (xs) => xs.reduce((a, b) => a + b, 0);
export const argmax = (xs) => { let best = 0; for (let i = 1; i < xs.length; i++) if (xs[i] > xs[best]) best = i; return best; };
export const logSumExp = (xs) => { const top = Math.max(...xs); return top + Math.log(sum(xs.map((x) => Math.exp(x - top)))); };
export const softmax = (xs, temperature = 1) => { const z = Array.from(xs, (x) => x / temperature); const all = logSumExp(z); return z.map((x) => Math.exp(x - all)); };

export function generator(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** Lower triangle L with L·Lᵀ = A, for a symmetric positive matrix given as rows. */
export function cholesky(A) {
  const L = A.map((r) => new Float64Array(r.length));
  for (let i = 0; i < A.length; i++) for (let j = 0; j <= i; j++) {
    let s = A[i][j];
    for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    if (i === j) { if (!(s > 0)) throw new Error('matrix is not positive'); L[i][i] = Math.sqrt(s); } else L[i][j] = s / L[j][j];
  }
  return L;
}
/** Solves L·y = b. */
export function forward(L, b) {
  const y = new Float64Array(b.length);
  for (let i = 0; i < b.length; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
  return y;
}
/** Solves L·Lᵀ·x = b. */
export function solve(L, b) {
  const x = forward(L, b);
  for (let i = b.length - 1; i >= 0; i--) { let s = x[i]; for (let k = i + 1; k < b.length; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
  return x;
}

const score = (row, W, from, D) => { let s = W[from + D]; for (let j = 0; j < D; j++) s += W[from + j] * row[j]; return s; };

/**
 * Softmax regression with an L2 penalty, solved with L-BFGS from zero. Same
 * objective as trainLogReg in scripts/lib/text-baseline.mjs, but solved to the
 * end instead of for a fixed number of steps, and fast enough to repeat.
 */
export function logistic(rows, y, K, D, { lambda = 1e-3, steps = 60, tolerance = 1e-5 } = {}) {
  const size = K * (D + 1);
  const n = rows.length;
  const objective = (W) => {
    const g = new Float64Array(size);
    let loss = 0;
    const z = new Array(K);
    for (let r = 0; r < n; r++) {
      const row = rows[r];
      for (let k = 0; k < K; k++) z[k] = score(row, W, k * (D + 1), D);
      const all = logSumExp(z);
      loss -= z[y[r]] - all;
      for (let k = 0; k < K; k++) {
        const e = (Math.exp(z[k] - all) - (y[r] === k ? 1 : 0)) / n;
        const from = k * (D + 1);
        for (let j = 0; j < D; j++) g[from + j] += e * row[j];
        g[from + D] += e;
      }
    }
    loss /= n;
    for (let k = 0; k < K; k++) for (let j = 0; j < D; j++) { const at = k * (D + 1) + j; loss += (lambda / 2) * W[at] * W[at]; g[at] += lambda * W[at]; }
    return { loss, g };
  };
  let W = new Float64Array(size);
  let now = objective(W);
  const memory = [];
  for (let step = 0; step < steps; step++) {
    if (Math.sqrt(dot(now.g, now.g)) < tolerance) break;
    const d = Float64Array.from(now.g);
    const alphas = [];
    for (const { s, t, rho } of [...memory].reverse()) { const a = rho * dot(s, d); alphas.push(a); for (let i = 0; i < size; i++) d[i] -= a * t[i]; }
    const last = memory.at(-1);
    const scale = last ? 1 / (last.rho * dot(last.t, last.t)) : 1;
    for (let i = 0; i < size; i++) d[i] *= scale;
    memory.forEach(({ s, t, rho }, m) => { const b = alphas[memory.length - 1 - m] - rho * dot(t, d); for (let i = 0; i < size; i++) d[i] += b * s[i]; });
    const slope = -dot(now.g, d);
    let rate = 1;
    let next, W2;
    for (let tries = 0; tries < 20; tries++, rate /= 2) {
      W2 = Float64Array.from(W, (x, i) => x - rate * d[i]);
      next = objective(W2);
      if (next.loss <= now.loss + 1e-4 * rate * slope) break;
    }
    if (!(next.loss < now.loss)) break;
    const s = minus(W2, W);
    const t = minus(next.g, now.g);
    const st = dot(s, t);
    if (st > 1e-12) { memory.push({ s, t, rho: 1 / st }); if (memory.length > 8) memory.shift(); }
    const gain = now.loss - next.loss;
    W = W2; now = next;
    if (gain < 1e-7) break;
  }
  return { loss: now.loss, logits: (row) => Array.from({ length: K }, (_, k) => score(row, W, k * (D + 1), D)) };
}

/** Ridge regression to one target column per class, for several penalties at once. Dense rows. */
export function ridge(rows, targets, lambdas) {
  const D = rows[0].length;
  const centre = mean(rows);
  const X = rows.map((r) => minus(r, centre));
  const K = targets[0].length;
  const middle = mean(targets);
  const A = Array.from({ length: D }, () => new Float64Array(D));
  const B = Array.from({ length: K }, () => new Float64Array(D));
  X.forEach((x, r) => {
    for (let i = 0; i < D; i++) { const xi = x[i]; const row = A[i]; for (let j = 0; j <= i; j++) row[j] += xi * x[j]; }
    for (let k = 0; k < K; k++) { const t = targets[r][k] - middle[k]; for (let i = 0; i < D; i++) B[k][i] += t * x[i]; }
  });
  const size = sum(A.map((r, i) => r[i])) / D;
  return lambdas.map((lambda) => {
    const L = cholesky(A.map((r, i) => { const c = Float64Array.from(r); c[i] += lambda * size + 1e-9; return c; }));
    const W = B.map((b) => solve(L, b));
    return { logits: (row) => { const x = minus(row, centre); return W.map((w, k) => dot(w, x) + middle[k]); } };
  });
}
