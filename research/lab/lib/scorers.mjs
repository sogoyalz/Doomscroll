// Ways to give every topic a number. Each takes training samples and returns
//   { labels, logits(sample) → number per label, reason?(sample, label) }
// Candidates (candidates.mjs) turn that into an answer. A scorer sees only the
// samples it is handed, so what it can learn is what the caller allows.
import { NO_TOPIC } from './data.mjs';
import { NEAR, NO_SUBJECT, notSentence, ONE, sentence, SEVERAL } from './descriptions.mjs';
import { foldsOf } from './folds.mjs';
import { argmax, cholesky, dot, forward, logistic, logSumExp, mean, minus, ridge, sum, unit } from './math.mjs';

/** How far cosines are spread before they become shares. The E5 models were trained with this. */
export const SPREAD = 100;
/** The same after centring, where cosines differ much more. Not fitted. */
export const CENTRED_SPREAD = 15;

const labelsOf = (train) => [...new Set(train.map((s) => s.gold.topic))].sort();
const byLabel = (train, labels) => labels.map((l) => train.filter((s) => s.gold.topic === l));

/** The option that gets most topics right inside the training samples. Ties go to the earlier one. */
export function choose(train, options, build, folds = 3) {
  const right = options.map(() => 0);
  for (const { train: a, test: b } of foldsOf(train, folds, 7)) {
    const models = build(a, options);
    models.forEach((m, i) => { for (const s of b) if (m.labels[argmax(m.logits(s))] === s.gold.topic) right[i]++; });
  }
  return options[argmax(right)];
}

// --- Descriptions only ------------------------------------------------------

/** `centred` removes the average caption and the average description. It reads training texts, never their labels. `average` joins the sentences of a topic instead of taking the nearest. */
export function describe({ words = ONE, contrast = null, weight = 1, centred = false, average = false }) {
  return (train, ctx) => {
    const topics = Object.keys(ONE);
    const labels = [...topics, NO_TOPIC];
    const lines = topics.map((t) => [words[t]].flat().map((w) => ctx.vector(sentence(w)))).concat([[ctx.vector(sentence(NO_SUBJECT))]]);
    const against = topics.map((t) => (contrast === 'not' ? [ctx.vector(notSentence(ONE[t]))] : contrast === 'near' ? NEAR[t].map((w) => ctx.vector(sentence(w))) : [])).concat([[]]);
    const middle = centred ? mean(lines.flat()) : null;
    const texts = centred ? mean(train.map((s) => ctx.vector(s.text))) : null;
    const place = (v) => (centred ? unit(minus(v, middle)) : v);
    const pro = lines.map((list) => (average ? [unit(mean(list.map(place)))] : list.map(place)));
    const con = against.map((list) => list.map(place));
    const best = (x, list) => Math.max(...list.map((c) => dot(x, c)));
    const spread = centred ? CENTRED_SPREAD : SPREAD;
    return {
      labels,
      logits: (s) => {
        const v = ctx.vector(s.text);
        const x = centred ? unit(minus(v, texts)) : v;
        const off = con.map((list) => (list.length ? weight * best(x, list) : null));
        // The line for no subject has no opposite. It pays the average price, or it would always win.
        const usual = contrast ? sum(off.filter((o) => o !== null)) / topics.length : 0;
        return pro.map((list, i) => spread * (best(x, list) - (off[i] ?? usual)));
      },
      reason: (_, label) => `closest in meaning to the description of ${label}`,
    };
  };
}
describe.texts = () => [...Object.keys(ONE).flatMap((t) => [sentence(ONE[t]), notSentence(ONE[t]), ...SEVERAL[t].map(sentence), ...NEAR[t].map(sentence)]), sentence(NO_SUBJECT)];

// --- Few examples -----------------------------------------------------------

/** Average training caption per topic. `pull` counts the description as that many extra examples. */
export function prototypes({ pull = 0, centred = true }) {
  const build = (train, pulls, ctx) => {
    const labels = labelsOf(train);
    const texts = centred ? mean(train.map((s) => ctx.vector(s.text))) : null;
    const place = (s) => (centred ? unit(minus(ctx.vector(s.text), texts)) : ctx.vector(s.text));
    const totals = byLabel(train, labels).map((list) => { const m = mean(list.map(place)); return { m, n: list.length }; });
    const topics = Object.keys(ONE);
    const sides = topics.map((t) => mean(SEVERAL[t].map((w) => ctx.vector(sentence(w)))));
    const middle = mean(sides);
    const described = new Map(topics.map((t, i) => [t, unit(minus(sides[i], middle))]));
    return pulls.map((p) => {
      const centres = totals.map(({ m, n }, i) => {
        const d = described.get(labels[i]);
        return unit(d && p ? m.map((x, j) => (n * x + p * d[j]) / (n + p)) : m);
      });
      return { labels, logits: (s) => { const x = place(s); return centres.map((c) => (centred ? CENTRED_SPREAD : SPREAD) * dot(x, c)); }, centres, place,
        reason: (_, label) => `closest to the average training caption of ${label}` };
    });
  };
  return (train, ctx) => {
    if (!Array.isArray(pull)) return build(train, [pull], ctx)[0];
    const best = choose(train, pull, (rows, options) => build(rows, options, ctx));
    return { ...build(train, [best], ctx)[0], setting: best };
  };
}

