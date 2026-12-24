// The registry. A candidate says what it needs and what its score means, and
// makes a model with fit(trainSamples) and predict(samples). Every prediction:
//   { scores, topic, reason, secondary, tone, format, confidence, confidenceKind, reasons }
// `topic` is null when it stays silent, and `reason` then says why.
import { NO_TOPIC } from './data.mjs';
import { foldsOf } from './folds.mjs';
import { argmax, softmax } from './math.mjs';
import * as S from './scorers.mjs';
import { NOTHING, SEVERAL } from './descriptions.mjs';

export const NEEDS = ['texts', 'labels', 'encoder'];
/** What a confidence is. None of them is a calibrated probability. */
export const KINDS = ['heuristic', 'similarity', 'share'];

/** Fewer examples of a tone or format than this, and it is not learned. */
const LEAST = 5;
const withEnough = (train, axis) => {
  const rows = train.filter((s) => s.gold[axis] && s.gold[axis] !== 'unknown');
  const n = new Map();
  for (const s of rows) n.set(s.gold[axis], (n.get(s.gold[axis]) ?? 0) + 1);
  const kept = rows.filter((s) => n.get(s.gold[axis]) >= LEAST);
  return new Set(kept.map((s) => s.gold[axis])).size > 1 ? kept : null;
};

/** The answer a scorer gives when it always takes its best label. */
export function read(model, sample, kind, accept = 0) {
  const empty = { scores: {}, topic: null, secondary: [], tone: null, format: null, confidence: 0, confidenceKind: kind, reasons: [] };
  if (!sample.text) return { ...empty, reason: 'no-text' };
  if (model.empty?.(sample)) return { ...empty, reason: 'not-recognized' };
  const shares = softmax(model.logits(sample));
  const at = argmax(shares);
  const label = model.labels[at];
  const silent = label === NO_TOPIC ? NO_TOPIC : shares[at] < accept ? 'weak-evidence' : null;
  return { ...empty, scores: Object.fromEntries(model.labels.map((l, i) => [l, shares[i]])), topic: silent ? null : label, reason: silent,
    confidence: shares[at], reasons: model.reason ? [model.reason(sample, label)] : [] };
}

const simple = (id, about, needs, confidenceKind, scorer) => ({
  id, about, needs, confidenceKind, scorer,
  make: (ctx, { accept = 0 } = {}) => {
    let model;
    return {
      fit(train) { model = scorer(train, ctx); return this; },
      predict: (samples) => samples.map((s) => read(model, s, confidenceKind, accept)),
    };
  },
});

