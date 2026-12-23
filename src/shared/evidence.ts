import { classifyDetailed, type ClassifierInput } from './classifier.js';
import { combineForInput } from './model-labels.js';
import type { ClassificationResult } from './types.js';
import { isCharged } from './taxonomy.js';

type Result = ClassificationResult | null;
export function resolveEvidence(
  input: ClassifierInput,
  model: Result,
  media = false,
  explain?: (reason: string) => void,
): Result {
  const text = { ...input, audioName: null };
  const all = classifyDetailed(text);
  const rules = all.result;
  const words = [text.captionText, ...text.hashtags, text.screenText].join(' ');
  const originalExplain = explain;
  // Praise such as "the GOAT" is weak animal evidence without an animal context.
  if (
    model?.details?.topic === 'pets' &&
    /\b(?:(?:my|the|our|absolute|real|is)\s+goat|goat\s+(?:of|status|debate))\b/i.test(words) &&
    !/\b(?:farm|goats|herd|milk|pet|animal|feeding|livestock|goatling)\b/i.test(words)
  ) {
    explain = (reason) =>
      originalExplain?.('Ignored animal prediction for GOAT praise. ' + reason);
    model = {
      ...model,
      category: model.details.tone ?? 'neutral',
      confidence: model.details.toneConfidence ?? 0,
      details: {
        ...model.details,
        topic: null,
        topicConfidence: undefined,
        status: model.details.tone ? 'classified' : 'uncertain',
      },
    };
  }
  if (
    rules &&
    isCharged(rules.category) &&
    model?.details?.topic &&
    all.scores.find((s) => s.category === rules.category)?.sources.size === 1 &&
    all.scores.find((s) => s.category === rules.category)?.sources.has('emoji')
  ) {
    explain?.('A semantic topic took priority over emoji-only emotion.');
    return combineForInput(null, model, input);
  }
  explain?.(
    rules && rules.category !== 'neutral'
      ? 'A named rules result takes priority over semantic candidates.'
      : 'No named rule result. The model needs a clear topic or a high-confidence tone.',
  );
  if (!media) return combineForInput(rules, model, input);
  const authored = classifyDetailed({ ...text, screenText: null });
  const primary = authored.result;
  // A specific topic tag is better evidence of genre than isolated dialogue.
  if (
    primary &&
    authored.topic &&
    primary.category === authored.topic.category &&
    authored.scores.some(
      (s) => s.category === primary.category && s.lexical >= 3 && s.sources.has('hashtags'),
    )
  ) {
    explain?.('A specific authored topic with hashtag support took priority over dialogue.');
    return combineForInput(primary, model, input);
  }
  if (!rules || rules.category === 'neutral') return combineForInput(rules, model, input);
  const winner = all.scores.find((s) => s.category === rules.category);
  const corroborated =
    primary?.category === rules.category ||
    (isCharged(rules.category) ? model?.details?.tone : model?.details?.topic) ===
      rules.category;
  if (winner?.sources.size === 1 && winner.sources.has('screen') && !corroborated) {
    const conflict = primary && primary.category !== 'neutral' && primary.confidence >= 0.6;
    if (conflict) {
      explain?.('The authored label was stronger than a conflicting screen-only label.');
      return combineForInput(primary, model, input);
    }
    if (winner.lexical < 2 || isCharged(rules.category)) {
      explain?.('Uncorroborated screen evidence was too weak or emotional to label.');
      // Never promote a weak isolated subtitle to a topic or an interruption.
      return {
        category: 'neutral',
        confidence: 0,
        subtags: [],
        ...(model?.details && {
          details: {
            engine: model.details.engine,
            status: 'uncertain' as const,
            topic: null,
            tone: null,
          },
        }),
      };
    }
  }
  return combineForInput(rules, model, input);
}

export function candidates(input: ClassifierInput) {
  return (
    classifyDetailed(input)
      .scores.filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((s) => s.category + ' ' + s.score + ' (' + [...s.sources].join(', ') + ')')
      .join(' · ') || 'No rule hits'
  );
}
