// Plain answers to "why no reminder?" and "why no label?".
//
// Built only from saved settings, counters and per-status counts. Nothing here
// looks at what a Reel was about, and nothing claims a cause it cannot see.

import type { AnalysisStatus, CoverageReport } from '@shared/analysis.js';
import type { DailyProgress } from '@shared/daily-limit.js';
import { hasLimit } from '@shared/settings.js';
import type { ReelCount } from '@shared/count-reminder.js';
import { formatDuration, formatTimestamp } from '@shared/format.js';
import { remindersPaused } from '@shared/intervene.js';
import { MIN_CHARGED_SAMPLE } from '@shared/patterns.js';
import type { TimeBudget } from '@shared/time-reminder.js';
import type { DetectionLogEntry, UserSettings } from '@shared/types.js';

const minutes = (n: number) => `${n} minute${n === 1 ? '' : 's'}`;

export function whyNoReminder(
  settings: UserSettings,
  state: {
    budget?: TimeBudget; count?: ReelCount;
    /** Today's use of each daily limit that is on, and whether its reminder was given. */
    daily?: Partial<Record<'time' | 'count', DailyProgress & { given: boolean }>>; baselineReady: boolean; canNotify: boolean; now: number;
    /** Why the personalized reminder may never start, and what to use instead. */
    reason?: string | null;
    latest?: Pick<DetectionLogEntry, 'reason' | 'chargedSample'> | null;
  },
): string[] {
  const { budget, count, daily, baselineReady, canNotify, now, reason, latest } = state;
  if (!settings.trackingEnabled) return ['Tracking is off, so nothing is counted and no reminder can appear.'];
  if (remindersPaused(settings, now)) {
    return [`You paused reminders until ${formatTimestamp(settings.remindersPausedUntil)}. You can resume them from the toolbar popup.`];
  }
  const { timeReminderMinutes: limit, reelReminderCount: reels } = settings;
  if (!hasLimit(settings) && !settings.repetitionEnabled && !settings.interventionEnabled) {
    return ['No reminder is switched on. A choice in the “Choose your reminders” box counts only after you press Save.'];
  }

  const live = (lastEnd: number) => now - lastEnd <= settings.sessionGapThresholdMs;
  const gap = minutes(Math.round(settings.sessionGapThresholdMs / 60_000));
  const again = `One appears per session; a new session starts after ${gap} away from Reels.`;
  const why: string[] = [];
  if (limit) {
    const current = budget && budget.limitMinutes === limit && live(budget.lastEnd) ? budget : undefined;
    why.push(
      current?.delivered
        ? `Time: this session’s reminder was already given. ${again}`
        : `Time: ${formatDuration(current?.spentMs ?? 0)} of ${formatDuration(current?.targetMs ?? limit * 60_000)} counted. ` +
          'Time counts only while a Reel is on screen in the window you are using, and stops after 90 seconds without moving the pointer, typing or scrolling. ' +
          `After ${gap} away it starts again from zero.`,
    );
  }
  if (reels) {
    const current = count?.sessionId && count.limit === reels && live(count.lastEnd) ? count : undefined;
    why.push(
      current?.delivered
        ? `Reel count: this session’s reminder was already given. ${again}`
        : `Reel count: ${current?.seen ?? 0} of ${current?.target ?? reels} Reels counted. A Reel counts once it is saved.`,
    );
  }
  for (const unit of ['time', 'count'] as const) {
    const today = daily?.[unit];
    if (!today) continue;
    const show = (n: number) => (unit === 'time' ? formatDuration(n) : String(n));
    why.push(`${unit === 'time' ? 'Daily time' : 'Daily Reels'}: ${show(today.used)} of ${show(today.limit)} used today, all sessions together. ` +
      (today.given ? 'Today’s reminder was already given. It starts again at midnight.'
        : today.reached ? 'The reminder appears on the next Reel in front of you.' : 'One reminder per day.'));
  }
  if (settings.repetitionEnabled) {
    why.push(
      settings.collectionMode === 'minimal'
        ? 'Repeated wording: not available with minimal collection, because no text is kept.'
        : 'Repeated wording: needs five different Reels with similar wording among the last six.',
    );
  }
  if (settings.interventionEnabled) {
    why.push(
      !settings.watchedCategories.length
        ? 'Personalized: no kind of content is chosen under “Categories worth flagging” in Advanced, so it can never appear.'
        : baselineReady
          ? 'Personalized: appears only when one emotional tone is well above your usual amount. ' +
            `It needs ${MIN_CHARGED_SAMPLE} clearly emotional Reels among your latest ${settings.patternWindowSize}` +
            (latest?.reason === 'insufficient-charged-sample' ? `; the last check found ${latest.chargedSample ?? 0}.` : '.')
          : reason
            ? `Personalized: may never start for you. ${reason}`
            : 'Personalized: still waiting for enough history to compare with.',
    );
  }
  if (settings.reminderChannel === 'desktop') {
    why.push(
      canNotify
        ? 'Delivery: your computer’s Focus or Do Not Disturb setting can hide a desktop notification.'
        : 'Delivery: Chrome has no permission for desktop notifications, so reminders appear on the Instagram page.',
    );
  }
  why.push('Different kinds of reminder are kept ten minutes apart, but a time, Reel or daily limit you set waits only one minute after another reminder. Only a session’s Reel limit waits the full ten after the session’s time limit.');
  return why;
}

const NO_LABEL: Record<Exclude<AnalysisStatus, 'classified'>, string> = {
  'missing-metadata': 'had no caption, hashtags or sound name to read',
  'incomplete-caption': 'had a caption Instagram cut off, and the rest was not clear enough',
  'no-recognized-topic': 'had text, but no words Doomscroll knows',
  'low-confidence': 'had only a weak hint, so no label was given',
  ambiguous: 'pointed to more than one label equally',
  'unsupported-language': 'were in a language Doomscroll cannot read yet',
  'not-analyzed': 'were saved without the details needed to explain them',
};

/** Most common reason first. */
export function whyNoLabel({ total, pending, status }: Pick<CoverageReport, 'total' | 'pending' | 'status'>): string[] {
  const waiting = pending > 0 ? [`${pending} older Reels are still being re-read after an update.`] : [];
  if (total === 0) return waiting.length ? waiting : ['No Reels have been saved yet.'];
  const reasons = (Object.keys(NO_LABEL) as (keyof typeof NO_LABEL)[])
    .filter((key) => status[key] > 0)
    .sort((a, b) => status[b] - status[a])
    .map((key) => `${status[key]} ${NO_LABEL[key]}.`);
  return [`${status.classified} of ${total} Reels got a label.`, ...reasons, ...waiting];
}
