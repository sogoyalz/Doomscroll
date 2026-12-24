// "Why didn't I get a reminder?" — answered from the extension's own state.
//
// Every fact here is read locally: settings, the notification permission,
// baseline readiness, the latest detection outcome, cooldowns, the time
// budget and the last delivery attempt. Nothing is inferred and nothing about
// the content watched is shown beyond what the detection log already shows.

import { useCallback, useEffect, useState } from 'react';
import { showDesktopNotification, type NotificationResult } from '@shared/desktop-notification.js';
import { cooldownFor, LEVEL_LABELS } from '@shared/intervene.js';
import { REASON_LABELS, formatDuration, formatTimestamp } from '@shared/format.js';
import {
  describeDelivery,
  noteDelivery,
  readNotificationHealth,
  TEST_NOTICE_KEY,
  type DecisionRecord,
  type DeliveryRecord,
  type NotificationHealth,
} from '@shared/notification-health.js';
import { COUNT_REMINDER_KEY, readReelCount, type ReelCount } from '@shared/count-reminder.js';
import { readTimeBudget, TIME_REMINDER_KEY, type TimeBudget } from '@shared/time-reminder.js';
import type { DetectionLogEntry, InterventionLevel, UserSettings } from '@shared/types.js';
import { remindersPaused } from '@shared/intervene.js';
import { outlookAdvice, outlookProgress, outlookReason, type ReminderOutlook } from '@shared/reminder-outlook.js';
import { DAILY_LIMIT_KEY, dailyProgress, readDailyDays, type DailyDay } from '@shared/daily-limit.js';
import { hasLimit } from '@shared/settings.js';
import { LIMIT_TRACE_KEY, readLimitTrace, type LimitTrace } from '@shared/limit-trace.js';
import { BUILD } from '@shared/runtime.js';
import { limitFacts, reminderReport } from './limit-report.js';
import { whyNoReminder } from './why.js';

const STATE_KEY = 'doomscroll:interventionState';

const SUPPRESSION_LABELS: Record<string, string> = {
  disabled: 'Personalized reminders are switched off',
  'no-level-earned': 'Not enough reels of that kind yet for a reminder',
  'pattern-not-current': 'The pattern had already eased off, so no reminder',
  'already-fired-this-session': 'Already reminded in this session',
  'cooling-down': 'Waiting for the cooldown to end',
  'on-a-break': 'You are on a break',
  paused: 'Reminders were paused',
};

interface Props {
  settings: UserSettings;
  outlook: ReminderOutlook;
  latest: DetectionLogEntry | null;
  canNotify: boolean;
  requestNotifications: () => Promise<boolean>;
}

const DESKTOP_TEST_FEEDBACK: Record<NotificationResult, string> = {
  accepted: 'Chrome accepted the test notification. If you missed it, check your system notification settings for Chrome and any active Focus or Do Not Disturb mode.',
  'permission-required': 'Allow the notification permission when prompted, then try again.',
  blocked: 'Chrome reports that notifications are blocked. Check your notification settings and try again.',
  failed: 'Chrome could not send the test notification. Check your notification settings and try again.',
};

export type PageTestResult = 'shown' | 'busy' | 'no-answer';

export const PAGE_TEST_FEEDBACK: Record<PageTestResult, string> = {
  shown: 'A sample reminder is showing on your open Instagram page. Switch to it to see it.',
  busy: 'A real reminder is on your Instagram page right now, so the sample was not shown over it.',
  'no-answer': 'No open Instagram page answered. Open or reload Instagram in a tab, then try again.',
};

const TEST_WAIT_MS = 2_000;

/**
 * Asks every open Instagram page to show a sample, through storage, and waits
 * briefly for one to report what happened to this request.
 */
export async function requestPageTest(): Promise<PageTestResult> {
  const id = crypto.randomUUID();
  await chrome.storage.local.set({ [TEST_NOTICE_KEY]: { id, at: Date.now() } });
  try {
    for (let waited = 0; waited < TEST_WAIT_MS; waited += 200) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      const last = (await readNotificationHealth()).deliveries.test;
      if (last?.ref !== id) continue;
      if (last.state === 'rendered') return 'shown';
      if (last.state === 'failed' && last.reason === 'another-reminder') return 'busy';
    }
    await noteDelivery({ kind: 'test', at: Date.now(), channel: 'page', state: 'failed', reason: 'no-instagram-tab', ref: id });
    return 'no-answer';
  } finally {
    await chrome.storage.local.remove(TEST_NOTICE_KEY);
  }
}

