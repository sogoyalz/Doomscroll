import type { ModelScores } from '@shared/model-labels.js';

/**
 * One text recognition engine: caption text in, scored labels out, best first.
 *
 * It decides nothing. Thresholds, abstention and the mix with the word lists
 * are shared (src/shared/model-labels.ts), so two engines are always judged by
 * the same rules. A null tone means it does not read tone.
 */
export interface TextEngine {
  score(text: string): Promise<{ topic: ModelScores; tone: ModelScores | null }>;
}

/** Loads once. A failed load is forgotten, so the next Reel tries again. */
export function once<T>(load: () => Promise<T>): () => Promise<T> {
  let ready: Promise<T> | undefined;
  return () =>
    (ready ??= load().catch((error) => {
      ready = undefined;
      throw error;
    }));
}
