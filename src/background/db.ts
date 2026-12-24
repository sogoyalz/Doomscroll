// IndexedDB layer — the only module that touches persistent reel history.
//
// IndexedDB rather than chrome.storage.local because this grows without
// bound: chrome.storage has a ~10MB quota and no indexes, so every read would
// mean deserializing the entire history to filter it. Reel events are queried
// by time range constantly (aggregation, pattern detection), which is exactly
// what an index is for.

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  ClassificationResult,
  DailyAggregate,
  DetectionLogEntry,
  InterventionLogEntry,
  NewReelEvent,
  ReelEvent,
  Session,
} from '@shared/types.js';
import type { ReelAnalysis } from '@shared/analysis.js';
import { localDateKey, localDayRange, startOfLocalDayBefore } from '@shared/time.js';
import { aggregateDay } from '@shared/aggregation.js';

const DB_NAME = 'doomscroll';
// v2 adds detectionLog. v3 adds ReelEvent.authorHandle — an additive field
// needing no data migration: events written before it carry undefined, which
// reads as "not captured" and is normalised to null on the way out. v4 adds
// interventionLog. v5 indexes events by session and start time for bounded
// detection windows and full-session streaks.
const DB_VERSION = 6;

/** How long raw per-reel history is kept. Daily aggregates outlive it. */
export const RETENTION_DAYS = 90;

export interface DoomscrollDB extends DBSchema {
  reelEvents: {
    key: string;
    value: ReelEvent;
    indexes: {
      'by-startedAt': number;
      'by-session': string;
      'by-session-time': [string, number];
      'by-capture-day': string;
    };
  };
  sessions: {
    key: string;
    value: Session;
    indexes: { 'by-startedAt': number };
  };
  dailyAggregates: {
    key: string; // YYYY-MM-DD, local time
    value: DailyAggregate;
  };
  detectionLog: {
    key: string;
    value: DetectionLogEntry;
    indexes: { 'by-at': number };
  };
  interventionLog: {
    key: string;
    value: InterventionLogEntry;
    indexes: { 'by-at': number };
  };
}

let dbPromise: Promise<IDBPDatabase<DoomscrollDB>> | null = null;

/**
 * The shared connection.
 *
 * A failed open clears the cached promise so the next call retries — caching
 * a rejected promise would leave every future write failing against a stale
 * error for the life of the service worker.
 */
