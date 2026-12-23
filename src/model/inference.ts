import { BUILD, MODEL_REVISION, SPEECH_REVISION } from '@shared/runtime.js';
import { recognize } from './recognize.js';
import { validSample } from '@shared/media.js';
import { env, pipeline, type ZeroShotClassificationPipeline } from '@huggingface/transformers';
import {
  MODEL_ID,
  TOPIC_LABELS,
  TONE_LABELS,
  modelResult,
  modelText,
  type ModelScores,
} from '@shared/model-labels.js';

import type { ClassifierInput } from '@shared/classifier.js';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = new URL('/models/', location.href).href;
env.useBrowserCache = false;
const wasm = env.backends.onnx.wasm!;
wasm.numThreads = 1;
wasm.proxy = false;
wasm.wasmPaths = new URL('/runtime/', location.href).href;
let ready: Promise<ZeroShotClassificationPipeline> | undefined;
function load() {
  return (ready ??= pipeline('zero-shot-classification', MODEL_ID, {
    dtype: 'q8',
    device: 'wasm',
  }).catch((error) => {
    ready = undefined;
    throw error;
  }));
}
self.onmessage = async ({ data: message }) => {
  const infer = async () => {
    if (message.media && validSample(message.media))
      return recognize(message.media, message.hindiHint === true);
    const input = message.input as ClassifierInput;
    if (
      !input ||
      !Array.isArray(input.hashtags) ||
      !(input.captionText === null || typeof input.captionText === 'string')
    )
      throw new Error('Invalid model input');
    const text = modelText(input);
    if (!text) return null;
    const classifier = await load();
    const topic = (await classifier(text, Object.values(TOPIC_LABELS), {
      hypothesis_template: 'This text is about {}.',
      multi_label: false,
    })) as ModelScores;
    const tone = (await classifier(text, Object.values(TONE_LABELS), {
      hypothesis_template: 'This text is about {}.',
      multi_label: false,
    })) as ModelScores;
    const top = (scores: ModelScores): [string, number][] =>
      scores.labels.slice(0, 3).map((label, i) => [label, scores.scores[i]!]);
    return { ...modelResult(topic, tone), candidates: {
      topic: top(topic), tone: top(tone), inputLength: text.length,
    } };
  };
  try {
    const revision = message.media ? SPEECH_REVISION : MODEL_REVISION;
    if (message.build !== BUILD || message.revision !== revision || !message.requestId)
      throw new Error('Mismatched inference request');
    self.postMessage({ ok: true, build: BUILD, revision, requestId: message.requestId, data: await infer() });
  } catch {
    self.postMessage({ ok: false, error: 'Local model inference failed' });
  }
};
