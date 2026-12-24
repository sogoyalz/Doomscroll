import { BUILD, ENGINE, MODEL_REVISION, SPEECH_REVISION } from '@shared/runtime.js';
import type { CaptureAudit, ClassificationResult, NewReelEvent } from '@shared/types.js';
import type { ReelAnalysis } from '@shared/analysis.js';
import type { MediaReport } from '@shared/media.js';

/** Why the best candidate did not become the saved label. */
function withheld(name: string, ranked: [string, number][], limit: { least: number; lead: number }) {
  const [first, second] = [ranked[0]![1], ranked[1]?.[1] ?? 0];
  if (first < limit.least) return `${name} below ${limit.least.toFixed(2)}.`;
  if (first - second < limit.lead) return `${name} margin below ${limit.lead.toFixed(2)}.`;
  return `${name} withheld by fusion.`;
}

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
      ? withheld('Topic', top, ENGINE.topic)
      : '';
  const tone = model?.candidates?.tone;
  const toneReason =
    !analysis.tone && tone?.length && ENGINE.tone
      ? withheld('Tone', tone, ENGINE.tone)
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
