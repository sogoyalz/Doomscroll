// Re-labels stored history when the lexicon changes.
//
// Possible because a ReelEvent keeps the inputs classification was derived
// from — captionText, hashtags, audioName — rather than discarding them after
// the first pass. That makes tuning the lexicon against a real feed practical:
// edit the terms, bump LEXICON_VERSION, reload, and existing history is
// re-scored instead of having to be thrown away.

import {
  getAllReelEvents,
  getReelEventsPage,
  putDailyAggregates,
  putReelEvents,
  type EventCursor,
} from './db.js';
import { flushDirtyDays, stageDirtyDays } from './aggregator.js';
import { classifyReel } from './classify.js';
import { classify } from '@shared/classifier.js';
import { isModelEngine } from '@shared/engines.js';
import { combineForInput } from '@shared/model-labels.js';
import { aggregateDay, groupByLocalDay } from '@shared/aggregation.js';
import { LEXICON_VERSION } from '@shared/lexicon.js';
import { analyze, isCurrent } from '@shared/analysis.js';
import { getSettings } from '@shared/settings.js';
import { localDateKey } from '@shared/time.js';
import type { ReelEvent, UserSettings } from '@shared/types.js';

// Renamed whenever stored days gain something only a full pass can fill in,
// so the pass runs once more even if the word lists did not change.
const LEXICON_VERSION_KEY = 'doomscroll:lexiconVersionWithEvidence';
/** Where an unfinished incremental pass resumes: `{ version, after }`. */
export const RECLASSIFY_PROGRESS_KEY = 'doomscroll:reclassifyProgress';
/** Events re-labelled per locked step. Small enough that a new view waits milliseconds, not the whole pass. */
export const RECLASSIFY_CHUNK = 200;

/**
 * The event as the current lexicon would label it, or null when nothing changes.
 *
 * Model inference is for new views: a large archive is never re-run through
 * the model inside a short-lived worker. Saved model predictions are instead
 * re-combined with the current word lists, which needs no inference, and
 * everything else is re-scored with the rules.
 */
async function relabel(event: ReelEvent): Promise<ReelEvent | null> {
  // Minimal-mode views kept no text; re-scoring would erase their category.
  if (event.minimized || event.mediaReport) return null;
  if (event.classificationDetails) {
    const stored = event.classificationDetails;
    // Rules-fallback rows keep their label: they were already the rules'.
    if (!isModelEngine(stored.engine)) return null;
    // Rows saved by the earliest model builds carry no separate model
    // confidences, so combineWithRules derives them from categoryConfidence.
    // Once that has been discounted for a truncated caption, deriving again
    // would discount it again on every re-label (and drop a tone label below
    // its threshold). Record the raw values the first time instead.
    const details = {
      ...stored,
      toneConfidence:
        stored.toneConfidence ?? (event.category === stored.tone ? (event.categoryConfidence ?? 0) : 0),
      topicConfidence:
        stored.topicConfidence ?? (event.category === stored.topic ? (event.categoryConfidence ?? 0) : 0),
    };
    const combined = combineForInput(
      classify({ ...event, audioName: null }),
      {
        category: event.category ?? 'neutral',
        confidence: event.categoryConfidence ?? 0,
        subtags: event.subtags,
        details,
      },
      event,
    );
    // Null here means "unknown" (a truncated caption the model could only
    // call neutral), and that is a change when the row says otherwise.
    if (!combined) {
      return event.category === null
        ? null
        : { ...event, category: null, categoryConfidence: null, subtags: [], classificationDetails: details };
    }
    if (
      (combined.category === event.category &&
        combined.confidence === event.categoryConfidence &&
        JSON.stringify(combined.subtags) === JSON.stringify(event.subtags))
    ) {
      return null;
    }
    return {
      ...event,
      category: combined.category,
      categoryConfidence: combined.confidence,
      subtags: combined.subtags,
      classificationDetails: details,
    };
  }
  const classification = await classifyReel(event, 'local-rules');
  const category = classification?.category ?? null;
  if (
    category === event.category &&
    (classification?.confidence ?? null) === event.categoryConfidence &&
    JSON.stringify(classification?.subtags ?? []) === JSON.stringify(event.subtags)
  ) {
    return null;
  }
  return {
    ...event,
    category,
    categoryConfidence: classification?.confidence ?? null,
    subtags: classification?.subtags ?? [],
  };
}

