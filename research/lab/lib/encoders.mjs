// Sentence encoders for the lab: `open(name, { models })` gives
//   { id, version, embed(text) → Promise<number[]>, close() }
// To add one, pin it in scripts/encoder-models.json, or pass the path of a
// module that exports `open` with the same result. Nothing is downloaded.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkFiles, pinnedEncoders } from '../../../scripts/lib/encoder.mjs';
import { sha } from './data.mjs';
import { unit } from './math.mjs';

export async function openEncoder(name, { models = '.dev/model-cache' } = {}) {
  if (name.endsWith('.mjs')) return (await import(pathToFileURL(resolve(name)).href)).open({ models });
  if (name === 'letters') return letters;
  const known = pinnedEncoders();
  if (!Object.hasOwn(known, name)) throw new Error(`unknown encoder ${name}: use ${Object.keys(known).join(', ')}, letters, or a module path`);
  const spec = known[name];
  checkFiles(join(models, name), spec.files);
  const { env, pipeline } = await import('@huggingface/transformers');
  env.allowRemoteModels = false;
  env.localModelPath = `${resolve(models)}/`;
  const run = await pipeline('feature-extraction', name, { dtype: 'q8' });
  return {
    id: name, version: sha(JSON.stringify([spec.revision, spec.files, spec.prefix])).slice(0, 12),
    embed: async (text) => Array.from((await run(spec.prefix + text, { pooling: 'mean', normalize: true })).data),
    close: () => run.dispose(),
  };
}

/** Not a language model: counts of letter triples. For tests, and as a floor any real encoder should beat. */
const letters = {
  id: 'letters', version: '1',
  embed: async (text) => {
    const v = new Float64Array(128);
    const padded = `  ${text.toLowerCase()} `;
    for (let i = 0; i + 3 <= padded.length; i++) v[parseInt(sha(padded.slice(i, i + 3)).slice(0, 6), 16) % 128]++;
    return Array.from(unit(v));
  },
  close: () => {},
};

/**
 * Vectors for many texts, as a lookup. With `folder` they are kept on disk
 * under the text and model hash. Leave it out for real captions: their
 * vectors must stay in memory.
 */
export async function vectorsFor(encoder, texts, folder) {
  const file = folder && join(folder, `${encoder.id}-${encoder.version}.jsonl`);
  const saved = new Map();
  if (file && existsSync(file)) for (const line of readFileSync(file, 'utf8').split('\n')) if (line) { const [key, v] = JSON.parse(line); saved.set(key, v); }
  const pack = (v) => Buffer.from(Float32Array.from(v).buffer).toString('base64');
  const unpack = (text) => { const b = Buffer.from(text, 'base64'); return Float64Array.from(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))); };
  const fresh = [];
  for (const text of new Set(texts)) {
    const key = sha(text);
    if (saved.has(key)) continue;
    const packed = pack(await encoder.embed(text));
    saved.set(key, packed);
    fresh.push(JSON.stringify([key, packed]));
  }
  if (file && fresh.length) { mkdirSync(folder, { recursive: true }); appendFileSync(file, fresh.join('\n') + '\n'); }
  const cache = new Map();
  return (text) => {
    if (!cache.has(text)) { const found = saved.get(sha(text)); if (!found) throw new Error('a text has no vector'); cache.set(text, unpack(found)); }
    return cache.get(text);
  };
}
