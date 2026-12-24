// Opens one encoder: { id, version, embed(text) → number[], close() }, the
// shape the recognition lab takes through `--encoder MODULE.mjs`. The files in
// ../encoders/ are such modules. Nothing is downloaded.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkFiles, pinnedEncoders } from '../../../scripts/lib/encoder.mjs';
import { items } from './data.mjs';

export const sha = (text) => createHash('sha256').update(text).digest('hex');
export const LETTERS = 'letter-groups';
const own = JSON.parse(readFileSync(new URL('../encoders.json', import.meta.url), 'utf8'));
export const known = () => ({ ...pinnedEncoders(), ...own });

export async function openEncoder(name, { models = '.dev/model-cache' } = {}) {
  if (name === LETTERS) return letterGroups();
  const spec = known()[name];
  if (!spec) throw new Error(`unknown encoder ${name}`);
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

const SIZE = 4096;
/** Every run of two to four letters inside each word, with its edges marked. */
export function groups(text) {
  const out = [];
  for (const word of text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) {
    const letters = [...`<${word}>`];
    for (let n = 2; n <= 4; n++) for (let i = 0; i + n <= letters.length; i++) out.push(letters.slice(i, i + n).join(''));
  }
  return out;
}
const slot = (group) => { let h = 2166136261; for (const c of group) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h >>> 0) % SIZE; };

/** The cheap floor: letter groups weighted by how rare they are among the development captions. No language model. */
function letterGroups() {
  const texts = items('development').flatMap((i) => [i.en, i.hi, i.roman, ...Object.values(i.same), ...Object.values(i.changed)]);
  const seen = new Float64Array(SIZE);
  for (const text of texts) for (const s of new Set(groups(text).map(slot))) seen[s]++;
  return {
    id: LETTERS, version: '1',
    embed: async (text) => {
      const v = new Float64Array(SIZE);
      for (const group of groups(text)) v[slot(group)]++;
      for (let i = 0; i < SIZE; i++) if (v[i]) v[i] = (1 + Math.log(v[i])) * Math.log((1 + texts.length) / (1 + seen[i]));
      const size = Math.hypot(...v) || 1;
      return Array.from(v, (x) => x / size);
    },
    close: () => {},
  };
}
