// Compare the same full vocabulary before and after quantization, independent
// of vocabulary trimming. Input is make-small-encoder.sh's NEW_FOLDER.
import { env, pipeline } from '@huggingface/transformers';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkFiles } from '../../scripts/lib/encoder.mjs';
import { items } from './lib/data.mjs';
import { dot } from './lib/measure.mjs';

const root = resolve(process.argv[2]);
const files = JSON.parse(readFileSync(new URL('./original-files.json', import.meta.url), 'utf8'));
checkFiles(join(root, 'original'), files);
env.allowRemoteModels = false;
env.localModelPath = root + '/';
const texts = items().flatMap((i) => [i.en, i.hi, i.roman]);
async function vectors(dtype) {
  const model = await pipeline('feature-extraction', 'original', { dtype });
  try {
    const rows = [];
    for (const text of texts) rows.push((await model('query: ' + text, { pooling: 'mean', normalize: true })).data);
    return rows;
  } finally { await model.dispose(); }
}
const full = await vectors('fp32');
const small = await vectors('q8');
const scores = full.map((v, i) => dot(v, small[i])).sort((a, b) => a - b);
const result = { captions: scores.length, minCosine: scores[0], medianCosine: scores[Math.floor(scores.length / 2)] };
console.log(result);
writeFileSync(new URL('./results/quantization.json', import.meta.url), JSON.stringify(result, null, 1) + '\n');
