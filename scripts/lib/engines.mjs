// The classifiers this project already has, run offline in Node on blind
// samples. One shape for all of them, for scripts/evaluate-pilot.mjs,
// scripts/evaluate.mjs and scripts/pick-to-label.mjs:
//
//   { run, label(sample) → { labels, best }, close() }
//
// `labels` is what the extension would say. `best` is the answer behind it if
// the classifier could never stay silent: { group, topic, score }, or null. It
// only serves the trade-off between answering and being right.
//
// Nothing is downloaded. Text goes in, contract labels come out, no caption is
// printed or kept.
import { existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sourceId } from './build-id.mjs';
import { TEXT_MODELS, textModel } from './build-variant.mjs';
import { checkFiles } from './encoder.mjs';
import { shortHash, unknown } from './prediction-run.mjs';
import { loadModule } from './sheet.mjs';

export const MODEL_FOLDERS = ['public/models', '.dev/model-cache'];
const NOT_MEASURED = { format: unknown('not-measured'), language: unknown('not-measured') };

export const inputOf = (sample) => ({ captionText: sample.caption || null, hashtags: sample.hashtags, audioName: null });

/** The word-list rules, exactly as the extension runs them. */
export async function rulesEngine() {
  const contract = await loadModule('src/shared/content-contract.ts');
  const { analyze } = await loadModule('src/shared/analysis.ts');
  const { LEXICON_VERSION } = await loadModule('src/shared/lexicon.ts');
  return {
    run: { engine: 'local-rules', version: String(LEXICON_VERSION), config: sourceId(), where: 'Node, not a browser' },
    async label(sample) {
      const event = {
        id: sample.id, captionText: sample.caption || null, hashtags: sample.hashtags, audioName: sample.audio || null,
        ...(sample.captionState !== 'unknown' && { captionCompleteness: sample.captionState }),
      };
      return { labels: contract.fromEvent(event, analyze(event)).automatic, best: null };
    },
    async close() {},
  };
}

/** A pinned model of the test builds: `nli`, `e5` or `e5-mini`. Throws a readable reason when it cannot run. */
export async function modelEngine(key, folders = MODEL_FOLDERS) {
  const { folder, files, revision } = textModel(key);
  const home = folders.find((f) => existsSync(join(f, folder)));
  if (!home) throw new Error(`the model files are not on this computer (looked for ${folder} in ${folders.join(', ')})`);
  checkFiles(join(home, folder), files);
  const { env, pipeline } = await import('@huggingface/transformers');
  env.allowRemoteModels = false;
  env.localModelPath = `${realpathSync(resolve(home))}/`;
  const { ENGINES } = await loadModule('src/shared/engines.ts');
  const M = await loadModule('src/shared/model-labels.ts');
  const { LEGACY_TOPICS, LEGACY_TONES } = await loadModule('src/shared/content-contract.ts');
  const info = ENGINES[key];
  let model;
  let score;
  // Loaded with the first text, so a run that is already saved costs nothing.
  async function load() {
    if (key === 'nli') {
      // The same two questions as src/model/engines/nli.ts.
      model = await pipeline('zero-shot-classification', folder, { dtype: 'q8' });
      const ask = (text, labels) => model(text, Object.values(labels), { hypothesis_template: 'This text is about {}.', multi_label: false });
      score = async (text) => ({ topic: await ask(text, M.TOPIC_LABELS), tone: await ask(text, M.TONE_LABELS) });
    } else {
      const { byMeaning } = await loadModule('src/model/engines/meaning.ts');
      model = await pipeline('feature-extraction', folder, { dtype: 'q8' });
      const engine = byMeaning(async (text) => Array.from((await model(`query: ${text}`, { pooling: 'mean', normalize: true })).data));
      score = (text) => engine.score(text);
    }
    await score('warm up');
  }
  const plain = { secondary: [], calibrated: false };
  return {
    run: {
      engine: info.id, version: revision, where: 'Node, not a browser',
      config: shortHash([files, info.topic, info.tone, M.TOPIC_LABELS, M.TONE_LABELS, LEGACY_TOPICS, LEGACY_TONES]),
    },
    async label(sample) {
      const text = M.modelText(inputOf(sample));
      if (!text) return { labels: { topic: unknown('no-text'), tone: unknown('no-text'), ...NOT_MEASURED }, best: null };
      if (!score) await load();
      const { topic, tone } = await score(text);
      const old = Object.keys(M.TOPIC_LABELS).find((k) => M.TOPIC_LABELS[k] === topic.labels[0]);
      const sure = M.chooseModelLabel(topic, M.TOPIC_LABELS, info.topic);
      const mood = tone && info.tone && M.chooseModelLabel(tone, M.TONE_LABELS, info.tone);
      return {
        labels: {
          topic: sure ? { status: 'known', ...LEGACY_TOPICS[sure], ...plain, score: topic.scores[0] } : unknown(old ? 'weak-evidence' : 'no-clear-subject'),
          tone: mood ? { status: 'known', tone: LEGACY_TONES[mood], score: tone.scores[0], calibrated: false } : unknown(tone ? 'weak-evidence' : 'not-measured'),
          ...NOT_MEASURED,
        },
        best: old ? { ...LEGACY_TOPICS[old], score: topic.scores[0] } : null,
      };
    },
    close: async () => { await model?.dispose(); },
  };
}

export const MODEL_NAMES = { nli: 'deberta', e5: 'e5-small', 'e5-mini': 'e5-mini' };
export const MODEL_KEYS = Object.keys(TEXT_MODELS);

/** Labels every sample and times each one. */
export async function runEngine(engine, samples) {
  const rows = [];
  for (const sample of samples) {
    if (!rows.length) await engine.label(sample); // loading is not counted as reading time
    const started = performance.now();
    const { labels, best } = await engine.label(sample);
    rows.push({ id: sample.id, labels, ...(best && { best }), ms: Math.round((performance.now() - started) * 1000) / 1000 });
  }
  return rows;
}
