import {
  classify as classifyWithRules,
  classifyDimensions,
  TRUNCATED_CONFIDENCE,
  type ClassifierInput,
} from '@shared/classifier.js';
import type { ClassificationResult, UserSettings } from '@shared/types.js';
import { classifyWithModel } from './model.js';
import { combineWithRules } from '@shared/model-labels.js';

export async function classifyReel(
  input: ClassifierInput,
  mode: UserSettings['classificationMode'] = 'local-rules',
): Promise<ClassificationResult | null> {
  // Constant-folded away in the default build, so the model client and its
  // offscreen document are not shipped at all.
  if (__DOOMSCROLL_MODEL__ && mode === 'local-ml') {
    try {
      // The model never reads the soundtrack, so neither does the rules side
      // of the combination: a song title must not outvote the caption.
      const written = classifyWithRules({ ...input, audioName: null });
      const combined = combineWithRules(written, await classifyWithModel(input));
      // A rules label is already discounted for a cut-off caption; a label
      // the model supplied is not, and it read the same partial text.
      const fromModel = !(written && written.category !== 'neutral');
      return combined && fromModel && input.captionCompleteness === 'truncated'
        ? { ...combined, confidence: combined.confidence * TRUNCATED_CONFIDENCE }
        : combined;
    } catch {
      const fallback = classifyWithRules(input);
      return (
        fallback && {
          ...fallback,
          details: {
            ...classifyDimensions(input),
            engine: 'local-rules',
            status: 'fallback',
          },
        }
      );
    }
  }
  return classifyWithRules(input);
}
