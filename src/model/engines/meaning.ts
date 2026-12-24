import { TOPIC_LABELS, type ModelScores } from '@shared/model-labels.js';
import { once, type TextEngine } from './engine.js';

/** Turns text into a direction of length one. */
export type Embed = (text: string) => Promise<number[]>;

/**
 * A caption with no subject has to have somewhere to go: without this line the
 * nearest topic always wins. It is not a topic, so choosing it names nothing.
 */
const NO_SUBJECT = 'nothing in particular';

/**
 * These models put all sentences close together. They were trained with this
 * factor (a temperature of 0.01), which spreads them again. It was not fitted
 * here, and the shares it gives are not probabilities.
 */
const SCALE = 100;

/** Shares per label, best first. */
export function shares(vector: number[], labels: string[], directions: number[][]): ModelScores {
  const close = directions.map((d) => SCALE * d.reduce((sum, x, i) => sum + x * vector[i]!, 0));
  const top = Math.max(...close);
  const spread = close.map((c) => Math.exp(c - top));
  const total = spread.reduce((a, b) => a + b, 0);
  const ranked = labels
    .map((label, i) => [label, spread[i]! / total] as const)
    .sort((a, b) => b[1] - a[1]);
  return { labels: ranked.map(([label]) => label), scores: ranked.map(([, share]) => share) };
}

/** Works with any sentence model. Needs no training, and never names a tone. */
export function byMeaning(embed: Embed): TextEngine {
  const labels = [...Object.values(TOPIC_LABELS), NO_SUBJECT];
  const directions = once(async () => {
    const all: number[][] = [];
    for (const label of labels) all.push(await embed(`This text is about ${label}.`));
    return all;
  });
  return {
    async score(text) {
      const known = await directions();
      return { topic: shares(await embed(text), labels, known), tone: null };
    },
  };
}
