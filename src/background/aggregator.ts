// Materializes daily aggregates from raw reel events.
//
// Aggregates have to be written, not computed on demand: raw events are
// pruned after 90 days and the aggregates outlive them, so a day that was
// never rolled up is lost permanently once its events age out.
//
// Recomputing on every reel would mean a write per scroll, so days are marked
// dirty and flushed on a debounced alarm. The dirty set lives in
// chrome.storage.local rather than module scope because MV3 kills the service
// worker after ~30s idle — anything held in memory is gone by the time the
// alarm fires.

import {
  getDB,
  getDailyAggregates,
  getDaysWithEvents,
  getReelEvents,
  putDailyAggregate,
  putDailyAggregates,
} from './db.js';
import { aggregateDay } from '@shared/aggregation.js';
import { localDateKey, localDayRange } from '@shared/time.js';
import type { DailyAggregate, ReelEvent } from '@shared/types.js';

/** Storage key for the set of days awaiting a rollup. Exported for tests. */
export const DIRTY_DAYS_KEY = 'doomscroll:dirtyDays';

/** One local day's rows: those captured on it, and those saved before capture days existed. */
async function readDay(dateKey: string, isLegacy: (event: ReelEvent) => boolean) {
  const { from, to } = localDayRange(dateKey);
  const db = await getDB();
  const [started, captured] = await Promise.all([
    db.countFromIndex('reelEvents', 'by-startedAt', IDBKeyRange.bound(from, to)),
    db.getAllFromIndex('reelEvents', 'by-capture-day', dateKey)]);
  // Older rows are found by start time only. When the first read already holds
  // every row that began on this day, there are none.
  const within = captured.filter(event => event.startedAt >= from && event.startedAt <= to).length;
  const legacy = within === started ? [] : (await getReelEvents(from, to)).filter(isLegacy);
  return [...legacy, ...captured];
}

/** Recomputes one local day from its events and persists the result. */
export async function recomputeDay(dateKey: string, gapMs?: number): Promise<DailyAggregate> {
  const db = await getDB();
  const [events, saved] = await Promise.all([
    readDay(dateKey, event => !event.calendar), db.get('dailyAggregates', dateKey)]);
  if (!events.length && saved) return saved;
  const aggregate = aggregateDay(dateKey, events, gapMs, saved?.archivedWatchMs);
  await putDailyAggregate(aggregate);
  return aggregate;
}

/** A day's rows as a pass over the whole history would group them, in start order. */
async function eventsOfDay(dateKey: string): Promise<ReelEvent[]> {
  return (await readDay(dateKey, event => !event.captureDays))
    .sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1));
}

async function readDirtyDays(): Promise<string[]> {
  const { [DIRTY_DAYS_KEY]: stored } = await chrome.storage.local.get(DIRTY_DAYS_KEY);
  return Array.isArray(stored)
    ? stored.filter((day): day is string => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day))
    : [];
}

export const AGGREGATE_ALARM = 'doomscroll:aggregate';

/** chrome.alarms clamps anything shorter, so one minute is the floor. */
export const AGGREGATE_DELAY_MINUTES = 1;

/**
 * Schedules the dirty-day flush, keeping at most one alarm pending.
 *
 * Deliberately a THROTTLE, not a debounce. `chrome.alarms.create` replaces any
 * existing alarm of the same name, so re-creating it on every reel pushed the
 * deadline back a minute each time — during continuous scrolling (a reel every
 * few seconds) it never fired at all, and the day's aggregate went
 * unmaterialised for the entire sitting. Scrolling across midnight made it
 * worse: yesterday stayed stale, while GET_STATS only ever recomputes today
 * and detection reads yesterday as part of its baseline.
 */
export async function scheduleAggregateFlush(): Promise<void> {
  try {
    if (await chrome.alarms.get(AGGREGATE_ALARM)) return;
    await chrome.alarms.create(AGGREGATE_ALARM, { delayInMinutes: AGGREGATE_DELAY_MINUTES });
  } catch {
    // The markers survive for the next worker wake or daily maintenance.
  }
}

