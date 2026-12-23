// Which views may count as evidence for a pattern reminder.
//
// Until 1.9.2 one uncertain view of the dominant category cancelled an
// otherwise well-supported reminder. Most correct labels rest on a single
// word and score below the bar, so in simulation that rule silenced nearly
// every genuine shift. An uncertain view is now simply left out: it neither
// supports a reminder nor blocks one.
//
// The same rule is applied to the window being judged and to the daily totals
// it is compared with. Filtering only one side would compare reliable labels
// with all labels, and any change in how readable the feed is would look like
// a change in the feed.

import { LEXICON_VERSION } from './lexicon.js';
import { uniqueIdentity } from './measurement.js';
import type { DailyAggregate, EvidenceCounts, ReelEvent } from './types.js';

/** Heuristic score a label needs before it can support a reminder. */
export const RELIABLE_CONFIDENCE = 0.6;

type EvidenceRow = Pick<ReelEvent, 'category' | 'categoryConfidence'> &
  Partial<Pick<ReelEvent, 'analysis' | 'audit' | 'captionCompleteness' | 'classificationDetails' | 'review'>>;

/**
 * What the person said, when they said something about tone.
 *
 * "Unsure" about the tone is not a statement that there is none, so it leaves
 * the view out rather than falling back to the label they were unsure about.
 */
function reviewedCategory(review: NonNullable<ReelEvent['review']>): string | null {
  if (review.tone) return review.tone;
  if (review.toneAbstention === 'unsure') return null;
  if (review.topic) return review.topic;
  return review.topicAbstention === 'unsure' ? null : 'neutral';
}

/**
 * The category this view counts as, or null when it is not reliable evidence.
 *
 * A person's own label wins over the automatic one. An automatic label must
 * score well, come from this version of the word lists and from a whole
 * caption or its hashtags, without a partial or fallback analysis and without
 * a second, conflicting tone.
 *
 * Topics have to meet the same bar as tones. Counting every caption that was
 * read and showed no tone was tried and dropped: it gained nothing, and when
 * labels became more reliable than the history they are compared with, tones
 * rose against topics and false reminders roughly doubled (see
 * docs/reminder-reliability.md).
 */
export function evidenceCategory(row: EvidenceRow): string | null {
  if (row.review) return reviewedCategory(row.review);

  const { analysis, category, classificationDetails: details } = row;
  if (!category || (row.categoryConfidence ?? 0) < RELIABLE_CONFIDENCE) return null;
  if (row.audit?.state === 'partial' || details?.status === 'fallback') return null;
  if (row.captionCompleteness === 'truncated' || analysis?.inputs.caption === 'truncated') return null;
  if (details?.tone && details.tone !== category) return null;
  if (analysis) {
    if (analysis.classifierVersion !== LEXICON_VERSION || analysis.status !== 'classified') return null;
    if (!analysis.sources.some((source) => source === 'caption' || source === 'hashtags')) return null;
  }
  return category;
}

/**
 * Ids of the views that do not count: one view speaks for each Reel in a session.
 *
 * Someone who scrolls back to a Reel chose to: the feed did not serve more of
 * it. Counting every view let two sad Reels, watched back and forth, pass for
 * a feed full of them. A corrected view speaks first, then the earliest one
 * that could be read. Reels without a sure identity all count.
 */
export function repeatedViews(events: ReelEvent[]): Set<string> {
  const chosen = new Map<string, ReelEvent>();
  const repeated = new Set<string>();
  const rank = (event: ReelEvent) => (event.review ? 2 : evidenceCategory(event) !== null ? 1 : 0);
  for (const event of events) {
    const identity = uniqueIdentity(event.reelShortcode);
    if (!identity) continue;
    const key = `${event.sessionId}|${identity}`;
    const other = chosen.get(key);
    if (!other) {
      chosen.set(key, event);
      continue;
    }
    const better = rank(event) - rank(other) || other.startedAt - event.startedAt;
    repeated.add(better > 0 ? other.id : event.id);
    if (better > 0) chosen.set(key, event);
  }
  return repeated;
}

/** The same views with unreliable labels and repeat views removed; order and length unchanged. */
export function asEvidence(events: ReelEvent[]): ReelEvent[] {
  const repeated = repeatedViews(events);
  return events.map((event) => {
    const category = repeated.has(event.id) ? null : evidenceCategory(event);
    return category === event.category ? event : { ...event, category };
  });
}

/** evidenceCategory for walking one session backwards: a Reel already counted is skipped. */
export function evidenceOncePerReel(): (event: ReelEvent) => string | null {
  const counted = new Set<string>();
  return (event) => {
    const category = evidenceCategory(event);
    const identity = uniqueIdentity(event.reelShortcode);
    if (category === null || !identity) return category;
    if (counted.has(identity)) return null;
    counted.add(identity);
    return category;
  };
}

/** Reliable labels per category for one day, stamped with the version that made them. */
export function evidenceCounts(events: ReelEvent[]): EvidenceCounts {
  const counts: Record<string, number> = {};
  for (const { category } of asEvidence(events)) {
    if (category !== null) counts[category] = (counts[category] ?? 0) + 1;
  }
  return { version: LEXICON_VERSION, counts };
}

/**
 * Daily totals reduced to reliable labels, for the baseline.
 *
 * A day without counts, or with counts from another version of the word
 * lists, is left out rather than guessed at from its unfiltered totals. Such
 * days are rebuilt from stored views after an update.
 */
export function evidenceDays(days: DailyAggregate[]): DailyAggregate[] {
  return days.flatMap((day) => {
    if (day.evidence?.version !== LEXICON_VERSION) return [];
    const total = Object.values(day.evidence.counts).reduce((sum, n) => sum + n, 0);
    return total > 0 ? [{ ...day, totalReels: total, categoryBreakdown: day.evidence.counts }] : [];
  });
}