const KIND_LABELS = { time: 'Time reminder', count: 'Reel count reminder', 'daily-time': 'Daily time reminder', 'daily-count': 'Daily Reel reminder', pattern: 'Personalized reminder', repetition: 'Repetition reminder', test: 'Test' } as const;

/** What to do next, for the endings a person can fix. */
function adviceFor(delivery: DeliveryRecord | undefined): string | null {
  if (!delivery) return null;
  if (delivery.state === 'api-accepted') {
    return 'If no banner appeared, check your system notification settings for Chrome (Focus or Do Not Disturb), or choose "On the Instagram page".';
  }
  if (delivery.reason === 'permission-required' || delivery.reason === 'blocked') {
    return 'Allow notifications for Doomscroll, or choose "On the Instagram page", which needs no permission.';
  }
  if (delivery.state === 'failed' && delivery.reason === 'tab-not-ready') {
    return 'It will be shown when an Instagram tab with a Reel is in front.';
  }
  return null;
}

/** One line per reminder kind: the latest delivery, and a later hold-back if there was one. */
function kindLine(decision: DecisionRecord | undefined, delivery: DeliveryRecord | undefined): string {
  const parts: string[] = [];
  if (delivery) parts.push(`${formatTimestamp(delivery.at)}. ${describeDelivery(delivery)}`);
  if (decision && decision.outcome === 'suppressed' && (!delivery || decision.at > delivery.at)) {
    parts.push(
      `Last held back ${formatTimestamp(decision.at)}: ${
        decision.reason ? (SUPPRESSION_LABELS[decision.reason] ?? decision.reason) : 'not due'
      }.`,
    );
  }
  return parts.length ? parts.join(' ') : 'None yet.';
}

