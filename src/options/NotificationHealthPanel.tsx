// "Why didn't I get a reminder?" — answered from the extension's own state.
//
// Every fact here is read locally: settings, the notification permission,
// baseline readiness, the latest detection outcome, cooldowns, the time
// budget and the last delivery attempt. Nothing is inferred and nothing about
// the content watched is shown beyond what the detection log already shows.

import { useCallback, useEffect, useState } from 'react';
import { cooldownFor, LEVEL_LABELS } from '@shared/intervene.js';
import { REASON_LABELS, formatDuration, formatTimestamp } from '@shared/format.js';
import {
  DELIVERY_ERROR_LABELS,
  DELIVERY_STATE_LABELS,
  noteDelivery,
  readNotificationHealth,
  TEST_NOTICE_KEY,
  type NotificationHealth,
} from '@shared/notification-health.js';
import { readTimeBudget, TIME_REMINDER_KEY, type TimeBudget } from '@shared/time-reminder.js';
import type { DetectionLogEntry, InterventionLevel, UserSettings } from '@shared/types.js';

const STATE_KEY = 'doomscroll:interventionState';

const SUPPRESSION_LABELS: Record<string, string> = {
  disabled: 'Personalized reminders are switched off',
  'no-level-earned': 'Not enough reels of that kind yet for a reminder',
  'already-fired-this-session': 'Already reminded in this session',
  'cooling-down': 'Waiting for the cooldown to end',
  'on-a-break': 'You are on a break',
};

interface Props {
  settings: UserSettings;
  baseline: { days: number; sample: number; ready: boolean; daysNeeded: number; sampleNeeded: number };
  latest: DetectionLogEntry | null;
  canNotify: boolean;
}

type PageTestResult = 'shown' | 'no-answer';

const PAGE_TEST_FEEDBACK: Record<PageTestResult, string> = {
  shown: 'A sample reminder is showing on your open Instagram page. Switch to it to see it.',
  'no-answer': 'No open Instagram page answered. Open or reload Instagram in a tab, then try again.',
};

const TEST_WAIT_MS = 2_000;

/**
 * Asks every open Instagram page to show a sample, through storage, and waits
 * briefly for one to report that it rendered.
 */
async function requestPageTest(): Promise<boolean> {
  const at = Date.now();
  await chrome.storage.local.set({ [TEST_NOTICE_KEY]: { id: crypto.randomUUID(), at } });
  try {
    for (let waited = 0; waited < TEST_WAIT_MS; waited += 200) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      const last = (await readNotificationHealth()).lastDelivery;
      if (last?.kind === 'test' && last.state === 'rendered' && last.at >= at) return true;
    }
    return false;
  } finally {
    await chrome.storage.local.remove(TEST_NOTICE_KEY);
  }
}

export function NotificationHealthPanel({ settings, baseline, latest, canNotify }: Props) {
  const [health, setHealth] = useState<NotificationHealth | null>(null);
  const [budget, setBudget] = useState<TimeBudget | undefined>(undefined);
  const [lastFired, setLastFired] = useState<Partial<Record<InterventionLevel, number>>>({});
  const [permission, setPermission] = useState<string>('unknown');
  const [pageTest, setPageTest] = useState<PageTestResult | null>(null);

  const refresh = useCallback(async () => {
    setHealth(await readNotificationHealth());
    const stored = await chrome.storage.local.get([TIME_REMINDER_KEY, STATE_KEY]);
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

  async function testOnPage(): Promise<void> {
    setPageTest(null);
    const shown = await requestPageTest().catch(() => false);
    setPageTest(shown ? 'shown' : 'no-answer');
    if (!shown) {
      // A test is recorded as a test: it never touches the intervention log,
      // cooldowns, detection or viewing history.
      await noteDelivery({ kind: 'test', at: Date.now(), channel: 'page', state: 'failed', error: 'no-instagram-tab' });
    }
    await refresh();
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

  const patternLine = !settings.interventionEnabled
    ? baseline.ready
      ? 'Off. They can be switched on below.'
      : `Personalized reminders need more viewing history: ${baseline.days} of ${baseline.daysNeeded} active days and ${baseline.sample} of ${baseline.sampleNeeded} reels with an emotional tone.`
    : baseline.ready
      ? 'On.'
      : 'On, but waiting for enough viewing history to compare against.';

  const latestLine = latest
    ? latest.detected
      ? `Pattern found at ${formatTimestamp(latest.lastAt)}: ${latest.windowCount ?? latest.streak} of the last reels leaned one way (${latest.streak} in a row). A reminder needs ${settings.interventionLevels.notifyAfterStreak}.`
      : `${REASON_LABELS[latest.reason as keyof typeof REASON_LABELS] ?? 'No pattern'} (checked ${formatTimestamp(latest.lastAt)}).`
    : 'No reels checked yet.';

  const decision = health?.lastDecision;
  const delivery = health?.lastDelivery;

  return (
    <section className="section" aria-labelledby="notification-health-heading">
      <h2 className="section-label" id="notification-health-heading">
        Reminder status
      </h2>
      <dl className="facts">
        <dt>Tracking</dt>
        <dd>{settings.trackingEnabled ? 'On' : 'Paused'}</dd>
        <dt>Delivery</dt>
        <dd>
          {settings.reminderChannel === 'desktop'
            ? `Desktop notifications (Chrome permission: ${permission}). Falls back to the page if Chrome refuses.`
            : 'On the Instagram page. No permission needed.'}
          {settings.reminderChannel === 'desktop' && !canNotify && ' Permission has not been granted.'}
        </dd>
        <dt>Time reminders</dt>
        <dd>{timeLine}</dd>
        <dt>Personalized reminders</dt>
        <dd>{patternLine}</dd>
        <dt>Latest check</dt>
        <dd>{latestLine}</dd>
        <dt>Cooldowns</dt>
        <dd>
          {cooldowns.length
            ? cooldowns
                .map((c) => `${LEVEL_LABELS[c.level]}: ${formatDuration(c.remaining)} left`)
                .join(' · ')
            : 'None active'}
        </dd>
        <dt>Last decision</dt>
        <dd>
          {decision
            ? `${decision.kind === 'time' ? 'Time reminder' : 'Personalized reminder'} ${
                decision.outcome === 'eligible' ? 'was due' : 'held back'
              } at ${formatTimestamp(decision.at)}${
                decision.reason ? ` — ${SUPPRESSION_LABELS[decision.reason] ?? decision.reason}` : ''
              }.`
            : 'None yet.'}
        </dd>
        <dt>Last delivery</dt>
        <dd>
          {delivery
            ? `${delivery.kind === 'test' ? 'Test' : delivery.kind === 'time' ? 'Time reminder' : 'Personalized reminder'} via ${
                delivery.channel === 'desktop' ? 'desktop' : 'page'
              } at ${formatTimestamp(delivery.at)}: ${DELIVERY_STATE_LABELS[delivery.state]}${
                delivery.error ? ` (${DELIVERY_ERROR_LABELS[delivery.error]})` : ''
              }.`
            : 'None yet.'}
        </dd>
      </dl>
      <button className="action" type="button" onClick={() => void testOnPage()}>
        Test reminder on the Instagram page
      </button>
      <p className="section-note" role="status">
        {pageTest
          ? PAGE_TEST_FEEDBACK[pageTest]
          : 'Shows one sample on your open Instagram pages. It is not recorded as a view, a reminder or a cooldown.'}
      </p>
    </section>
  );
}
