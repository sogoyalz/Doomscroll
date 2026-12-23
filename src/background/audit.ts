import { BUILD, MODEL_REVISION, SPEECH_REVISION } from '@shared/runtime.js';
import type { CaptureAudit, ClassificationResult, NewReelEvent } from '@shared/types.js';
import type { ReelAnalysis } from '@shared/analysis.js';
import type { MediaReport } from '@shared/media.js';

export function auditView(
  input: NewReelEvent,
  analysis: ReelAnalysis,
  category: string | null,
  model: ClassificationResult | null | undefined,
  delivery: CaptureAudit['delivery'],
  media: string,
  semantic: MediaReport['semantic'],
  rule: string,
  timing: { queueMs: number; processMs: number },
): CaptureAudit {
  const top = model?.candidates?.topic;
  const rejection =
    !analysis.topic && top?.length
      ? top[0]![1] < 0.6
        ? 'Topic below 0.60.'
        : top[0]![1] - (top[1]?.[1] ?? 0) < 0.15
          ? 'Topic margin below 0.15.'
          : 'Topic withheld by fusion.'
      : '';
  const tone = model?.candidates?.tone;
  const toneReason =
    !analysis.tone && tone?.length
      ? tone[0]![1] < 0.8
        ? 'Tone below 0.80.'
        : tone[0]![1] - (tone[1]?.[1] ?? 0) < 0.15
          ? 'Tone margin below 0.15.'
          : 'Tone withheld by fusion.'
      : '';
  const partial =
    ['timeout', 'fallback'].includes(semantic ?? '') ||
    !['off', 'sampled', 'not-needed'].includes(media) ||
    [input.mediaReport?.ocr, input.mediaReport?.speech].some(
      (v) => v === 'failed' || v === 'timeout',
    );
  return {
    worker: BUILD,
    at: Date.now(),
    ...timing,
    delivery,
    state: partial ? 'partial' : 'final',
    caption: !!input.captionText?.trim(),
    tags: input.hashtags.length > 0,
    completeness: analysis.inputs.caption,
    media,
    semantic: semantic ?? 'off',
    revision: model?.details ? MODEL_REVISION : undefined,
    speechRevision: input.mediaReport?.language ? SPEECH_REVISION : undefined,
    candidates: model?.candidates,
    reason: [analysis.status, rule, rejection, toneReason].filter(Boolean).join(' '),
    classifier: analysis.classifierVersion,
    taxonomy: analysis.taxonomyVersion,
    category,
    topic: analysis.topic,
    tone: analysis.tone,
    score: analysis.score,
    status: analysis.status,
  };
}