const meaning = S.softmaxHead({});
const list = [
  {
    id: 'rules', about: 'the word lists of the extension, unchanged', needs: [], confidenceKind: 'heuristic',
    make: (ctx) => ({
      fit() { return this; },
      predict: (samples) => samples.map((s) => {
        const { labels, terms, topic: legacy } = ctx.rules(s.input);
        const { topic, tone } = labels;
        const known = topic.status === 'known';
        return { scores: known && topic.topic ? { [topic.topic]: topic.score ?? 0 } : {}, topic: known ? topic.topic : null, legacy, group: known ? topic.group : null,
          reason: known ? null : topic.reason, secondary: known ? topic.secondary : [], tone: tone.status === 'known' ? { label: tone.tone, score: tone.score ?? 0 } : null,
          format: null, confidence: known ? topic.score ?? 0 : 0, confidenceKind: 'heuristic', reasons: terms.map((t) => `word list: ${t}`) };
      }),
    }),
  },
  simple('words', 'TF-IDF of words and pairs, softmax regression', ['labels'], 'share', S.wordHead({ keep: 'words' })),
  simple('letters', 'TF-IDF of 3 to 5 letters, softmax regression', ['labels'], 'share', S.wordHead({ keep: 'letters' })),
  simple('words-letters', 'both kinds of TF-IDF features', ['labels'], 'share', S.wordHead({ keep: 'both' })),
  simple('describe', 'one sentence per topic, as in the E5 test build', ['encoder'], 'similarity', S.describe({})),
  simple('describe-several', 'four sentences per topic, nearest one counts', ['encoder'], 'similarity', S.describe({ words: SEVERAL })),
  simple('describe-not', 'one sentence minus "not about X"', ['encoder'], 'similarity', S.describe({ contrast: 'not' })),
  simple('describe-centred', 'four sentences, average caption and description removed', ['encoder', 'texts'], 'similarity', S.describe({ words: SEVERAL, centred: true })),
  simple('describe-average', 'the same, but the four sentences are averaged', ['encoder', 'texts'], 'similarity', S.describe({ words: SEVERAL, centred: true, average: true })),
  simple('describe-near', 'describe-centred minus half the closeness to neighbouring subjects', ['encoder', 'texts'], 'similarity', S.describe({ words: SEVERAL, centred: true, contrast: 'near', weight: 0.5 })),
  simple('centroid-raw', 'average training caption, as in predict-encoder.mjs', ['encoder', 'labels'], 'similarity', S.prototypes({ centred: false })),
  simple('centroid', 'average training caption, shared part removed', ['encoder', 'labels'], 'similarity', S.prototypes({})),
  simple('mix', 'description and examples averaged, balance learned', ['encoder', 'labels'], 'similarity', S.prototypes({ pull: [0, 1, 2, 5, 10, 20] })),
  simple('neighbours', 'nearest training captions, number learned', ['encoder', 'labels'], 'share', S.neighbours({})),
  simple('ridge', 'ridge regression on sentence vectors', ['encoder', 'labels'], 'share', S.ridgeHead({})),
  simple('softmax', 'softmax regression on sentence vectors', ['encoder', 'labels'], 'share', meaning),
  simple('two-steps', 'group first, then topic inside it', ['encoder', 'labels'], 'share', S.twoSteps({})),
  simple('ridge-described', 'ridge that also learns from the four descriptions', ['encoder', 'labels'], 'share', S.taughtByDescriptions({})),
  simple('blend', 'mix and ridge averaged', ['encoder', 'labels'], 'share', S.blend([S.prototypes({ pull: 5 }), S.ridgeHead({ lambda: 1 })])),
  simple('blend-words', 'mix and TF-IDF averaged', ['encoder', 'labels'], 'share', S.blend([S.prototypes({ pull: 5 }), S.wordHead({ lambda: 1e-3 })])),
  {
    id: 'heads', about: 'separate softmax heads for topic, tone and format', needs: ['encoder', 'labels'], confidenceKind: 'share',
    make: (ctx) => {
      const models = {};
      return {
        fit(train) {
          models.topic = S.softmaxHead({ lambda: 3e-4 })(train, ctx);
          for (const axis of ['tone', 'format']) { const rows = withEnough(train, axis); models[axis] = rows && S.softmaxHead({ lambda: 3e-4, axis })(rows, ctx); }
          return this;
        },
        predict: (samples) => samples.map((s) => {
          const out = read(models.topic, s, 'share');
          if (!s.text) return out;
          for (const axis of ['tone', 'format']) if (models[axis]) {
            const shares = softmax(models[axis].logits(s));
            const at = argmax(shares);
            out[axis] = { label: models[axis].labels[at], score: shares[at] };
          }
          return out;
        }),
      };
    },
  },
  ...[['any-topic', 'one yes-or-no per topic, one shared limit for secondary topics', false], ['any-topic-each', 'the same, with a limit per topic', true]].map(([id, about, each]) => ({
    id, about, needs: ['encoder', 'labels'], confidenceKind: 'share',
    make: (ctx) => {
      let model, limit;
      const extra = (m, s, z) => { const main = argmax(z); return m.labels.filter((l, i) => i !== main && l !== NO_TOPIC && z[i] >= limit(l)); };
      return {
        fit(train) {
          // Limits come from captions the inner model did not see.
          const seen = [];
          for (const { train: a, test: b } of foldsOf(train, 3, 11)) {
            const inner = S.oneEach({})(a, ctx);
            for (const s of b) { const z = inner.logits(s); const main = argmax(z); inner.labels.forEach((l, i) => { if (i !== main) seen.push({ l, z: z[i], yes: l === s.gold.topic || s.gold.secondary.includes(l) }); }); }
          }
          const steps = [0.08, 0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4];
          const best = (rows) => {
            const f = steps.map((t) => { const hit = rows.filter((r) => r.z >= t); const tp = hit.filter((r) => r.yes).length; const want = rows.filter((r) => r.yes).length; return tp ? (2 * tp) / (hit.length + want) : 0; });
            return Math.max(...f) > 0 ? steps[argmax(f)] : 1;
          };
          const shared = best(seen);
          const own = each ? new Map([...new Set(seen.map((r) => r.l))].map((l) => [l, best(seen.filter((r) => r.l === l))])) : null;
          limit = (l) => own?.get(l) ?? shared;
          model = S.oneEach({})(train, ctx);
          return this;
        },
        predict: (samples) => samples.map((s) => {
          if (!s.text) return read(model, s, 'share');
          const z = model.logits(s);
          const out = read({ ...model, logits: () => z.map((x) => 8 * x) }, s, 'share');
          return { ...out, secondary: out.topic ? extra(model, s, z) : [] };
        }),
      };
    },
  })),
];

export const CANDIDATES = new Map();
export function register(candidate) {
  const { id, about, needs, confidenceKind, make } = candidate;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id ?? '') || CANDIDATES.has(id)) throw new Error(`a candidate needs its own short id: ${id}`);
  if (!about || !Array.isArray(needs) || needs.some((n) => !NEEDS.includes(n))) throw new Error(`${id}: say what it is and what it needs`);
  if (!KINDS.includes(confidenceKind)) throw new Error(`${id}: confidence must be one of ${KINDS.join(', ')}`);
  if (typeof make !== 'function') throw new Error(`${id}: make(ctx) is missing`);
  CANDIDATES.set(id, Object.freeze({
    ...candidate,
    // A Reel without words teaches nothing about words, and real datasets have many.
    make: (ctx, settings) => {
      const model = make(ctx, settings);
      return { fit(train) { model.fit(train.filter((s) => s.text)); return this; }, predict: (samples) => model.predict(samples) };
    },
  }));
}
list.forEach(register);

/** Every fixed sentence a candidate may ask the encoder about. */
export const fixedTexts = () => [...S.describe.texts(), ...NOTHING];

/** A lab prediction in the form scripts/evaluate.mjs accepts. */
export function toLabels(p, groupOf) {
  const unknown = (reason) => ({ status: 'unknown', reason });
  const score = (x) => Math.min(1, Math.max(0, x));
  const blank = p.reason === 'no-text';
  const axis = (name) => (p[name] ? { status: 'known', [name]: p[name].label, score: score(p[name].score), calibrated: false } : unknown(blank ? 'no-text' : 'not-measured'));
  const topic = p.topic
    ? { status: 'known', group: groupOf(p.topic), topic: p.topic, secondary: p.secondary, score: score(p.confidence), calibrated: false }
    : p.group ? { status: 'known', group: p.group, topic: null, secondary: p.secondary, score: null, calibrated: false } : unknown(p.reason);
  return { topic, tone: axis('tone'), format: axis('format'), language: unknown('not-measured') };
}
