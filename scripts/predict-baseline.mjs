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
import { answered } from './lib/annotation.mjs';
import { fail, flagsOf, openRun, shortHash, unknown } from './lib/prediction-run.mjs';
import { loadModule } from './lib/sheet.mjs';
import { buildVocabulary, trainLogReg } from './lib/text-baseline.mjs';

const [dir, ...rest] = process.argv.slice(2);
const flag = flagsOf(rest);
const split = flag('--split');
const accept = Number(flag('--accept', 0.5));
if (!dir || !['dev', 'test'].includes(split)) fail('usage: predict-baseline.mjs DIR --split dev|test [--accept 0.5] [--name tfidf]');
if (!(accept >= 0 && accept <= 1)) fail('--accept must be between 0 and 1');
const { inputs, train, write } = openRun(dir, split, flag('--name', 'tfidf'));
if (!train.length) fail('The train split is empty. Label more Reels first.');

const L = await loadModule('src/shared/linear-model.ts');
const contract = await loadModule('src/shared/content-contract.ts');
const counts = train.map((g) => L.featureCounts(inputs.get(g.id)));
const { vocabulary, idf } = buildVocabulary(counts);
const X = counts.map((c) => L.vectorize(c, vocabulary, idf));
const fit = (axis) => {
  // A question the person left open teaches nothing.
  const used = train.flatMap((g, i) => (answered(g, axis) === null ? [] : [i]));
  const labels = [...new Set(used.map((i) => train[i][axis]))].sort();
  if (!labels.length) fail(`No training Reel has a ${axis}. Label more Reels first.`);
  const y = used.map((i) => labels.indexOf(train[i][axis]));
  return L.validateModel({
    format: L.LINEAR_MODEL_FORMAT, labels, features: L.DEFAULT_FEATURES, vocabulary, idf,
    ...trainLogReg(used.map((i) => X[i]), y, labels.length, idf.length, L.softmax), temperature: 1,
  });
};
const models = { topic: fit('topic'), tone: fit('tone') };
const decide = (model, input, known) => {
  if (!input.captionText && !input.hashtags.length) return unknown('no-text');
  const { label, probability, outOfVocabulary } = L.predict(model, input, accept);
  if (outOfVocabulary) return unknown('not-recognized');
  if (label === null) return unknown('weak-evidence');
  if (label === 'no-clear-subject') return unknown('no-clear-subject');
  return { status: 'known', ...known(label), score: probability, calibrated: false };
};

const written = await write({ engine: 'tfidf-logreg', version: '1', config: shortHash([accept, models]), where: 'Node, not a browser' }, (input) => ({
  topic: decide(models.topic, input, (topic) => ({ group: contract.groupOf(topic), topic, secondary: [] })),
  tone: decide(models.tone, input, (tone) => ({ tone })),
  format: unknown('not-measured'),
  language: unknown('not-measured'),
}));
console.log(`Trained on ${train.length} labelled Reels (${models.topic.labels.length} topics, ${models.tone.labels.length} tones). ${written} predictions written.`);
