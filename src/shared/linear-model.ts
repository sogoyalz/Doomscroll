// Lightweight supervised text classifier: featurisation and inference.
//
// TF-IDF over word 1–2-grams, hashtags and character 3–5-grams (within word
// boundaries), scored by a linear softmax model. Shared by the offline
// trainer (scripts/train-text-baseline.mjs) and any future in-browser use, so
// the two can never featurise text differently.
//
// STATUS: infrastructure only. No model is shipped: training needs a real,
// independently labelled dataset, which does not exist yet
// (docs/doomscroll-2/17_DATASET_AND_ANNOTATION.md). The synthetic fixtures it
// is tested on prove the code path, not accuracy.
//
// Deterministic and dependency-free: plain arrays, no runtime model library,
// no network. A model is a JSON object; inference is a sparse dot product.

import { captionSignals } from './caption.js';

export const LINEAR_MODEL_FORMAT = 1;

export interface FeatureConfig {
  wordNgrams: 1 | 2;
  charNgrams: [number, number] | null;
}

export const DEFAULT_FEATURES: FeatureConfig = { wordNgrams: 2, charNgrams: [3, 5] };

export interface LinearModel {
  format: typeof LINEAR_MODEL_FORMAT;
  labels: string[];
  features: FeatureConfig;
  /** Feature string → column. */
  vocabulary: Record<string, number>;
  idf: number[];
  /** labels × columns. */
  weights: number[][];
  bias: number[];
  /** Softmax temperature fitted on validation data; 1 when uncalibrated. */
  temperature: number;
}

export interface TextInput {
  captionText: string | null;
  hashtags: readonly string[];
}

/**
 * Raw feature counts for one reel. The soundtrack title is excluded for the
 * same reason the experimental model excludes it: a song title does not say
 * what the reel is about.
 */
export function featureCounts(input: TextInput, config: FeatureConfig = DEFAULT_FEATURES): Map<string, number> {
  const { captionText, hashtags } = captionSignals(input.captionText, [...input.hashtags]);
  const counts = new Map<string, number>();
  const bump = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
  const words = (captionText ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}\p{M}']+/u)
    .filter(Boolean);
  words.forEach((word, i) => {
    bump(`w:${word}`);
    if (config.wordNgrams === 2 && i > 0) bump(`b:${words[i - 1]} ${word}`);
    if (config.charNgrams) {
      const [min, max] = config.charNgrams;
      const padded = `<${word}>`;
      for (let n = min; n <= max; n++) {
        for (let j = 0; j + n <= padded.length; j++) bump(`c:${padded.slice(j, j + n)}`);
      }
    }
  });
  for (const tag of hashtags) bump(`t:${tag}`);
  return counts;
}

/** Sublinear TF × IDF, L2-normalised, as sparse column → value. */
export function vectorize(
  counts: Map<string, number>,
  vocabulary: Record<string, number>,
  idf: readonly number[],
): Map<number, number> {
  const vector = new Map<number, number>();
  let norm = 0;
  for (const [feature, count] of counts) {
    const column = vocabulary[feature];
    if (column === undefined) continue;
    const value = (1 + Math.log(count)) * idf[column]!;
    vector.set(column, value);
    norm += value * value;
  }
  if (norm > 0) {
    const scale = 1 / Math.sqrt(norm);
    for (const [column, value] of vector) vector.set(column, value * scale);
  }
  return vector;
}

export function softmax(scores: readonly number[], temperature = 1): number[] {
  const scaled = scores.map((s) => s / temperature);
  const max = Math.max(...scaled);
  const exps = scaled.map((s) => Math.exp(s - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}

export function scores(model: LinearModel, vector: Map<number, number>): number[] {
  return model.labels.map((_, k) => {
    let total = model.bias[k]!;
    const row = model.weights[k]!;
    for (const [column, value] of vector) total += row[column]! * value;
    return total;
  });
}

export interface LinearPrediction {
  label: string | null;
  /** Softmax probability of the label: calibrated only if `temperature` was fitted on held-out data. */
  probability: number;
  /** Gap between the top two probabilities. */
  margin: number;
  /** True when no feature of the input is in the vocabulary. */
  outOfVocabulary: boolean;
}

/**
 * Predicts one reel. `acceptAt` is the selective-classification threshold:
 * below it the model abstains (label null) rather than guessing.
 */
export function predict(model: LinearModel, input: TextInput, acceptAt = 0): LinearPrediction {
  const vector = vectorize(featureCounts(input, model.features), model.vocabulary, model.idf);
  if (vector.size === 0) return { label: null, probability: 0, margin: 0, outOfVocabulary: true };
  const probabilities = softmax(scores(model, vector), model.temperature);
  const ranked = probabilities.map((p, k) => ({ p, k })).sort((a, b) => b.p - a.p);
  const top = ranked[0]!;
  const margin = top.p - (ranked[1]?.p ?? 0);
  return {
    label: top.p >= acceptAt ? model.labels[top.k]! : null,
    probability: top.p,
    margin,
    outOfVocabulary: false,
  };
}

/** Structural check for a model loaded from JSON. Throws on anything malformed. */
export function validateModel(value: unknown): LinearModel {
  const model = value as LinearModel;
  const columns = model?.idf?.length;
  if (
    !model ||
    model.format !== LINEAR_MODEL_FORMAT ||
    !Array.isArray(model.labels) ||
    !model.labels.every((l) => typeof l === 'string') ||
    !Array.isArray(model.idf) ||
    !Array.isArray(model.weights) ||
    model.weights.length !== model.labels.length ||
    !model.weights.every((row) => Array.isArray(row) && row.length === columns) ||
    !Array.isArray(model.bias) ||
    model.bias.length !== model.labels.length ||
    !(typeof model.temperature === 'number' && model.temperature > 0) ||
    typeof model.vocabulary !== 'object' ||
    !Object.values(model.vocabulary).every((c) => Number.isInteger(c) && c >= 0 && c < columns)
  ) {
    throw new Error('Invalid linear model');
  }
  return model;
}
