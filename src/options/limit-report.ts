// Says in plain words what the reminder record shows, and turns it into a
// short text the person can copy. Counts, times and settings only: no Reel,
// caption, creator or address is ever part of it.

import type { DailyDay } from '@shared/daily-limit.js';
import { hasLimit } from '@shared/settings.js';
import type { ReelCount } from '@shared/count-reminder.js';
import { formatDuration, formatTimestamp } from '@shared/format.js';
import type { HeldBack, LimitTrace, PageState, RefusedReport } from '@shared/limit-trace.js';
import { describeDelivery, type NotificationHealth } from '@shared/notification-health.js';
import type { TimeBudget } from '@shared/time-reminder.js';
import type { UserSettings } from '@shared/types.js';

const PAGE: Record<PageState, string> = {
  counting: 'time was being counted',
  hidden: 'the Instagram tab was not visible',
  'other-window': 'another window or the address bar was in use',
  idle: 'nothing had been moved, typed or scrolled for 90 seconds',
  'no-reel': 'no Reel was found in the middle of the page',
  covered: 'a reminder was covering the page',
  break: 'a break was running',
  'not-reels': 'the page was not a Reels page',
};

const REFUSED: Record<RefusedReport, string> = {
  invalid: 'the times did not make sense, for example after a clock change',
  late: 'they arrived too late',
  'before-delete': 'they were from before history was deleted or tracking was paused',
  'tracking-off': 'tracking was off',
  break: 'a break was running',
};

const HELD: Record<HeldBack, string> = {
  late: 'the computer was too busy to show it in time',
  'reminders-paused': 'reminders were paused',
  'page-not-ready': 'no Reel was in front at that moment',
  'too-soon': 'another reminder had just been shown',
  'not-shown': 'the page did not confirm it',
};

const times = (n: number) => (n === 1 ? 'once' : `${n} times`);
const KIND: Record<string, string> = { time: 'time', count: 'Reel', 'daily-time': 'daily time', 'daily-count': 'daily Reel' };

/** What the record says about the limits that are on. Empty when none is. */
export function limitFacts(settings: UserSettings, trace: LimitTrace, now: number): string[] {
  if (!settings.trackingEnabled || !hasLimit(settings)) return [];
  const facts: string[] = [];
  if (settings.timeReminderMinutes || settings.dailyMinutes) {
    if (!trace.counted.count) {
      facts.push(`No viewing time has arrived since ${formatTimestamp(trace.since)}. Keep a Reel open in the window in front. If Instagram was already open before an update, reload it.`);
    } else {
      facts.push(`Viewing time last arrived ${formatTimestamp(trace.counted.at)}.`);
    }
    // While time is still arriving, an older reason for a pause only confuses.
    if (trace.page && trace.page.state !== 'counting' && now - trace.counted.at > 10_000)
      facts.push(`The clock stopped ${formatTimestamp(trace.page.at)}, because ${PAGE[trace.page.state]}.`);
    for (const [reason, entry] of Object.entries(trace.refused))
      facts.push(`Time was not added ${times(entry.count)} (last ${formatTimestamp(entry.at)}): ${REFUSED[reason as RefusedReport]}.`);
  }
  for (const [key, entry] of Object.entries(trace.held)) {
    const [kind, reason] = key.split(':') as [string, HeldBack];
    facts.push(`The ${KIND[kind]} reminder was due but held back ${times(entry!.count)} (last ${formatTimestamp(entry!.at)}): ${HELD[reason]}.`);
  }
  return facts;
}

export interface ReportInput {
  settings: UserSettings;
  trace: LimitTrace;
  health: NotificationHealth;
  budget?: TimeBudget;
  count?: ReelCount;
  days: DailyDay[];
  permission: string;
  build: string;
  now: number;
}

/** One text with everything needed to explain a missing reminder, and nothing about what was watched. */
export function reminderReport({ settings, trace, health, budget, count, days, permission, build, now }: ReportInput): string {
  const at = (time: number) => (time ? new Date(time).toLocaleString('en-GB') : 'never');
  const lines = [
    'Doomscroll reminder report. It holds settings, counts and times only.',
    `Written: ${at(now)}`,
    `Build: ${build}`,
    '',
    'SETTINGS',
    `Tracking: ${settings.trackingEnabled ? 'on' : 'off'}`,
    `Time limit: ${settings.timeReminderMinutes ? `${settings.timeReminderMinutes} min per session` : 'off'}`,
    `Reel limit: ${settings.reelReminderCount ? `${settings.reelReminderCount} per session` : 'off'}`,
    `Daily time limit: ${settings.dailyMinutes ? `${settings.dailyMinutes} min` : 'off'}`,
    `Daily Reel limit: ${settings.dailyReels || 'off'}`,
    `Daily warning: ${settings.dailyWarnPercent ? `at ${settings.dailyWarnPercent}%` : 'off'}; harder to pass: ${settings.dailyFirm ? 'yes' : 'no'}`,
    `Reminders paused until: ${settings.remindersPausedUntil > now ? at(settings.remindersPausedUntil) : 'not paused'}`,
    `Shown: ${settings.reminderChannel === 'desktop' ? `on the desktop (permission: ${permission})` : 'on the Instagram page'}`,
    '',
    'COUNTED',
    budget
      ? `Time this session: ${formatDuration(budget.spentMs)} of ${formatDuration(budget.targetMs)}, last at ${at(budget.lastEnd)}, reminder ${budget.delivered ? 'shown' : 'not shown'}`
      : 'Time this session: nothing yet',
    count
      ? `Reels this session: ${count.seen} of ${count.target}, last at ${at(count.lastEnd)}, reminder ${count.delivered ? 'shown' : 'not shown'}`
      : 'Reels this session: nothing yet',
    ...days.map((day) => `Day ${day.date}: ${formatDuration(day.spentMs)}, ${day.reels} Reels` +
      (['time', 'count'] as const).filter((unit) => day[unit]).map((unit) =>
        `; ${unit} reminder ${day[unit]!.delivered ? 'shown' : 'not shown'}${day[unit]!.warned ? ', warning shown' : ''}`).join('')),
    '',
    `RECORD SINCE ${at(trace.since)}`,
    `Time reports added: ${trace.counted.count}, last ${at(trace.counted.at)}`,
    `Reels checked for the limit: ${trace.views.count}, last ${at(trace.views.at)}`,
    `Page: ${trace.page ? `${trace.page.state} since ${at(trace.page.at)}` : 'has not reported'}`,
    ...Object.entries(trace.refused).map(([reason, e]) => `Time refused, ${reason}: ${e.count}, last ${at(e.at)}`),
    ...Object.entries(trace.held).map(([reason, e]) => `Held back, ${reason}: ${e!.count}, last ${at(e!.at)}`),
    '',
    'LAST REMINDERS',
  ];
  const kinds = ['time', 'count', 'daily-time', 'daily-count', 'repetition', 'pattern', 'test'] as const;
  for (const kind of kinds) {
    const delivery = health.deliveries[kind];
    const decision = health.decisions[kind];
    if (delivery) lines.push(`${kind}: ${at(delivery.at)}, ${delivery.channel}, ${delivery.state}${delivery.reason ? ` (${delivery.reason})` : ''}. ${describeDelivery(delivery)}`);
    if (decision) lines.push(`${kind} decision: ${at(decision.at)}, ${decision.outcome}${decision.reason ? ` (${decision.reason})` : ''}`);
  }
  if (!kinds.some((kind) => health.deliveries[kind] || health.decisions[kind])) lines.push('none');
  return lines.join('\n');
}
