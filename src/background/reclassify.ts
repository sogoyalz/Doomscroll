// Re-labels stored history when the lexicon changes.
//
// Possible because a ReelEvent keeps the inputs classification was derived
// from — captionText, hashtags, audioName — rather than discarding them after
// the first pass. That makes tuning the lexicon against a real feed practical:
// edit the terms, bump LEXICON_VERSION, reload, and existing history is
// re-scored instead of having to be thrown away.

import { getAllReelEvents, putDailyAggregates, putReelEvents } from './db.js';
import { classifyReel } from './classify.js';
import { classify } from '@shared/classifier.js';
import { combineWithRules, MODEL_VERSION } from '@shared/model-labels.js';
import { aggregateDay, groupByLocalDay } from '@shared/aggregation.js';
import { LEXICON_VERSION } from '@shared/lexicon.js';
import type { ReelEvent, UserSettings } from '@shared/types.js';

const LEXICON_VERSION_KEY = 'doomscroll:lexiconVersionWithSummaries';

/**
 * Re-scores every stored event and rebuilds the affected daily aggregates.
 *
 * Returns the number of events whose category actually changed.
 */
export async function reclassifyAll(
  mode: UserSettings['classificationMode'] = 'local-rules',
  gapMs?: number,
): Promise<number> {
  // Model inference is for new views: a large archive is never re-run through
  // the model inside a short-lived worker. Saved model predictions are instead
  // re-combined with the current word lists, which needs no inference, and
  // everything else is re-scored with the rules.
  void mode;
  const events = await getAllReelEvents();
  if (!events.length) return 0;

  // `current` is the post-relabel view of every event, kept in memory so the
  // aggregate rebuild below does not have to re-read the whole store.
  const current: ReelEvent[] = [];
  const rewrites: ReelEvent[] = [];

  for (const event of events) {
    // Minimal-mode views kept no text; re-scoring would erase their category.
    if (event.minimized) {
      current.push(event);
      continue;
    }
    if (event.classificationDetails) {
      const details = event.classificationDetails;
      const combined =
        details.engine === MODEL_VERSION
          ? combineWithRules(classify({ ...event, audioName: null }), {
              category: event.category ?? 'neutral',
              confidence: event.categoryConfidence ?? 0,
              subtags: event.subtags,
              details,
            })
          : null;
      if (!combined || (combined.category === event.category && combined.confidence === event.categoryConfidence && JSON.stringify(combined.subtags) === JSON.stringify(event.subtags))) {
        current.push(event);
        continue;
      }
      const recombined: ReelEvent = {
        ...event,
        category: combined.category,
        categoryConfidence: combined.confidence,
        subtags: combined.subtags,
        classificationDetails: details,
      };
      current.push(recombined);
      rewrites.push(recombined);
      continue;
    }
    const classification = await classifyReel(event, 'local-rules');
    const category = classification?.category ?? null;
    if (
      category === event.category &&
      (classification?.confidence ?? null) === event.categoryConfidence &&
      JSON.stringify(classification?.subtags ?? []) === JSON.stringify(event.subtags)
    ) {
      current.push(event);
      continue;
    }

    const relabelled: ReelEvent = {
      ...event,
      category,
      categoryConfidence: classification?.confidence ?? null,
      subtags: classification?.subtags ?? [],
    };
    current.push(relabelled);
    rewrites.push(relabelled);
  }

  // Batched: a lexicon bump rewrites most of the history, and one transaction
  // per row took minutes at a realistic volume — long enough for an MV3 worker
  // to be killed partway, leaving the version stamp unwritten and the whole
  // pass retrying forever without ever finishing.
  await putReelEvents(rewrites);

  // The prior worker may have finished rewriting rows and stopped before saving
  // their summaries. Rebuild on every migration attempt, including zero rewrites.
  const rebuilt = [...groupByLocalDay(current)].map(([dateKey, dayEvents]) =>
    aggregateDay(dateKey, dayEvents, gapMs),
  );
  await putDailyAggregates(rebuilt);

  return rewrites.length;
}

/**
 * Runs a re-label only when the stored lexicon version is behind the current
 * one, so a normal extension reload does not rescan the whole history.
 */
export async function reclassifyIfLexiconChanged(
  mode: UserSettings['classificationMode'] = 'local-rules',
  gapMs?: number,
): Promise<number> {
  let stored: unknown;
  try {
    ({ [LEXICON_VERSION_KEY]: stored } = await chrome.storage.local.get(LEXICON_VERSION_KEY));
  } catch {
    return 0;
  }

  if (stored === LEXICON_VERSION) return 0;

  const changed = await reclassifyAll(mode, gapMs);

  try {
    await chrome.storage.local.set({ [LEXICON_VERSION_KEY]: LEXICON_VERSION });
  } catch {
    // Failing to record the version only means a repeat pass next load, which
    // is idempotent.
  }

  return changed;
}