/**
 * Adds or refreshes the stored analysis, which dashboards read instead of
 * re-scoring every reel. The analysis depends only on the text and on the
 * lexicon and taxonomy versions, so a relabel alone never makes it stale.
 * Minimal-mode rows kept no text and keep what they were saved with.
 */
function withCurrentAnalysis(event: ReelEvent, relabeled: ReelEvent | null): ReelEvent | null {
  const base = relabeled ?? event;
  if (base.minimized || base.mediaReport || (!relabeled && isCurrent(base.analysis))) return null;
  // Preserve the earliest known snapshot. Legacy rows have no verifiable capture build.
  return { ...base, analysis: analyze(base), reclassifiedAt: Date.now(),
    priorAnalysis: event.priorAnalysis ?? {
      category: event.category, score: event.categoryConfidence,
      classifier: event.analysis?.classifierVersion, taxonomy: event.analysis?.taxonomyVersion,
      topic: event.analysis?.topic, tone: event.analysis?.tone,
    } };
}

/**
 * Re-scores every stored event and rebuilds every daily aggregate, in one go.
 *
 * Holds its caller's lock for the whole history, so it is for tests and
 * explicit maintenance only; the automatic path is the incremental
 * reclassifyIfLexiconChanged. Returns the number of events whose label
 * changed; rows that only gained a current analysis are not counted.
 */
export async function reclassifyAll(
  mode: UserSettings['classificationMode'] = 'local-rules',
  gapMs?: number,
): Promise<number> {
  void mode;
  const events = await getAllReelEvents();
  if (!events.length) return 0;

  const current: ReelEvent[] = [];
  const rewrites: ReelEvent[] = [];
  let changed = 0;
  for (const event of events) {
    const relabeled = await relabel(event);
    if (relabeled) changed++;
    const next = withCurrentAnalysis(event, relabeled);
    current.push(next ?? event);
    if (next) rewrites.push(next);
  }
  await putReelEvents(rewrites);
  const rebuilt = [...groupByLocalDay(current)].map(([dateKey, dayEvents]) =>
    aggregateDay(dateKey, dayEvents, gapMs),
  );
  await putDailyAggregates(rebuilt);
  return changed;
}

/** Runs one step of work; the worker passes its history lock here. */
export type StepRunner = <T>(step: () => Promise<T>) => Promise<T>;
const direct: StepRunner = (step) => step();

interface Progress {
  version: number;
  after: EventCursor | null;
}

function readProgress(value: unknown): Progress | null {
  const p = value as Partial<Progress> | null | undefined;
  if (!p || p.version !== LEXICON_VERSION) return null;
  const a = p.after as Partial<EventCursor> | null | undefined;
  if (a === null) return { version: LEXICON_VERSION, after: null };
  if (a && typeof a.startedAt === 'number' && Number.isFinite(a.startedAt) && typeof a.id === 'string') {
    return { version: LEXICON_VERSION, after: { startedAt: a.startedAt, id: a.id } };
  }
  return null;
}

/**
 * One locked step: re-label the next chunk, rebuild its days' summaries, and
 * save the position.
 *
 * Days are marked dirty BEFORE the rewritten rows are written, so a worker
 * stopped between the two leaves a marker that the normal flush picks up,
 * rather than rewritten rows whose summary nobody knows is stale. Summaries
 * are rebuilt from the store (flushDirtyDays), not from a snapshot taken at
 * the start of the pass, so views saved between steps are included.
 */
