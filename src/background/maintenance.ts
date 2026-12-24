// Work that must be finished even if Chrome stops the worker halfway through.
//
// Each job writes its mark first and removes it last. A mark found when a
// worker starts means the previous one was stopped in between, and the job,
// which is safe to repeat, runs again.

import { DISCARD_VIEWS_BEFORE_KEY } from '@shared/pending-views.js';

/** A deletion of everything has started. */
export const CLEARING_KEY = 'doomscroll:clearing';
/** The session gap changed and past days are not yet counted with the new one. */
export const REBUILD_KEY = 'doomscroll:rebuildDays';
/** When history past its retention was last deleted. */
export const LAST_PRUNE_KEY = 'doomscroll:lastPrune';

export const PRUNE_PERIOD_MINUTES = 24 * 60;

export const mark = (key: string): Promise<void> => chrome.storage.local.set({ [key]: true });
export const unmark = (key: string): Promise<void> => chrome.storage.local.remove(key);
export async function isMarked(key: string): Promise<boolean> {
  return (await chrome.storage.local.get(key))[key] === true;
}

/**
 * The daily deletion's alarm. Chrome may drop alarms when it restarts; counted
 * from the last deletion, someone who restarts every day still gets one.
 */
export async function pruneAlarm(now: number): Promise<chrome.alarms.AlarmCreateInfo> {
  const { [LAST_PRUNE_KEY]: last } = await chrome.storage.local.get(LAST_PRUNE_KEY);
  if (typeof last !== 'number') return { periodInMinutes: PRUNE_PERIOD_MINUTES };
  const since = (now - last) / 60_000;
  // A last time in the future means the clock was corrected.
  const left = since < 0 ? 1 : Math.max(1, Math.ceil(PRUNE_PERIOD_MINUTES - since));
  return { delayInMinutes: left, periodInMinutes: PRUNE_PERIOD_MINUTES };
}

/**
 * Views that began at or before this time are not saved: tracking was off, or
 * everything was deleted. A time that has not come yet was written while the
 * computer's clock was ahead, and would refuse every view until then.
 */
export async function discardCutoff(now: number): Promise<number | undefined> {
  const { [DISCARD_VIEWS_BEFORE_KEY]: cutoff } = await chrome.storage.local.get(DISCARD_VIEWS_BEFORE_KEY);
  if (cutoff === undefined) return undefined;
  if (typeof cutoff !== 'number' || Number.isNaN(cutoff)) return Infinity;
  if (cutoff <= now) return cutoff;
  await chrome.storage.local.set({ [DISCARD_VIEWS_BEFORE_KEY]: now });
  return now;
}
