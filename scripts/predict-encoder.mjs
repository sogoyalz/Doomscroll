// Sentence-embedding candidates for the evaluation harness (roadmap B12). Research only.
//
//   node scripts/predict-encoder.mjs DIR --split dev --model multilingual-e5-small --models FOLDER
//        --method describe|centroid|logreg [--accept 0.3] [--name NAME]
//
// describe: nearest topic description, no training. centroid: nearest average
// training Reel. logreg: logistic regression on the vectors. The last two learn
// from the `train` split only. Below --accept it stays silent; choose that on
// dev, never on test. FOLDER holds the files listed in encoder-models.json;
// they are checked against their pinned hashes and nothing is downloaded.
// Vectors stay in memory. Prints counts, never captions.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as N from './lib/encoder.mjs';
import { fail, flagsOf, openRun, shortHash, unknown } from './lib/prediction-run.mjs';
import { loadModule } from './lib/sheet.mjs';

const [dir, ...rest] = process.argv.slice(2);
const flag = flagsOf(rest);
const [split, id, folder, method] = ['--split', '--model', '--models', '--method'].map((name) => flag(name));
const accept = Number(flag('--accept', 0.3));
const known = JSON.parse(readFileSync(new URL('./encoder-models.json', import.meta.url), 'utf8'));
if (!dir || !['dev', 'test'].includes(split) || !Object.hasOwn(known, id ?? '') || !folder || !N.METHODS.includes(method))
  fail(`usage: predict-encoder.mjs DIR --split dev|test --model ${Object.keys(known).join('|')} --models FOLDER --method ${N.METHODS.join('|')}`);
if (!(accept >= 0 && accept <= 1)) fail('--accept must be between 0 and 1');
const spec = known[id];
try { N.checkFiles(join(folder, id), spec.files); } catch (error) { fail(error.message); }
const { inputs, train, write } = openRun(dir, split, flag('--name', `${id.toLowerCase()}-${method}`.slice(0, 41)));
if (method !== 'describe' && !train.length) fail('The train split is empty. Label more Reels first.');

const { env, pipeline } = await import('@huggingface/transformers');
env.allowRemoteModels = false;
env.localModelPath = resolve(folder);
const contract = await loadModule('src/shared/content-contract.ts');
const { modelText } = await loadModule('src/shared/model-labels.ts');
const encoder = await pipeline('feature-extraction', id, { dtype: 'q8' });
const embed = async (text) => Array.from((await encoder(spec.prefix + text, { pooling: 'mean', normalize: true })).data);

const models = { topic: null, tone: null, format: null };
if (method === 'describe') {
  const vectors = [];
  for (const words of Object.values(N.TOPIC_DESCRIPTIONS)) vectors.push(await embed(`A short video about ${words}.`));
  models.topic = N.nearest(Object.keys(N.TOPIC_DESCRIPTIONS), vectors);
} else {
  const rows = [];
  for (const g of train) {
    const text = modelText(inputs.get(g.id));
    if (text) rows.push({ gold: g, vector: await embed(text) });
  }
  for (const axis of Object.keys(models)) models[axis] = N.learn(method, rows.map((r) => ({ vector: r.vector, label: r.gold[axis] })).filter((r) => r.label));
  if (!models.topic) fail(`Fewer than two topics have ${N.MIN_SUPPORT} training Reels. Label more first.`);
}

const written = await write({
  engine: `${id}-${method}`, version: spec.revision,
  config: shortHash([accept, method, spec.files, Object.values(models).map((m) => m && [m.labels, m.weights])]),
  where: 'Node, not a browser',
}, async (input) => {
  const text = modelText(input);
  if (!text) return { topic: unknown('no-text'), tone: unknown('no-text'), format: unknown('not-measured'), language: unknown('not-measured') };
  const vector = await embed(text);
  const decide = (axis, fields) => {
    const { label, score, reason } = N.answer(models[axis], vector, accept);
    return label ? { status: 'known', ...fields(label), score, calibrated: false } : unknown(reason);
  };
  return {
    topic: decide('topic', (topic) => ({ group: contract.groupOf(topic), topic, secondary: [] })),
    tone: decide('tone', (tone) => ({ tone })),
    format: decide('format', (format) => ({ format })),
    language: unknown('not-measured'),
  };
});
await encoder.dispose();
console.log(`${train.length} training Reels available. Learned: ${Object.entries(models).filter(([, m]) => m).map(([axis, m]) => `${axis} (${m.labels.length})`).join(', ')}. ${written} predictions written.`);
