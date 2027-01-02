import { classifyDimensions, type ClassifierInput } from './classifier.js';
import { LEXICON_VERSION } from './lexicon.js';
import { TOPIC_CATEGORIES, CHARGED_CATEGORIES } from './taxonomy.js';
import type { ReelReview, ClassificationDetails, Abstention, ReelEvent } from './types.js';

export function validateReview(
  input: ClassifierInput & { classificationDetails?: ClassificationDetails; review?: ReelReview },
  payload: unknown,
): ReelReview {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid review');
  const { topic, tone } = payload as { topic: unknown; tone: unknown };
  if (
    !(topic === null || TOPIC_CATEGORIES.some((c) => c === topic)) ||
    !(tone === null || CHARGED_CATEGORIES.some((c) => c === tone))
  ) {
    throw new Error('Invalid topic or tone');
  }
  function abstention(value: unknown): Abstention | undefined {
    if (value === undefined || value === 'unsure' || value === 'other') return value;
    throw new Error('Invalid review reason');
  }
  const reasons = payload as { topicAbstention?: unknown; toneAbstention?: unknown };
  // Preserve the viewed decision when present, even if the raw model disagreed.
  const observed = (input as Partial<ReelEvent>).audit;
  const predicted = observed ?? input.classificationDetails ?? classifyDimensions(input);
  return {
    method: input.review ? 'correction' : (payload as { labelShown?: unknown }).labelShown === true ? 'shown-prediction' : 'hidden-prediction',
    topicAbstention: topic === null ? abstention(reasons.topicAbstention) : undefined,
    toneAbstention: tone === null ? abstention(reasons.toneAbstention) : undefined,
    topic: topic as string | null,
    tone: tone as string | null,
    predictedTopic: predicted.topic,
    predictedTone: predicted.tone,
    // A saved decision keeps the version that made it. Only a prediction made
    // here and now carries the current one.
    version: observed?.classifier ??
      (input.classificationDetails ? (input as Partial<ReelEvent>).analysis?.classifierVersion : LEXICON_VERSION),
    engine: input.classificationDetails?.engine ?? 'local-rules',
    reviewedAt: Date.now(),
  };
}

/**
 * The label to show for a reel: the person's own when they gave one.
 *
 * A review keeps topic and tone apart; the stored label puts a tone first,
 * as classify() does. Both left empty as "not in the list" means no listed
 * label fits, shown as unrecognised (neutral). "Unsure" keeps the automatic
 * label: the person did not say it was wrong.
 *
 * Used for what the dashboard shows and exports. The displayed daily totals
 * and past reminders keep the automatic label, so a past reminder stays
 * explainable. New pattern checks do use corrections, in the window and in
 * the history alike (see reminder-evidence.ts).
 */
export function effectiveCategory(event: Pick<ReelEvent, 'category' | 'review'>): string | null {
  const review = event.review;
  if (!review) return event.category;
  if (review.tone) return review.tone;
  if (review.topic) return review.topic;
  if (review.topicAbstention === 'unsure' || review.toneAbstention === 'unsure') return event.category;
  return 'neutral';
}

/** Whether the shown label is the person's own rather than the automatic one. */
export function isPersonLabel(event: Pick<ReelEvent, 'category' | 'review'>): boolean {
  return event.review !== undefined && effectiveCategory(event) !== event.category;
}
