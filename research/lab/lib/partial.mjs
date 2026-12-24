// The two steps of the partial-caption experiment that are worth testing alone. Research only.
import { hashtagsIn } from './data.mjs';

/** The first `share` percent of the words, at least one. Below 100 the caption is marked cut off. */
export function cut(sample, share) {
  const words = sample.input.captionText.trim().split(/\s+/);
  const kept = words.slice(0, Math.max(1, Math.ceil((words.length * share) / 100))).join(' ');
  return { ...sample, input: { captionText: kept, hashtags: share === 100 ? sample.input.hashtags : hashtagsIn(kept), audioName: null,
    captionCompleteness: share === 100 ? 'complete' : 'truncated' } };
}

/** One topic with a phrase of two or more words, and no evidence for anything else. Otherwise null. */
export function phraseTopic(input, source) {
  const some = source.classifier.classifyDetailed(input).scores.filter((c) => c.lexical > 0);
  const [only] = some;
  return some.length === 1 && source.taxonomy.TOPIC_CATEGORIES.includes(only.category)
    && [...only.matched].some((term) => term.trim().includes(' ')) ? only.category : null;
}
