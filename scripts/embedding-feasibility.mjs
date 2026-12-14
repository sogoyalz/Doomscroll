// Bounded feasibility check for a sentence-embedding classifier. Research only:
// nothing here is bundled, and no model file is committed.
//
//   node scripts/embedding-feasibility.mjs --model Xenova/all-MiniLM-L6-v2 --cache <dir> [--download]
//          [--prefix "query: "] [--json out.json]
//
// Classifies by cosine similarity between the caption and a short description
// of each category (the same descriptions the zero-shot build uses), and
// abstains below a similarity margin. The margin is chosen on the dev
// benchmark only and then applied unchanged to the holdout benchmark.
//
// Measures, in Node on this machine's CPU (onnxruntime-node, not the browser's
// WASM or WebGPU backends, which are slower and faster respectively):
// cold load time, resident memory added, and per-caption latency.
//
// Both benchmarks are developer-written captions. Accuracy here says whether
// known failure patterns are handled, not how the model does on real feeds.
// --download fetches the model from the public model hub into --cache; without
// it the script runs only from files already there.
import { readFileSync, writeFileSync } from 'node:fs';
import { loadModule } from './lib/sheet.mjs';

const args = process.argv.slice(2);
const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const MODEL = value('--model');
const CACHE = value('--cache');
const PREFIX = value('--prefix') ?? '';
if (!MODEL || !CACHE) {
  console.error('Usage: node scripts/embedding-feasibility.mjs --model <id> --cache <dir> [--download] [--prefix "query: "] [--json out.json]');
  process.exit(1);
}

const { env, pipeline } = await import('@huggingface/transformers');
// Downloads land in the cache in the same layout local loading reads, so the
// timed run (without --download) loads from disk with the network disabled.
env.cacheDir = CACHE;
env.localModelPath = CACHE;
env.allowRemoteModels = args.includes('--download');
env.allowLocalModels = !args.includes('--download');

const M = await loadModule('src/shared/model-labels.ts');
const C = await loadModule('src/shared/classifier.ts');

const rssBefore = process.memoryUsage().rss;
const t0 = performance.now();
const embed = await pipeline('feature-extraction', MODEL, { dtype: 'q8' });
const loadMs = performance.now() - t0;
const rssAfterLoad = process.memoryUsage().rss;

async function vector(text) {
  const out = await embed(PREFIX + text, { pooling: 'mean', normalize: true });
  return Array.from(out.data);
}
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

const LABELS = { ...M.TONE_LABELS, ...M.TOPIC_LABELS };
const labelVectors = {};
for (const [key, description] of Object.entries(LABELS)) labelVectors[key] = await vector(`A short video about ${description}.`);

function decide(v, margin) {
  const ranked = Object.entries(labelVectors).map(([k, lv]) => [k, dot(v, lv)]).sort((a, b) => b[1] - a[1]);
  const [[top, s1], [, s2]] = ranked;
  return s1 - s2 >= margin ? top : 'neutral';
}

const latencies = [];
async function score(examples) {
  const vs = [];
  for (const e of examples) {
    const text = M.modelText(e) || '';
    const t = performance.now();
    vs.push(text ? await vector(text) : null);
    latencies.push(performance.now() - t);
  }
  return vs;
}
const read = (split) => JSON.parse(readFileSync(`tests/fixtures/model/benchmark-${split}.json`, 'utf8'));
const dev = read('dev');
const holdout = read('holdout');
const devV = await score(dev);
const holdV = await score(holdout);
const accuracy = (examples, vs, margin) =>
  examples.filter((e, i) => (vs[i] ? decide(vs[i], margin) : 'neutral') === e.category).length / examples.length;

const margins = [0, 0.005, 0.01, 0.02, 0.03, 0.05, 0.08];
const best = margins.map((m) => ({ m, acc: accuracy(dev, devV, m) })).sort((a, b) => b.acc - a.acc || a.m - b.m)[0];
const rules = (examples) => examples.filter((e) => (C.classify(e)?.category ?? 'neutral') === e.category).length / examples.length;

// Romanised Hindi and Devanagari probes, written for this check. They show
// whether the model maps the phrases near the right description at all; the
// expected labels are the author's, and eight sentences are not an accuracy
// measurement.
const PROBES = [
  ['दिल टूट गया, अब कुछ अच्छा नहीं लगता', 'breakup'],
  ['dil toot gaya yaar, ab kuch accha nahi lagta', 'breakup'],
  ['आज बहुत उदास हूँ', 'sad'],
  ['aaj bahut udas hu', 'sad'],
  ['exam ki tension se neend nahi aa rahi', 'anxious'],
  ['मुझे बहुत गुस्सा आ रहा है', 'angry'],
  ['ghar pe banaya paneer butter masala', 'food'],
  ['cricket match ka last over dekho', 'sports'],
];
const probeResults = [];
for (const [text, expected] of PROBES) {
  const got = decide(await vector(text), best.m);
  probeResults.push({ expected, got, rules: C.classify({ captionText: text, hashtags: [], audioName: null })?.category ?? 'neutral' });
}

latencies.sort((a, b) => a - b);
const report = {
  model: MODEL,
  dtype: 'q8',
  runtime: `node ${process.version}, onnxruntime-node (CPU)`,
  coldLoadMs: Math.round(loadMs),
  rssAddedMB: Math.round((rssAfterLoad - rssBefore) / 1e6),
  latencyMs: { median: +latencies[Math.floor(latencies.length / 2)].toFixed(1), p95: +latencies[Math.floor(latencies.length * 0.95)].toFixed(1) },
  marginChosenOnDev: best.m,
  accuracy: {
    dev: { embedding: best.acc, rules: rules(dev), n: dev.length },
    holdout: { embedding: accuracy(holdout, holdV, best.m), rules: rules(holdout), n: holdout.length },
  },
  probes: {
    embeddingCorrect: probeResults.filter((p) => p.got === p.expected).length,
    rulesCorrect: probeResults.filter((p) => p.rules === p.expected).length,
    n: probeResults.length,
    detail: probeResults,
  },
};
console.log(JSON.stringify(report, null, 2));
const out = value('--json');
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
