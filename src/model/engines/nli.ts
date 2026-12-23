import { pipeline } from '@huggingface/transformers';
import { ENGINES } from '@shared/engines.js';
import { TONE_LABELS, TOPIC_LABELS, type ModelScores } from '@shared/model-labels.js';
import { once, type TextEngine } from './engine.js';

/** Asks one yes-or-no question per label. English only, and slow for that reason. */
const load = once(() =>
  pipeline('zero-shot-classification', ENGINES.nli.folder, { dtype: 'q8', device: 'wasm' }),
);

export const nli: TextEngine = {
  async score(text) {
    const classifier = await load();
    const ask = async (labels: Record<string, string>) =>
      (await classifier(text, Object.values(labels), {
        hypothesis_template: 'This text is about {}.',
        multi_label: false,
      })) as ModelScores;
    return { topic: await ask(TOPIC_LABELS), tone: await ask(TONE_LABELS) };
  },
};