export function neighbours({ k = [1, 3, 5, 10, 20] }) {
  const build = (train, sizes, ctx) => {
    const labels = labelsOf(train);
    const middle = mean(train.map((s) => ctx.vector(s.text)));
    const place = (s) => unit(minus(ctx.vector(s.text), middle));
    const points = train.map((s) => ({ v: place(s), at: labels.indexOf(s.gold.topic) }));
    return sizes.map((size) => ({
      labels,
      logits: (s) => {
        const x = place(s);
        const near = points.map((p) => [dot(x, p.v), p.at]).sort((a, b) => b[0] - a[0]).slice(0, size);
        const votes = labels.map(() => 1e-3);
        for (const [c, at] of near) votes[at] += Math.exp(5 * c);
        const all = sum(votes);
        return votes.map((v) => Math.log(v / all));
      },
      reason: (_, label) => `most of the ${size} nearest training captions are ${label}`,
    }));
  };
  return (train, ctx) => {
    const sizes = [k].flat();
    const best = sizes.length > 1 ? choose(train, sizes, (rows, options) => build(rows, options, ctx)) : sizes[0];
    return { ...build(train, [best], ctx)[0], setting: best };
  };
}

// --- Learned heads ----------------------------------------------------------

/** Vectors with the shared part removed and an average length of one. */
export function standard(vectors) {
  const middle = mean(vectors);
  const moved = vectors.map((v) => minus(v, middle));
  const size = sum(moved.map((v) => Math.sqrt(dot(v, v)))) / moved.length || 1;
  return { rows: moved.map((v) => v.map((x) => x / size)), place: (v) => minus(v, middle).map((x) => x / size) };
}

export function ridgeHead({ lambda = [0.3, 1, 3, 10], spread = 8 }) {
  const build = (train, lambdas, ctx) => {
    const labels = labelsOf(train);
    const rows = train.map((s) => ctx.vector(s.text));
    const targets = train.map((s) => labels.map((l) => (l === s.gold.topic ? 1 : 0)));
    return ridge(rows, targets, lambdas).map((m) => ({ labels, logits: (s) => m.logits(ctx.vector(s.text)).map((x) => spread * x), reason: (_, label) => `learned from training captions of ${label}` }));
  };
  return (train, ctx) => {
    const list = [lambda].flat();
    const best = list.length > 1 ? choose(train, list, (rows, options) => build(rows, options, ctx)) : list[0];
    return { ...build(train, [best], ctx)[0], setting: best };
  };
}

/** Ridge that also learns from the descriptions, each counted as `copies` captions. Both kinds of text are centred on their own average first. */
export function taughtByDescriptions({ copies = [0.5, 1, 2, 4], lambda = 1 }) {
  const build = (train, all, ctx) => {
    const labels = labelsOf(train);
    const vectors = train.map((s) => ctx.vector(s.text));
    const texts = mean(vectors);
    const lines = labels.filter((l) => SEVERAL[l]).flatMap((l) => SEVERAL[l].map((w) => ({ l, v: ctx.vector(sentence(w)) })));
    const middle = mean(lines.map((d) => d.v));
    const target = (l) => labels.map((x) => (x === l ? 1 : 0));
    return all.map((c) => {
      // A row weighted by w is the row and its target times the root of w.
      const w = Math.sqrt(c);
      const rows = [...vectors.map((v) => minus(v, texts)), ...lines.map((d) => minus(d.v, middle).map((x) => w * x))];
      const targets = [...train.map((s) => target(s.gold.topic)), ...lines.map((d) => target(d.l).map((x) => w * x))];
      const [m] = ridge(rows, targets, [lambda]);
      return { labels, logits: (s) => m.logits(minus(ctx.vector(s.text), texts)).map((x) => 8 * x), reason: (_, label) => `learned from training captions and descriptions of ${label}` };
    });
  };
  return (train, ctx) => { const best = choose(train, copies, (rows, options) => build(rows, options, ctx)); return { ...build(train, [best], ctx)[0], setting: best }; };
}

/** Softmax head for one axis of the labels, on sentence vectors. */
export function softmaxHead({ lambda = [1e-4, 1e-3], axis = 'topic' }) {
  const build = (train, lambdas, ctx) => {
    const labels = [...new Set(train.map((s) => s.gold[axis]))].sort();
    const { rows, place } = standard(train.map((s) => ctx.vector(s.text)));
    const y = train.map((s) => labels.indexOf(s.gold[axis]));
    return lambdas.map((l) => {
      const m = logistic(rows, y, labels.length, rows[0].length, { lambda: l });
      return { labels, logits: (s) => m.logits(place(ctx.vector(s.text))), reason: (_, label) => `learned from training captions of ${label}` };
    });
  };
  return (train, ctx) => {
    const list = [lambda].flat();
    const best = list.length > 1 ? choose(train, list, (rows, options) => build(rows, options, ctx)) : list[0];
    return { ...build(train, [best], ctx)[0], setting: best };
  };
}

