// A small learned baseline for the evaluation harness (roadmap B11).
//
//   node scripts/predict-baseline.mjs DIR --split dev [--accept 0.5] [--name tfidf]
//
// Trains TF-IDF + logistic regression on the `train` split of a dataset made
// with scripts/annotation.mjs, one model for topic and one for tone, and
// writes DIR/predictions-NAME-SPLIT.jsonl for scripts/evaluate.mjs. Labels of
// the split being predicted are never read. Below --accept it stays silent;
// choose that number on dev, never on test. Scores are not calibrated.
// Prints counts, never captions.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PREDICTION_SCHEMA } from './lib/evaluation.mjs';
import { loadModule } from './lib/sheet.mjs';
import { buildVocabulary, trainLogReg } from './lib/text-baseline.mjs';

const fail = (message) => { console.error(message); process.exit(1); };
const [dir, ...rest] = process.argv.slice(2);
const flag = (name, fallback) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : fallback);
const split = flag('--split');
const accept = Number(flag('--accept', 0.5));
const name = flag('--name', 'tfidf');
if (!dir || !['dev', 'test'].includes(split)) fail('usage: predict-baseline.mjs DIR --split dev|test [--accept 0.5] [--name tfidf]');
if (!(accept >= 0 && accept <= 1)) fail('--accept must be between 0 and 1');
if (!/^[a-z0-9][a-z0-9.-]{0,40}$/.test(name)) fail('A run name uses small letters, digits, dots and dashes.');
const out = join(dir, `predictions-${name}-${split}.jsonl`);
if (existsSync(out)) fail(`${out} already exists. Nothing was overwritten.`);

const L = await loadModule('src/shared/linear-model.ts');
const contract = await loadModule('src/shared/content-contract.ts');
const taskText = readFileSync(join(dir, 'tasks.json'));
const tasks = JSON.parse(taskText);
const { gold, splits } = JSON.parse(readFileSync(join(dir, 'gold.json'), 'utf8'));
const inputs = new Map(tasks.samples.map((s) => [s.id, { captionText: s.caption || null, hashtags: s.hashtags }]));
const train = gold.filter((g) => splits[g.id] === 'train' && inputs.has(g.id));
if (!train.length) fail('The train split is empty. Label more Reels first.');

const counts = train.map((g) => L.featureCounts(inputs.get(g.id)));
const { vocabulary, idf } = buildVocabulary(counts);
const X = counts.map((c) => L.vectorize(c, vocabulary, idf));
const fit = (axis) => {
  const labels = [...new Set(train.map((g) => g[axis]))].sort();
  const y = train.map((g) => labels.indexOf(g[axis]));
  return L.validateModel({
    format: L.LINEAR_MODEL_FORMAT, labels, features: L.DEFAULT_FEATURES, vocabulary, idf,
    ...trainLogReg(X, y, labels.length, idf.length, L.softmax), temperature: 1,
  });
};
const models = { topic: fit('topic'), tone: fit('tone') };
const unknown = (reason) => ({ status: 'unknown', reason });
const decide = (model, input, known) => {
  if (!input.captionText && !input.hashtags.length) return unknown('no-text');
  const { label, probability, outOfVocabulary } = L.predict(model, input, accept);
  if (outOfVocabulary) return unknown('not-recognized');
  if (label === null) return unknown('weak-evidence');
  if (label === 'no-clear-subject') return unknown('no-clear-subject');
  return { status: 'known', ...known(label), score: probability, calibrated: false };
};

const lines = [{ schema: PREDICTION_SCHEMA, run: {
  engine: 'tfidf-logreg', version: '1',
  config: createHash('sha256').update(JSON.stringify([accept, models])).digest('hex').slice(0, 12),
  dataset: createHash('sha256').update(taskText).digest('hex'), split, where: 'Node, not a browser',
} }];
for (const { id } of tasks.samples) {
  if (splits[id] !== split) continue;
  const input = inputs.get(id);
  const started = performance.now();
  const labels = {
    topic: decide(models.topic, input, (topic) => ({ group: contract.groupOf(topic), topic, secondary: [] })),
    tone: decide(models.tone, input, (tone) => ({ tone })),
    format: unknown('not-measured'),
    language: unknown('not-measured'),
  };
  lines.push({ id, labels, ms: Math.round((performance.now() - started) * 1000) / 1000 });
}
writeFileSync(out, lines.map((line) => JSON.stringify(line)).join('\n') + '\n', { mode: 0o600 });
console.log(`Trained on ${train.length} labelled Reels (${models.topic.labels.length} topics, ${models.tone.labels.length} tones). ${lines.length - 1} predictions written.`);
