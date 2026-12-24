import {
  classify as classifyWithRules,
  classifyDimensions,
  type ClassifierInput,
} from '@shared/classifier.js';
import type { ClassificationResult, UserSettings } from '@shared/types.js';
import { classifyWithModel } from './model.js';
import { resolveEvidence } from '@shared/evidence.js';

export async function classifyReel(
  input: ClassifierInput,
  mode: UserSettings['classificationMode'] = 'local-rules',
  report?: import('@shared/media.js').MediaReport,
  inspect?: (reason: string, model?: ClassificationResult | null) => void,
  inspectInput?: (value: string) => void,
): Promise<ClassificationResult | null> {
  // Constant-folded away in the default build, so the model client and its
  // offscreen document are not shipped at all.
  if (__DOOMSCROLL_MODEL__ && mode === 'local-ml') {
    try {
      // The model never reads the soundtrack, so neither does the rules side
      // of the combination: a song title must not outvote the caption.
      const semantic = await classifyWithModel(input, inspectInput);
      if (report) report.semantic = semantic ? 'ran' : 'no-text';
      return resolveEvidence(
        input,
        semantic,
        !!report?.sources?.length,
        inspect && ((reason) => inspect(reason, semantic)),
      );
    } catch (err) {
      const timeout = err instanceof Error && err.message === 'Model timeout';
      if (report) report.semantic = timeout ? 'timeout' : 'fallback';
      inspect?.(
        timeout ? 'Semantic timeout. Used rules.' : 'Semantic unavailable. Used rules.',
      );
      const fallback = report?.sources?.length
        ? resolveEvidence(input, null, true, inspect)
        : classifyWithRules(input);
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