/**
 * Notes that a day's events are about to change, under the history queue.
 */
export async function markDayDirty(timestamp: number, dateKey = localDateKey(timestamp)): Promise<void> {
  await stageDirtyDays([dateKey]);
}

export async function stageDirtyDays(dates: Iterable<string>): Promise<() => Promise<void>> {
  const dirty = await readDirtyDays();
  const next = [...new Set([...dirty, ...dates])];
  if (next.length === dirty.length) return async () => {};
  await chrome.storage.local.set({ [DIRTY_DAYS_KEY]: next });
  return () => dirty.length
    ? chrome.storage.local.set({ [DIRTY_DAYS_KEY]: dirty })
    : chrome.storage.local.remove(DIRTY_DAYS_KEY);
}

export async function restoreAggregateAlarm(): Promise<void> {
  if ((await readDirtyDays()).length) await scheduleAggregateFlush();
}

/**
 * Called under the history queue. Keep each marker until its write commits.
 * `later` stays marked: its caller is about to change those days again.
 */
export async function flushDirtyDays(gapMs?: number, later: readonly string[] = []): Promise<string[]> {
  const dirty = (await readDirtyDays()).filter((day) => !later.includes(day));
  for (const dateKey of dirty) {
    await recomputeDay(dateKey, gapMs);
    const current = await readDirtyDays();
    await chrome.storage.local.set({ [DIRTY_DAYS_KEY]: current.filter(day => day !== dateKey) });
  }
  return dirty;
}

/**
 * Rolls up days that have events but no aggregate.
 *
 * Runs on every install and update, with new views waiting behind it, and
 * normally finds nothing to do. So it compares dates first and reads only the
 * days that are missing.
 */
export async function backfillMissingAggregates(gapMs?: number): Promise<string[]> {
  const days = await getDaysWithEvents();
  if (!days.length) return [];
  const existing = new Set((await getDailyAggregates(days[0]!, days.at(-1)!)).map((a) => a.date));

  const written: string[] = [];
  for (const dateKey of days) {
    if (existing.has(dateKey)) continue;
    const events = await eventsOfDay(dateKey);
    if (!events.length) continue;
    await putDailyAggregate(aggregateDay(dateKey, events, gapMs));
    written.push(dateKey);
  }
  return written;
}

/**
 * Rebuilds every day that still has events, against the given session gap.
 *
 * `sessionGapThresholdMs` is not just a query parameter — it is baked into
 * `longestBingeMs` when a day is rolled up. Nothing recomputed history when
 * the user changed it, and only today is ever recomputed on demand, so the
 * dashboard showed today under the new rule and every previous day under the
 * old one. On the same five reels a two-minute gap gives a 2m05s longest
 * binge and a ten-minute gap gives 8m05s, so the chart was comparing days
 * measured in different units without saying so.
 *
 * Distinct from backfillMissingAggregates, which deliberately skips any day
 * that already has an aggregate — that is what made this unfixable by simply
 * running the backfill again.
 *
 * Days whose events have aged out are left untouched. Their aggregate is all
 * that survives them, and recomputing one against no events writes a zero
 * over real history.
 */
export async function recomputeAllDays(gapMs?: number): Promise<string[]> {
  const days = await getDaysWithEvents();
  if (!days.length) return [];
  const saved = new Map((await getDailyAggregates(days[0]!, days.at(-1)!))
    .map((day) => [day.date, day.archivedWatchMs]));
  // A day at a time: 100,000 views at once hold 135 MB in the worker.
  const rebuilt: DailyAggregate[] = [];
  for (const dateKey of days) {
    const events = await eventsOfDay(dateKey);
    if (events.length) rebuilt.push(aggregateDay(dateKey, events, gapMs, saved.get(dateKey)));
  }
  // One transaction rather than one per day: a year of history is hundreds of
  // writes, and an MV3 worker killed partway through would leave the rebuild
  // half-applied — precisely the mixed-units state this exists to remove.
  await putDailyAggregates(rebuilt);
  return rebuilt.map((day) => day.date);
}
