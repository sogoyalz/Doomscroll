// What candidates may use: the extension's own text cleaning and rules, loaded
// from src/ so nothing here can drift from it, and vectors.
import { loadModule } from '../../../scripts/lib/sheet.mjs';
import { buildVocabulary } from '../../../scripts/lib/text-baseline.mjs';
import { fixedTexts } from './candidates.mjs';
import { vectorsFor } from './encoders.mjs';

export async function loadSource() {
  const [contract, analysis, labels, linear, lexicon, classifier, taxonomy] = await Promise.all(
    ['content-contract', 'analysis', 'model-labels', 'linear-model', 'lexicon', 'classifier', 'taxonomy'].map((name) => loadModule(`src/shared/${name}.ts`)));
  return { contract, analysis, labels, linear, lexicon, classifier, taxonomy };
}

/** Samples plus the text a model reads: caption and hashtags, never the song title. */
export const withText = (samples, source) => samples.map((s) => ({ ...s, text: source.labels.modelText(s.input) }));

export function rulesOf({ contract, analysis, classifier }) {
  return (input) => {
    const event = { id: 'lab', ...input };
    const found = analysis.analyze(event);
    const { automatic } = contract.fromEvent(event, found);
    const { scores } = classifier.classifyDetailed(event);
    const winner = scores.find((c) => c.category === found.topic);
    return { labels: automatic, topic: found.topic, tone: found.tone, score: found.score, points: winner?.lexical ?? 0,
      terms: winner ? [...winner.matched].sort() : [], runnerUp: Math.max(0, ...scores.filter((c) => c !== winner).map((c) => c.lexical)) };
  };
}

/** `encoder` may be null; candidates that need one then cannot run. `folder` keeps vectors on disk: made-up or public text only. */
export async function contextFor(samples, source, encoder, folder) {
  const vector = encoder ? await vectorsFor(encoder, [...fixedTexts(), ...samples.map((s) => s.text).filter(Boolean)], folder) : () => { throw new Error('this candidate needs --encoder'); };
  return {
    vector, groupOf: source.contract.groupOf, rules: rulesOf(source), encoder: encoder && { id: encoder.id, version: encoder.version },
    features: (input) => source.linear.featureCounts(input), vectorize: source.linear.vectorize, vocabulary: buildVocabulary,
  };
}