export function NotificationHealthPanel({ settings, outlook, latest, canNotify, requestNotifications }: Props) {
  const [health, setHealth] = useState<NotificationHealth | null>(null);
  const [budget, setBudget] = useState<TimeBudget | undefined>(undefined);
  const [count, setCount] = useState<ReelCount | undefined>(undefined);
  const [trace, setTrace] = useState<LimitTrace | null>(null);
  const [report, setReport] = useState<{ text: string; copied: boolean } | null>(null);
  const [days, setDays] = useState<DailyDay[]>([]);
  const [lastFired, setLastFired] = useState<Partial<Record<InterventionLevel, number>>>({});
  const [permission, setPermission] = useState<string>('unknown');
  const [pageTest, setPageTest] = useState<PageTestResult | null>(null);
  const [desktopTest, setDesktopTest] = useState<NotificationResult | null>(null);
  const [testing, setTesting] = useState(false);

  const refresh = useCallback(async () => {
    setHealth(await readNotificationHealth());
    const stored = await chrome.storage.local.get([TIME_REMINDER_KEY, COUNT_REMINDER_KEY, STATE_KEY, LIMIT_TRACE_KEY, DAILY_LIMIT_KEY]);
    setDays(readDailyDays(stored[DAILY_LIMIT_KEY]));
    setTrace(readLimitTrace(stored[LIMIT_TRACE_KEY]));
    setCount(readReelCount(stored[COUNT_REMINDER_KEY]));
    setBudget(readTimeBudget(stored[TIME_REMINDER_KEY]));
    const state = stored[STATE_KEY] as { lastFiredAt?: Partial<Record<InterventionLevel, number>> } | undefined;
    setLastFired(state?.lastFiredAt ?? {});
    try {
      setPermission(chrome.notifications ? await chrome.notifications.getPermissionLevel() : 'not granted');
    } catch {
      setPermission('unknown');
    }
  }, []);

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh, canNotify]);

  async function copyReport(): Promise<void> {
    await refresh();
    const stored = await chrome.storage.local.get([TIME_REMINDER_KEY, COUNT_REMINDER_KEY, LIMIT_TRACE_KEY, DAILY_LIMIT_KEY]);
    const text = reminderReport({
      settings, permission, build: BUILD, now: Date.now(),
      trace: readLimitTrace(stored[LIMIT_TRACE_KEY]),
      health: await readNotificationHealth(),
      budget: readTimeBudget(stored[TIME_REMINDER_KEY]),
      count: readReelCount(stored[COUNT_REMINDER_KEY]),
      days: readDailyDays(stored[DAILY_LIMIT_KEY]),
    });
    const copied = await navigator.clipboard.writeText(text).then(() => true, () => false);
    setReport({ text, copied });
  }

  async function testOnPage(): Promise<void> {
    setPageTest(null);
    // A test is recorded as a test: it never touches the intervention log,
    // cooldowns, detection or viewing history.
    setPageTest(await requestPageTest().catch(() => 'no-answer' as const));
    await refresh();
  }

  async function testOnDesktop(): Promise<void> {
    setTesting(true);
    setDesktopTest(null);
    try {
      setDesktopTest(
        (await requestNotifications())
          ? await showDesktopNotification('Doomscroll notification test', 'This is a test of your desktop break reminders.')
          : 'permission-required',
      );
    } catch {
      setDesktopTest('failed');
    } finally {
      setTesting(false);
    }
  }

  const now = Date.now();
  const cooldowns = (['notify', 'overlay', 'block'] as const)
    .map((level) => {
      const at = lastFired[level];
      const remaining = at === undefined ? 0 : at + cooldownFor(level, settings) - now;
      return { level, remaining };
    })
    .filter((c) => c.remaining > 0);

  const timeLine = !settings.trackingEnabled
    ? 'Tracking is paused, so no reminders can be due.'
    : settings.timeReminderMinutes === 0
      ? 'Off. Choose a limit above to get a reminder from your first session.'
      : budget && budget.limitMinutes === settings.timeReminderMinutes
        ? `${formatDuration(budget.spentMs)} of ${formatDuration(budget.targetMs)} active Reel time in the current session${budget.delivered ? ' — reminder already delivered' : ''}.`
        : `Your time reminders are ready: one after ${settings.timeReminderMinutes} minute${settings.timeReminderMinutes === 1 ? '' : 's'} of active Reel time.`;

  const countLine = !settings.trackingEnabled
    ? 'Tracking is paused, so no reminders can be due.'
    : settings.reelReminderCount === 0
      ? 'Off.'
      : count?.sessionId && count.limit === settings.reelReminderCount
        ? `${count.seen} of ${count.target} Reels in the last session${count.delivered ? ' — reminder already delivered' : ''}.`
        : `Ready: one after ${settings.reelReminderCount} Reels.`;

  /** The day's own counters. A day nobody has scrolled on yet reads as nothing used. */
  const daily = (['time', 'count'] as const).flatMap((unit) => {
    const limit = unit === 'time' ? settings.dailyMinutes * 60_000 : settings.dailyReels;
    if (!limit) return [];
    const progress = dailyProgress(days, unit, limit, { reels: 0, watchMs: 0 }, now);
    return [[unit, { ...progress, given: progress.snoozeId !== null }] as const];
  });
  const dailyLine = !settings.trackingEnabled
    ? 'Tracking is paused, so no reminders can be due.'
    : daily.length === 0
      ? 'Off.'
      : daily.map(([unit, p]) => unit === 'time'
        ? `${formatDuration(p.used)} of ${formatDuration(p.limit)} today${p.given ? ' — reminder already delivered' : ''}.`
        : `${p.used} of ${p.limit} Reels today${p.given ? ' — reminder already delivered' : ''}.`).join(' ');

  const ready = outlook.state === 'ready';
  const reason = outlookReason(outlook);
  const instead = outlookAdvice(hasLimit(settings));
  const patternLine = ready
    ? settings.interventionEnabled
      ? 'On.'
      : 'Off. They can be switched on above.'
    : `${settings.interventionEnabled ? 'On, but not working yet.' : 'Off.'} ${reason ? `This may never start for you. ${reason} ${instead}` : outlookProgress(outlook)}`;

  const latestLine = latest
    ? latest.detected
      ? `Pattern found at ${formatTimestamp(latest.lastAt)}: ${latest.windowCount ?? latest.streak} of the last reels leaned one way (${latest.streak} in a row). A reminder needs ${settings.interventionLevels.notifyAfterStreak}.`
      : `${REASON_LABELS[latest.reason as keyof typeof REASON_LABELS] ?? 'No pattern'} (checked ${formatTimestamp(latest.lastAt)}).`
    : 'No reels checked yet.';

  const decisions = health?.decisions ?? {};
  const deliveries = health?.deliveries ?? {};
  const advice = adviceFor(deliveries.repetition) ?? adviceFor(deliveries.pattern) ?? adviceFor(deliveries.time) ?? adviceFor(deliveries.count) ??
    adviceFor(deliveries['daily-time']) ?? adviceFor(deliveries['daily-count']);

  return (
    <>
      <details className="why-box" onToggle={() => void refresh().catch(() => undefined)}>
        <summary>Why no reminder?</summary>
        <ul className="why">
          {whyNoReminder(settings, { budget, count, daily: Object.fromEntries(daily), baselineReady: ready, canNotify, now, latest, reason: reason && `${reason} ${instead}` }).map((line) => (
            <li key={line}>{line}</li>
          ))}
          {trace && limitFacts(settings, trace, now).map((line) => <li key={line}>{line}</li>)}
        </ul>
        <button className="action" type="button" onClick={() => void copyReport().catch(() => undefined)}>
          Copy reminder report
        </button>
        <p className="section-note" role="status">
          {report
            ? report.copied ? 'Copied. This is what it says:' : 'Chrome did not allow copying. Select the text below.'
            : 'Settings, counts and times only: nothing about the Reels. It stays on this computer unless you paste it somewhere.'}
        </p>
        {report && <pre className="report" tabIndex={0} aria-label="Reminder report">{report.text}</pre>}
      </details>
      <details className="why-box">
        <summary>Full status</summary>
        <dl className="facts">
          <dt>Tracking</dt>
          <dd>{settings.trackingEnabled ? 'On' : 'Paused'}</dd>
          {remindersPaused(settings, Date.now()) && (
            <>
              <dt>Reminders</dt>
              <dd>
                Paused until {formatTimestamp(settings.remindersPausedUntil)}. Resume them from the
                toolbar popup; nothing is shown until then.
              </dd>
            </>
          )}
          <dt>Delivery</dt>
          <dd>
            {settings.reminderChannel === 'desktop'
              ? `Desktop notifications (Chrome permission: ${permission}). Falls back to the page if Chrome refuses.`
              : 'On the Instagram page. No permission needed.'}
            {settings.reminderChannel === 'desktop' && !canNotify && ' Permission has not been granted.'}
          </dd>
          <dt>Time reminders</dt>
          <dd>{timeLine}</dd>
          <dt>Reel count reminders</dt>
          <dd>{countLine}</dd>
          <dt>Daily limits</dt>
          <dd>{dailyLine}</dd>
          <dt>Repetition reminders</dt>
          <dd>{!settings.repetitionEnabled ? 'Off' : settings.collectionMode === 'minimal' ? 'Unavailable in minimal mode' : 'On'}</dd>
          {__DOOMSCROLL_MODEL__ && <>
          <dt>Personalized reminders</dt>
          <dd>{patternLine}</dd>
          <dt>Latest check</dt>
          <dd>{latestLine}</dd>
          </>}
          <dt>Cooldowns</dt>
          <dd>
            {cooldowns.length
              ? cooldowns
                  .map((c) => `${LEVEL_LABELS[c.level]}: ${formatDuration(c.remaining)} left`)
                  .join(' · ')
              : 'None active'}
          </dd>
          {(['time', 'count', 'daily-time', 'daily-count', 'repetition', 'pattern', 'test'] as const).filter(kind => __DOOMSCROLL_MODEL__ || kind !== 'pattern').map((kind) => (
            <div key={kind} className="facts-row">
              <dt>Last {KIND_LABELS[kind].toLowerCase()}</dt>
              <dd>{kindLine(decisions[kind], deliveries[kind])}</dd>
            </div>
          ))}
        </dl>
      </details>
      {advice && <p className="section-note">{advice}</p>}
      {/* One test button: for the place reminders are set to appear. */}
      {settings.reminderChannel === 'desktop' ? (
        <button className="action" type="button" disabled={testing} onClick={() => void testOnDesktop()}>
          Test desktop notification
        </button>
      ) : (
        <button className="action" type="button" onClick={() => void testOnPage()}>
          Test reminder on the Instagram page
        </button>
      )}
      <p className="section-note" role="status">
        {settings.reminderChannel === 'desktop'
          ? desktopTest
            ? DESKTOP_TEST_FEEDBACK[desktopTest]
            : 'Sends one sample. It is not recorded.'
          : pageTest
            ? PAGE_TEST_FEEDBACK[pageTest]
            : 'Shows one sample on your open Instagram pages. It is not recorded.'}
      </p>
    </>
  );
}
