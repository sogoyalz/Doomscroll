import { pipeline } from '@huggingface/transformers';
import { ENGINE } from '@shared/runtime.js';
import { once, type TextEngine } from './engine.js';
import { byMeaning, type Embed } from './meaning.js';

/** E5 Small or its smaller copy, whichever this build carries. Reads the caption once and compares its meaning with a sentence about each topic. */
const load = once(() =>
  pipeline('feature-extraction', ENGINE.folder, { dtype: 'q8', device: 'wasm' }),
);

const embed: Embed = async (text) => {
  const model = await load();
  // The published model expects this word in front of every sentence.
  const vector = await model(`query: ${text}`, { pooling: 'mean', normalize: true });
  return Array.from(vector.data as Float32Array);
};

export const e5: TextEngine = byMeaning(embed);
