// Read owner-supplied metadata from stdin. Output labels and scores only.
import { readFileSync } from 'node:fs';
import { env, pipeline } from '@huggingface/transformers';
import { loadModule } from './lib/sheet.mjs';
const { modelText, modelResult, TOPIC_LABELS, TONE_LABELS, MODEL_ID } = await loadModule(
  'src/shared/model-labels.ts',
);
const { resolveEvidence } = await loadModule('src/shared/evidence.ts');
const { TOPIC_CATEGORIES, CHARGED_CATEGORIES } = await loadModule('src/shared/taxonomy.ts');
env.allowRemoteModels = false;
env.localModelPath = process.cwd() + '/public/models/';
const engine = await pipeline('zero-shot-classification', MODEL_ID, { dtype: 'q8' });
for (const [map, keys] of [
  [TOPIC_LABELS, TOPIC_CATEGORIES],
  [TONE_LABELS, CHARGED_CATEGORIES],
]) {
  if (keys.some((k) => !map[k]) || new Set(Object.values(map)).size !== keys.length)
    throw Error('Label mapping mismatch');
}
for (const [i, row] of JSON.parse(readFileSync(0, 'utf8')).entries()) {
  const input = {
    captionText: row.captionText || null,
    hashtags: row.hashtags.split(' ').filter(Boolean),
    screenText: row.screenText || null,
    audioName: null,
    captionCompleteness: row.captionCompleteness,
  };
  const text = modelText(input);
  if (!/\p{L}/u.test(text)) {
    console.log(i + 1, 'no text');
    continue;
  }
  const score = async (labels) => {
    const s = await engine(text, Object.values(labels), {
      hypothesis_template: 'This text is about {}.',
      multi_label: false,
    });
    if (
      Math.abs(s.scores.reduce((a, b) => a + b, 0) - 1) > 1e-5 ||
      s.scores.some((x, j) => !Number.isFinite(x) || x < 0 || x > s.scores[j - 1])
    )
      throw Error('Invalid score distribution');
    return s;
  };
  const topic = await score(TOPIC_LABELS),
    tone = await score(TONE_LABELS);
  const model = modelResult(topic, tone);
  const best = (s, k = 0) => s.labels[k] + ' ' + s.scores[k].toFixed(3);
  console.log(
    i + 1,
    text.length,
    best(topic),
    best(topic, 1),
    best(tone),
    model.details.status,
    resolveEvidence(input, model)?.category ?? 'unknown',
  );
}
