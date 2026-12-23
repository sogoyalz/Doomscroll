import { BUILD, ENGINE, MODEL_REVISION, SPEECH_REVISION } from '@shared/runtime.js';
import { recognize } from './recognize.js';
import { validSample } from '@shared/media.js';
import { env } from '@huggingface/transformers';
import { modelResult, modelText, type ModelScores } from '@shared/model-labels.js';
import { e5 } from './engines/e5.js';
import { nli } from './engines/nli.js';
import type { TextEngine } from './engines/engine.js';

import type { ClassifierInput } from '@shared/classifier.js';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = new URL('/models/', location.href).href;
env.useBrowserCache = false;
const wasm = env.backends.onnx.wasm!;
wasm.numThreads = 1;
wasm.proxy = false;
wasm.wasmPaths = new URL('/runtime/', location.href).href;
// Only this engine's model files are in the build, so only this one can run.
const engine: TextEngine = __DOOMSCROLL_ENGINE__ === 'nli' ? nli : e5;

self.onmessage = async ({ data: message }) => {
  const infer = async () => {
    if (message.media && validSample(message.media))
      return recognize(message.media);
    const input = message.input as ClassifierInput;
    if (
      !input ||
      !Array.isArray(input.hashtags) ||
      !(input.captionText === null || typeof input.captionText === 'string')
    )
      throw new Error('Invalid model input');
    const text = modelText(input);
    if (!text) return null;
    const { topic, tone } = await engine.score(text);
    const top = (scores: ModelScores): [string, number][] =>
      scores.labels.slice(0, 3).map((label, i) => [label, scores.scores[i]!]);
    return { ...modelResult(topic, tone, ENGINE), candidates: {
      topic: top(topic), tone: tone ? top(tone) : [], inputLength: text.length,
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