async function reclassifyStep(
  after: EventCursor | null,
  pageSize: number,
): Promise<{ next: EventCursor | null; changed: number; done: boolean }> {
  // Read under the lock, per step: the pass spans many steps, and a session
  // gap changed between them (which rebuilds every day under the new gap)
  // must not be undone by later steps rebuilding days under the old one.
  const gapMs = (await getSettings()).sessionGapThresholdMs;
  const page = await getReelEventsPage(after, pageSize);
  const rewrites: ReelEvent[] = [];
  let changed = 0;
  for (const event of page) {
    const relabeled = await relabel(event);
    if (relabeled) changed++;
    const next = withCurrentAnalysis(event, relabeled);
    if (next) rewrites.push(next);
  }
  // Every day in the chunk, not just the rewritten ones: a pass also repairs
  // summaries a previous worker left stale after committing new labels, which
  // is invisible from the labels alone. Chunks follow start time, so this is
  // one or two days per step.
  const daysOf = (event: ReelEvent) => event.captureDays ?? [localDateKey(event.startedAt)];
  await stageDirtyDays(new Set(page.flatMap(daysOf)));
  await putReelEvents(rewrites);
  const last = page.at(-1);
  const next = last ? { startedAt: last.startedAt, id: last.id } : after;
  const done = page.length < pageSize;
  // The next step usually goes on with the same day. Rebuilding a busy day once
  // per step read it many times over; its marker stays until the day is finished.
  await flushDirtyDays(gapMs, last && !done ? daysOf(last) : []);

  if (!done) {
    await chrome.storage.local.set({
      [RECLASSIFY_PROGRESS_KEY]: { version: LEXICON_VERSION, after: next },
    });
  }
  // Labels that changed; analysis-only refreshes are written but not counted.
  return { next, changed, done };
}

let running: Promise<number> | null = null;

/**
 * Re-labels stored history when the lexicon version moved, without blocking
 * new views.
 *
 * The pass used to run as one task under the history lock: every incoming
 * view waited behind a scan of the whole archive (seconds at tens of
 * thousands of reels), and its summary rebuild came from a snapshot taken
 * before those views were written. Now each chunk of RECLASSIFY_CHUNK events
 * is its own step through `runStep`, the worker's lock, and the loop yields
 * between steps so queued views run in the gaps. Progress is saved after
 * every step, so a worker stopped mid-pass resumes rather than restarting.
 *
 * Only one pass runs per worker; a second call while one is in flight gets
 * the same promise. Resolves to the number of events that changed.
 */
export function reclassifyIfLexiconChanged(
  mode: UserSettings['classificationMode'] = 'local-rules',
  runStep: StepRunner = direct,
  pageSize = RECLASSIFY_CHUNK,
): Promise<number> {
  void mode;
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new RangeError("Invalid page size");
  if (running) return running;
  running = runPass(runStep, pageSize).finally(() => {
    running = null;
  });
  return running;
}

async function runPass(runStep: StepRunner, pageSize: number): Promise<number> {
  let stored: Record<string, unknown>;
  try {
    stored = await chrome.storage.local.get([LEXICON_VERSION_KEY, RECLASSIFY_PROGRESS_KEY]);
  } catch {
    return 0;
  }
  if (stored[LEXICON_VERSION_KEY] === LEXICON_VERSION) return 0;

  let after = readProgress(stored[RECLASSIFY_PROGRESS_KEY])?.after ?? null;
  let changed = 0;
  for (;;) {
    const step = await runStep(() => reclassifyStep(after, pageSize));
    changed += step.changed;
    after = step.next;
    if (step.done) break;
    // Let views queued behind this step run before taking the lock again.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  try {
    await chrome.storage.local.set({ [LEXICON_VERSION_KEY]: LEXICON_VERSION });
    await chrome.storage.local.remove(RECLASSIFY_PROGRESS_KEY);
  } catch {
    // Failing to record the version only means a repeat pass next load, which
    // is idempotent.
  }
  return changed;
}