/** First the broad group, then the topic inside it. Logits are log(share of group × share inside). */
export function twoSteps({ lambda = 3e-4 }) {
  return (train, ctx) => {
    const groupOf = (t) => (t === NO_TOPIC ? NO_TOPIC : ctx.groupOf(t));
    const upper = softmaxHead({ lambda, axis: 'topic' })(train.map((s) => ({ ...s, gold: { ...s.gold, topic: groupOf(s.gold.topic) } })), ctx);
    const inside = new Map(upper.labels.map((g) => {
      const rows = train.filter((s) => groupOf(s.gold.topic) === g);
      return [g, new Set(rows.map((s) => s.gold.topic)).size > 1 ? softmaxHead({ lambda })(rows, ctx) : { labels: [rows[0].gold.topic], logits: () => [0] }];
    }));
    const labels = labelsOf(train);
    return {
      labels,
      logits: (s) => {
        const g = upper.logits(s);
        const all = logSumExp(g);
        const out = new Array(labels.length);
        upper.labels.forEach((name, i) => {
          const model = inside.get(name);
          const z = model.logits(s);
          const total = logSumExp(z);
          model.labels.forEach((l, j) => { out[labels.indexOf(l)] = g[i] - all + z[j] - total; });
        });
        return out;
      },
      reason: (_, label) => `first the group, then ${label} inside it`,
    };
  };
}

/**
 * Sparse rows (column → value) in as many columns as there are rows, with
 * every dot product kept. A linear model with an L2 penalty is exactly the same
 * on both, and far quicker here: hundreds of columns instead of 30,000.
 */
export function compact(sparse) {
  const where = new Map();
  sparse.forEach((x, r) => { for (const [c, v] of x) { if (!where.has(c)) where.set(c, []); where.get(c).push([r, v]); } });
  const products = (x) => { const out = new Float64Array(sparse.length); for (const [c, v] of x) for (const [r, w] of where.get(c) ?? []) out[r] += v * w; return out; };
  const gram = sparse.map((x, r) => { const g = products(x); g[r] += 1e-8; return g; });
  const L = cholesky(gram);
  return { rows: L, place: (x) => forward(L, products(x)) };
}

/** TF-IDF with softmax regression. `keep` picks word features, letter features, or both. */
export function wordHead({ keep = 'both', lambda = [1e-4, 1e-3], axis = 'topic' }) {
  const wanted = (feature) => keep === 'both' || (keep === 'letters') === feature.startsWith('c:');
  const build = (train, lambdas, ctx) => {
    const count = (s) => (s.features ??= ctx.features(s.input));
    const pick = (s) => new Map([...count(s)].filter(([f]) => wanted(f)));
    const labels = [...new Set(train.map((s) => s.gold[axis]))].sort();
    const { vocabulary, idf } = ctx.vocabulary(train.map(pick));
    const columns = (s) => ctx.vectorize(pick(s), vocabulary, idf);
    const { rows, place } = compact(train.map(columns));
    const y = train.map((s) => labels.indexOf(s.gold[axis]));
    return lambdas.map((l) => {
      const m = logistic(rows, y, labels.length, rows.length, { lambda: l });
      return { labels, logits: (s) => m.logits(place(columns(s))), empty: (s) => columns(s).size === 0, reason: (_, label) => `words and letter groups seen in training captions of ${label}` };
    });
  };
  return (train, ctx) => {
    const list = [lambda].flat();
    const best = list.length > 1 ? choose(train, list, (rows, options) => build(rows, options, ctx)) : list[0];
    return { ...build(train, [best], ctx)[0], setting: best };
  };
}

/** Average of the log shares of several scorers that know the same labels. */
export function blend(parts) {
  return (train, ctx) => {
    const models = parts.map((p) => p(train, ctx));
    const { labels } = models[0];
    return {
      labels,
      logits: (s) => {
        const all = models.map((m) => { const z = m.logits(s); const total = logSumExp(z); return new Map(m.labels.map((l, i) => [l, z[i] - total])); });
        return labels.map((l) => sum(all.map((m) => m.get(l) ?? -20)) / all.length);
      },
      reason: (_, label) => `meaning and words together point to ${label}`,
    };
  };
}

/** One yes-or-no ridge per topic, taught with main and secondary topics. Not shares: near 1 is yes. */
export function oneEach({ lambda = 1 }) {
  return (train, ctx) => {
    const labels = [...new Set(train.flatMap((s) => [s.gold.topic, ...s.gold.secondary]))].sort();
    const targets = train.map((s) => labels.map((l) => (l === s.gold.topic || s.gold.secondary.includes(l) ? 1 : 0)));
    const [m] = ridge(train.map((s) => ctx.vector(s.text)), targets, [lambda]);
    return { labels, logits: (s) => m.logits(ctx.vector(s.text)), reason: (_, label) => `learned from captions that have ${label} as any of their topics` };
  };
}