export function getDB(): Promise<IDBPDatabase<DoomscrollDB>> {
  if (!dbPromise) {
    dbPromise = openDB<DoomscrollDB>(DB_NAME, DB_VERSION, {
      // Guarded per store rather than switched on oldVersion, so upgrading
      // from any earlier version creates whatever is missing.
      upgrade(db, _oldVersion, _newVersion, tx) {
        if (!db.objectStoreNames.contains('reelEvents')) {
          const events = db.createObjectStore('reelEvents', { keyPath: 'id' });
          events.createIndex('by-startedAt', 'startedAt');
          events.createIndex('by-session', 'sessionId');
        }
        const events = tx.objectStore('reelEvents');
        if (!events.indexNames.contains('by-capture-day')) events.createIndex('by-capture-day', 'captureDays', { multiEntry: true });
        if (!events.indexNames.contains('by-session-time')) {
          events.createIndex('by-session-time', ['sessionId', 'startedAt']);
        }

        if (!db.objectStoreNames.contains('sessions')) {
          const sessions = db.createObjectStore('sessions', { keyPath: 'id' });
          sessions.createIndex('by-startedAt', 'startedAt');
        }

        if (!db.objectStoreNames.contains('dailyAggregates')) {
          db.createObjectStore('dailyAggregates', { keyPath: 'date' });
        }

        if (!db.objectStoreNames.contains('detectionLog')) {
          const log = db.createObjectStore('detectionLog', { keyPath: 'id' });
          log.createIndex('by-at', 'at');
        }

        if (!db.objectStoreNames.contains('interventionLog')) {
          const interventions = db.createObjectStore('interventionLog', { keyPath: 'id' });
          interventions.createIndex('by-at', 'at');
        }
      },

      // The connection can die under us — the user clearing site data is the
      // ordinary way. Without this the cache keeps handing out a dead handle
      // and every write throws against it; dropping it means the next call
      // opens a fresh one. The `.catch` below only covers a failure to open,
      // which is a different moment.
      terminated() {
        dbPromise = null;
      },
    }).catch((err: unknown) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

/**
 * Closes the shared connection and drops the cache.
 *
 * An open connection blocks `deleteDatabase` and version upgrades, so this
 * has to actually close rather than just forget the promise.
 */
export async function closeDB(): Promise<void> {
  if (!dbPromise) return;
  const pending = dbPromise;
  dbPromise = null;
  const db = await pending.catch(() => null);
  db?.close();
}

/**
 * Persists a finished reel view and folds it into its session.
 *
 * Both writes share one transaction: a session's reelCount and totalDuration
 * are derived from its events, so a partial write would leave them disagreeing
 * permanently.
 *
 * A null `classification` means the reel had no text to read, and is stored as
 * unclassified rather than being guessed at.
 */
export async function recordReelView(
  event: NewReelEvent,
  classification: ClassificationResult | null = null,
): Promise<ReelEvent> {
  return (await recordReelViewOnce(event, classification)).event;
}

export async function getReelEvent(id: string): Promise<ReelEvent | undefined> {
  return (await getDB()).get('reelEvents', id);
}

export async function recordReelViewOnce(
  event: NewReelEvent,
  classification: ClassificationResult | null = null,
  /** Minimal-mode views only: the derived analysis, since no text is kept to re-read. */
  analysis?: ReelAnalysis,
): Promise<{ event: ReelEvent; inserted: boolean }> {
  const db = await getDB();
  const tx = db.transaction(['reelEvents', 'sessions'], 'readwrite');

  // A lost acknowledgement can cause a retry. Deduplicate within the same
  // transaction as session totals, including concurrent deliveries.
  const previous = await tx.objectStore('reelEvents').get(event.id);
  if (previous) {
    await tx.done;
    return { event: previous, inserted: false };
  }

  const reelEvent: ReelEvent = {
    ...event,
    captureDays: event.calendar ? [...new Set([event.calendar.startDay, ...Object.keys(event.calendar.watchMsByDay)])] : undefined,
    review: undefined,
    classificationDetails: classification?.details,
    analysis: analysis ?? classification?.analysis,
    category: classification?.category ?? null,
    categoryConfidence: classification?.confidence ?? null,
    subtags: classification?.subtags ?? [],
  };

  const sessions = tx.objectStore('sessions');
  const existing = await sessions.get(event.sessionId);

  const session: Session = existing
    ? {
        ...existing,
        startedAt: Math.min(existing.startedAt, event.startedAt),
        endedAt: Math.max(existing.endedAt, event.endedAt),
        reelCount: existing.reelCount + 1,
        totalDurationMs: existing.totalDurationMs + event.watchDurationMs,
      }
    : {
        id: event.sessionId,
        startedAt: event.startedAt,
        endedAt: event.endedAt,
        reelCount: 1,
        totalDurationMs: event.watchDurationMs,
        dominantCategory: null,
      };

  const writes: Promise<unknown>[] = [tx.done];
  try {
    writes.push(tx.objectStore('reelEvents').put(reelEvent));
    writes.push(sessions.put(session));
  } catch (err) {
    // A write refused outright does not end the transaction by itself: the
    // other one would be kept, and a retry would take the view for saved.
    tx.abort();
    await Promise.allSettled(writes);
    throw err;
  }
  await Promise.all(writes);

  return { event: reelEvent, inserted: true };
}

/** Saved views of one session that began at or after `since`. */
export async function countSessionViews(sessionId: string, since: number): Promise<number> {
  const db = await getDB();
  return db.countFromIndex('reelEvents', 'by-session-time',
    IDBKeyRange.bound([sessionId, since], [sessionId, Number.MAX_SAFE_INTEGER]));
}

/** What the views saved on one local day add up to, by the same rule as the day's summary. */
export async function savedOnDay(date: string): Promise<{ reels: number; watchMs: number }> {
  const db = await getDB();
  const views = await db.getAllFromIndex('reelEvents', 'by-capture-day', date);
  return {
    reels: views.filter((view) => view.calendar?.startDay === date).length,
    watchMs: views.reduce((sum, view) => sum + (view.calendar?.watchMsByDay[date] ?? 0), 0),
  };
}

/** Reel events with `startedAt` in [from, to], oldest first. */
export async function getReelEvents(from: number, to: number): Promise<ReelEvent[]> {
  const db = await getDB();
  return db.getAllFromIndex('reelEvents', 'by-startedAt', IDBKeyRange.bound(from, to));
}

/** The most recent `limit` reel events, newest first — the pattern-detection window. */
export async function getRecentReelEvents(limit: number): Promise<ReelEvent[]> {
  const db = await getDB();
  const tx = db.transaction('reelEvents', 'readonly');
  const index = tx.objectStore('reelEvents').index('by-startedAt');

  const events: ReelEvent[] = [];
  for (
    let cursor = await index.openCursor(null, 'prev');
    cursor && events.length < limit;
    cursor = await cursor.continue()
  ) {
    events.push(cursor.value);
  }

  await tx.done;
  return events;
}

/** Newest first, scoped to one session and bounded without loading its history. */
export async function getRecentSessionEvents(
  sessionId: string,
  limit: number,
): Promise<ReelEvent[]> {
  const db = await getDB();
  const tx = db.transaction('reelEvents', 'readonly');
  const index = tx.store.index('by-session-time');
  const range = IDBKeyRange.bound([sessionId, 0], [sessionId, Number.MAX_SAFE_INTEGER]);
  const events: ReelEvent[] = [];
  for (
    let cursor = await index.openCursor(range, 'prev');
    cursor && events.length < limit;
    cursor = await cursor.continue()
  ) {
    events.push(cursor.value);
  }
  await tx.done;
  return events;
}

/** Streak length is independent of the shorter dominance window. */
export async function getSessionStreak(sessionId: string, category: string,
  categoryOf: (event: ReelEvent) => string | null = (event) => event.category): Promise<number> {
  const db = await getDB();
  const tx = db.transaction('reelEvents', 'readonly');
  const index = tx.store.index('by-session-time');
  const range = IDBKeyRange.bound([sessionId, 0], [sessionId, Number.MAX_SAFE_INTEGER]);
  let streak = 0;
  for (
    let cursor = await index.openCursor(range, 'prev');
    cursor;
    cursor = await cursor.continue()
  ) {
    const found = categoryOf(cursor.value);
    if (found === category) streak++;
    else if (found !== null) break;
  }
  await tx.done;
  return streak;
}

export async function getAllReelEvents(): Promise<ReelEvent[]> {
  const db = await getDB();
  return db.getAllFromIndex('reelEvents', 'by-startedAt');
}

/**
 * Every local day that may have events, oldest first, from the indexes alone.
 *
 * Each step jumps to the next day, so this takes two steps per day however
 * many views there are. A day can turn out empty: a view captured in another
 * time zone starts on one local day here and belongs to another.
 */
export async function getDaysWithEvents(): Promise<string[]> {
  const db = await getDB();
  const tx = db.transaction('reelEvents', 'readonly');
  const days = new Set<string>();
  for (let cursor = await tx.store.index('by-capture-day').openKeyCursor(); cursor;) {
    days.add(cursor.key);
    cursor = await cursor.continue(`${cursor.key}\0`);
  }
  for (let cursor = await tx.store.index('by-startedAt').openKeyCursor(); cursor;) {
    const day = localDateKey(cursor.key);
    days.add(day);
    cursor = await cursor.continue(localDayRange(day).to + 1);
  }
  await tx.done;
  return [...days].sort();
}

/** Position in start-time order: the last event a paged scan has seen. */
export interface EventCursor {
  startedAt: number;
  id: string;
}

/**
 * Up to `limit` events in start-time order, strictly after `after`.
 *
 * For passes over the whole history that must not hold the history lock for
 * their whole length (see reclassify.ts). Events sharing a start time are
 * ordered by id within the index, so (startedAt, id) is a total order and a
 * scan resumed from a saved cursor neither repeats nor skips an event.
 */
export async function getReelEventsPage(
  after: EventCursor | null,
  limit: number,
): Promise<ReelEvent[]> {
  const db = await getDB();
  const tx = db.transaction('reelEvents', 'readonly');
  const index = tx.store.index('by-startedAt');
  const range = after ? IDBKeyRange.lowerBound(after.startedAt) : undefined;
  const page: ReelEvent[] = [];
  for (
    let cursor = await index.openCursor(range);
    cursor && page.length < limit;
    cursor = await cursor.continue()
  ) {
    const event = cursor.value;
    if (after && event.startedAt === after.startedAt && event.id <= after.id) continue;
    page.push(event);
  }
  await tx.done;
  return page;
}

/** Rows per transaction for bulk writes. Large enough to amortise the
 *  transaction cost, small enough to stay responsive. */
const WRITE_CHUNK = 500;

/**
 * Writes many events, batched into a few transactions.
 *
 * One transaction per event is the obvious shape and the wrong one at this
 * scale: a lexicon bump rewrites the whole history, and at ~1000 reels a day
 * that is tens of thousands of round trips — minutes of blocking work, which
 * an MV3 worker is terminated partway through.
 */
export async function putReelEvents(events: ReelEvent[]): Promise<void> {
  for (let i = 0; i < events.length; i += WRITE_CHUNK) {
    const chunk = events.slice(i, i + WRITE_CHUNK);
    const db = await getDB();
    const tx = db.transaction('reelEvents', 'readwrite');
    const store = tx.objectStore('reelEvents');
    await Promise.all([...chunk.map((event) => store.put(event)), tx.done]);
  }
}

/** Writes many daily aggregates in one transaction. */
export async function putDailyAggregates(aggregates: DailyAggregate[]): Promise<void> {
  if (!aggregates.length) return;
  const db = await getDB();
  const tx = db.transaction('dailyAggregates', 'readwrite');
  const store = tx.objectStore('dailyAggregates');
  await Promise.all([...aggregates.map((a) => store.put(a)), tx.done]);
}

export async function getSession(id: string): Promise<Session | undefined> {
  const db = await getDB();
  return db.get('sessions', id);
}

/** Resolve a delayed capture against durable sessions without rewinding the active watermark. */
export async function sessionNear(start: number, end: number, gap: number): Promise<string | undefined> {
  const db = await getDB();
  const index = db.transaction('sessions').store.index('by-startedAt');
  for (let cursor = await index.openCursor(IDBKeyRange.upperBound(end + gap), 'prev');
       cursor; cursor = await cursor.continue()) {
    if (cursor.value.endedAt >= start - gap) return cursor.value.id;
  }
  return undefined;
}

/** The most recent `limit` scrolling sessions, newest first. */
export async function getRecentSessions(limit = 20): Promise<Session[]> {
  const db = await getDB();
  const tx = db.transaction('sessions', 'readonly');
  const index = tx.objectStore('sessions').index('by-startedAt');

  const sessions: Session[] = [];
  for (
    let cursor = await index.openCursor(null, 'prev');
    cursor && sessions.length < limit;
    cursor = await cursor.continue()
  ) {
    sessions.push(cursor.value);
  }

  await tx.done;
  return sessions;
}

/**
 * One session's reels, in the order they were watched.
 *
 * Order matters more here than anywhere else in this file: the drill-down
 * exists to make a run of one category visible as a contiguous block, and the
 * by-session index returns insertion order rather than time order.
 */
export async function getSessionEvents(sessionId: string): Promise<ReelEvent[]> {
  const db = await getDB();
  const events = await db.getAllFromIndex('reelEvents', 'by-session', sessionId);
  return events.sort((a, b) => a.startedAt - b.startedAt);
}

export async function putDailyAggregate(aggregate: DailyAggregate): Promise<void> {
  const db = await getDB();
  await db.put('dailyAggregates', aggregate);
}

/** Daily aggregates for the inclusive date-key range, oldest first. */
export async function getDailyAggregates(
  fromDateKey: string,
  toDateKey: string,
): Promise<DailyAggregate[]> {
  const db = await getDB();
  return db.getAll('dailyAggregates', IDBKeyRange.bound(fromDateKey, toDateKey));
}

/** Inserts or replaces a log entry, keyed by id. */
export async function putDetectionLog(entry: DetectionLogEntry): Promise<void> {
  const db = await getDB();
  await db.put('detectionLog', entry);
}

/** Detection decisions, newest first — the log-only review artifact. */
export async function getDetectionLog(limit = 200): Promise<DetectionLogEntry[]> {
  const db = await getDB();
  const tx = db.transaction('detectionLog', 'readonly');
  const index = tx.objectStore('detectionLog').index('by-at');

  const entries: DetectionLogEntry[] = [];
  for (
    let cursor = await index.openCursor(null, 'prev');
    cursor && entries.length < limit;
    cursor = await cursor.continue()
  ) {
    entries.push(cursor.value);
  }

  await tx.done;
  return entries;
}

/** Inserts or replaces an intervention record, keyed by id. */
export async function putInterventionLog(entry: InterventionLogEntry): Promise<void> {
  const db = await getDB();
  await db.put('interventionLog', entry);
}

/** Interruptions, newest first. */
export async function getInterventionLog(limit = 200): Promise<InterventionLogEntry[]> {
  const db = await getDB();
  const tx = db.transaction('interventionLog', 'readonly');
  const index = tx.objectStore('interventionLog').index('by-at');

  const entries: InterventionLogEntry[] = [];
  for (
    let cursor = await index.openCursor(null, 'prev');
    cursor && entries.length < limit;
    cursor = await cursor.continue()
  ) {
    entries.push(cursor.value);
  }

  await tx.done;
  return entries;
}

/** One intervention record by id, for correlating a dismissal back to it. */
export async function getInterventionById(
  id: string,
): Promise<InterventionLogEntry | undefined> {
  const db = await getDB();
  return db.get('interventionLog', id);
}

/**
 * Drops raw history older than the retention window.
 *
 * Daily aggregates are deliberately kept: they are small, and the trailing
 * baseline that pattern detection compares against is more useful the longer
 * it reaches back.
 */
export async function pruneOldData(
  now: number = Date.now(),
  retentionDays: number = RETENTION_DAYS,
  betweenBatches?: () => Promise<void>,
): Promise<number> {
  const cutoff = startOfLocalDayBefore(now, retentionDays);
  let total = 0;
  let from: number | undefined;
  for (;;) {
    const { deleted, more, next } = await pruneBatch(cutoff, from);
    from = next;
    total += deleted;
    if (!more) return total;
    await betweenBatches?.();
  }
}

// Commit only consistent snapshots. A restart resumes from the oldest remaining
// row, so no separate cursor or checkpoint can get ahead of the database.
async function pruneBatch(cutoff: number, from: number | undefined) {
  const db = await getDB();
  const tx = db.transaction(
    ['reelEvents', 'sessions', 'detectionLog', 'interventionLog', 'dailyAggregates'],
    'readwrite',
  );

  try {
    let deleted = 0;
    const reels = tx.objectStore('reelEvents');
    const events = reels.index('by-startedAt');
    const spill = new Map<string, number>();
    const touched = new Set<string>();
    const limit = 2 * WRITE_CHUNK;
    let more = false;
    let next = from;
    // Skip already scanned index ranges. Keep the last timestamp inclusive: the
    // next read sees our deletes but other rows can have the same start time.
    for (;;) {
      const expired = next === undefined ? IDBKeyRange.upperBound(cutoff, true)
        : IDBKeyRange.bound(next, cutoff, false, true);
      const batch = await events.getAll(expired, WRITE_CHUNK);
      for (const { calendar, sessionId } of batch) {
        touched.add(sessionId);
        if (!calendar) continue;
        for (const [day, duration] of Object.entries(calendar.watchMsByDay)) {
          if (day !== calendar.startDay && duration > 0) spill.set(day, (spill.get(day) ?? 0) + duration);
        }
      }
      await Promise.all(batch.map(async ({ id }) => reels.delete(id)));
      deleted += batch.length;
      if (batch.length < WRITE_CHUNK) break;
      next = batch.at(-1)!.startedAt;
      if (deleted >= limit) { more = true; break; }
    }

    const daily = tx.objectStore('dailyAggregates');
    for (const [day, duration] of spill) {
      const saved = await daily.get(day);
      if (saved) {
        await daily.put({ ...saved, archivedWatchMs: (saved.archivedWatchMs ?? 0) + duration });
      } else {
        const { from, to } = localDayRange(day);
        const [legacy, captured] = await Promise.all([
          events.getAll(IDBKeyRange.bound(from, to)),
          reels.index('by-capture-day').getAll(day),
        ]);
        await daily.put(aggregateDay(day, [...legacy.filter((event) => !event.calendar), ...captured], undefined, duration));
      }
    }

    const sessions = tx.objectStore('sessions');
    const range = IDBKeyRange.upperBound(cutoff, true);
    // After the last view, also sweep orphan sessions from older installations.
    if (!more) {
      const old = await sessions.index('by-startedAt').getAllKeys(range, WRITE_CHUNK);
      for (const id of old) touched.add(id);
      more = old.length === WRITE_CHUNK;
    }
    const bySession = reels.index('by-session');
    for (const id of touched) {
      const remaining = await bySession.getAll(id);
      if (!remaining.length) {
        await sessions.delete(id);
      } else {
        const session = await sessions.get(id);
        if (!session) continue;
        const totals = remaining.reduce((summary, event) => ({
          startedAt: Math.min(summary.startedAt, event.startedAt),
          endedAt: Math.max(summary.endedAt, event.endedAt),
          totalDurationMs: summary.totalDurationMs + event.watchDurationMs,
        }), { startedAt: Infinity, endedAt: 0, totalDurationMs: 0 });
        await sessions.put({ ...session, ...totals, reelCount: remaining.length, dominantCategory: null });
      }
    }

    // Bound log-only cleanup too, including installations with no raw views.
    for (const name of ['detectionLog', 'interventionLog'] as const) {
      const store = tx.objectStore(name);
      const keys = await store.index('by-at').getAllKeys(range, WRITE_CHUNK);
      await Promise.all(keys.map(async (key) => store.delete(key)));
      if (keys.length === WRITE_CHUNK) more = true;
    }

    await tx.done;
    return { deleted, more, next };
  } catch (error) {
    // Synchronous request failures do not automatically roll back queued deletes.
    try { tx.abort(); } catch { /* already aborted by IndexedDB */ }
    await tx.done.catch(() => {});
    throw error;
  }
}

/**
 * Wipes tracked history.
 *
 * Settings survive deliberately — they live in chrome.storage.local, and a
 * user clearing their history is not asking to be re-onboarded.
 */
export async function clearAllData(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ['reelEvents', 'sessions', 'dailyAggregates', 'detectionLog', 'interventionLog'],
    'readwrite',
  );
  await Promise.all([
    tx.objectStore('reelEvents').clear(),
    tx.objectStore('sessions').clear(),
    tx.objectStore('dailyAggregates').clear(),
    tx.objectStore('detectionLog').clear(),
    tx.objectStore('interventionLog').clear(),
    tx.done,
  ]);
}
