// Decides whether a view's image and sound are worth reading.
//
// Reading them takes seconds on a fast laptop, and views are processed one
// after another, so every job delays the views behind it. Text costs almost
// nothing and always runs. Whatever is skipped here, the view is still saved.

import type { ReelAnalysis } from '@shared/analysis.js';
import type { MediaReport } from '@shared/media.js';

/** Views holding a frame or sound in memory at once, including the running one. */
export const MAX_MEDIA_JOBS = 3;
/** More than one matching word or phrase: "wait for it" alone scores 0.67. */
export const ENOUGH_SCORE = 0.8;
/** Watched for less than this: too little sound to use, and not much of a view. */
export const MIN_MEDIA_WATCH_MS = 3000;
/** After waiting this long the feed has moved on, and views behind are waiting too. */
export const MAX_MEDIA_WAIT_MS = 12_000;
/** This many failures in a row pause image and sound for a while. */
export const FAILURES_BEFORE_PAUSE = 2;
export const PAUSE_MS = 10 * 60_000;

export type MediaSkip = 'short-view' | 'waited' | 'not-needed' | 'backed-off';

/** The page's text already names a topic well, so more evidence would change little. */
export function textIsEnough(analysis: ReelAnalysis): boolean {
  return analysis.status === 'classified' && analysis.topic !== null &&
    analysis.inputs.caption !== 'truncated' && (analysis.score ?? 0) >= ENOUGH_SCORE &&
    analysis.sources.some((source) => source === 'caption' || source === 'hashtags');
}

/** Kept in memory only: a restarted worker starts with a clean slate. */
export function createMediaSchedule() {
  let failures = 0;
  let pausedUntil = 0;
  return {
    /** Why to skip this view, cheapest reasons first, or null to read it. */
    skip(view: { watchMs: number; waitedMs: number; now: number; analysis: () => ReelAnalysis }): MediaSkip | null {
      if (view.now < pausedUntil) return 'backed-off';
      if (view.waitedMs > MAX_MEDIA_WAIT_MS) return 'waited';
      if (view.watchMs < MIN_MEDIA_WATCH_MS) return 'short-view';
      return textIsEnough(view.analysis()) ? 'not-needed' : null;
    },
    /** One finished job. Cancelled work says nothing about this computer and is not reported here. */
    finished(report: Pick<MediaReport, 'ocr' | 'speech'>, now: number): void {
      const bad = [report.ocr, report.speech].some((state) => state === 'timeout' || state === 'failed');
      failures = bad ? failures + 1 : 0;
      if (failures < FAILURES_BEFORE_PAUSE) return;
      pausedUntil = now + PAUSE_MS;
      failures = 0;
    },
    reset(): void {
      failures = 0;
      pausedUntil = 0;
    },
  };
}
