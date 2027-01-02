// Choosing reminders, once, on purpose.
//
// All reminder types ship off. That is deliberate: nothing interrupts anyone
// who did not ask for it. But "off" must not look like "broken", so new users
// get one short card that explains each type, lets them pick what they want,
// preview it, and says how to turn it off. Nothing is switched on unless the
// person chooses it here or in Settings, and "Not now" leaves everything off.

import { useState } from 'react';
import { COUNT_CHOICES } from '@shared/count-reminder.js';
import { showDesktopNotification } from '@shared/desktop-notification.js';
import type { UserSettings } from '@shared/types.js';
import { hasLimit } from '@shared/settings.js';
import { DailyLimitFields } from './DailyLimitFields.js';
import { Experimental } from './Experimental.js';
import { PAGE_TEST_FEEDBACK, requestPageTest, type PageTestResult } from './NotificationHealthPanel.js';

/** Whether the person has already made, or declined, the choice. */
export const REMINDER_SETUP_KEY = 'doomscroll:reminderSetup';

export interface ReminderSetupRecord {
  decidedAt: number;
  choice: 'saved' | 'skipped';
}

export function readReminderSetup(value: unknown): ReminderSetupRecord | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<ReminderSetupRecord>;
  if (typeof v.decidedAt !== 'number' || !Number.isFinite(v.decidedAt)) return null;
  if (v.choice !== 'saved' && v.choice !== 'skipped') return null;
  return { decidedAt: v.decidedAt, choice: v.choice };
}

/** Shown until a choice is recorded, and never to someone who already turned a reminder on. */
export function needsReminderSetup(settings: UserSettings, record: ReminderSetupRecord | null): boolean {
  return record === null && !settings.interventionEnabled && !settings.repetitionEnabled && !hasLimit(settings);
}

/** How soon a personalized reminder may appear, as similar reels in the recent window. */
const SENSITIVITY = {
  standard: { notifyAfterStreak: 5, overlayAfterStreak: 10, blockAfterStreak: 20 },
  fewer: { notifyAfterStreak: 8, overlayAfterStreak: 15, blockAfterStreak: 30 },
} as const;
/** A rung nobody reaches is a rung switched off (see SETTING_BOUNDS). */
const GENTLE_ONLY_AFTER = 100;

type Sensitivity = keyof typeof SENSITIVITY;

interface Props {
  settings: UserSettings;
  patch: (update: Partial<UserSettings>) => Promise<void>;
  requestNotifications: () => Promise<boolean>;
  onDone: (choice: ReminderSetupRecord['choice']) => Promise<void>;
  /** Why the personalized reminder may never start for this person, when that is known. */
  reason?: string | null;
}

export function ReminderSetup({ settings, patch, requestNotifications, onDone, reason }: Props) {
  // Only what the person changed here is held; everything else follows the
  // saved settings. A copy taken when the card opened would undo a change made
  // meanwhile somewhere else, such as a second Settings tab.
  const [changed, setChanged] = useState<
    Partial<Pick<UserSettings, 'timeReminderMinutes' | 'reelReminderCount' | 'dailyMinutes' | 'dailyReels' | 'repetitionEnabled' | 'interventionEnabled' | 'reminderChannel'>>
  >({});
  const current = { ...settings, ...changed };
  const {
    timeReminderMinutes: minutes,
    reelReminderCount: count,
    repetitionEnabled: repeat,
    interventionEnabled: pattern,
    reminderChannel: channel,
  } = current;
  const limited = hasLimit(current);
  const change = (update: typeof changed) => setChanged((before) => ({ ...before, ...update }));
  const [sensitivity, setSensitivity] = useState<Sensitivity>('standard');
  const [gentleOnly, setGentleOnly] = useState(true);
  // The ladder is written only when this card turns the reminder on or the
  // person changes one of its options here; custom thresholds otherwise stay.
  const [ladderTouched, setLadderTouched] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function previewReminder(): Promise<void> {
    setPreview(null);
    if (channel === 'desktop') {
      const allowed = await requestNotifications().catch(() => false);
      if (!allowed) {
        setPreview('Chrome has not allowed desktop notifications for Doomscroll. Reminders would appear on the Instagram page instead.');
        return;
      }
      const result = await showDesktopNotification(
        'Doomscroll preview',
        'This is how a reminder appears on your desktop. Nothing was recorded.',
      );
      setPreview(
        result === 'accepted'
          ? 'Chrome accepted the preview. If no banner appeared, check your system notification settings for Chrome (Focus or Do Not Disturb).'
          : 'Chrome did not show the preview. Reminders would appear on the Instagram page instead.',
      );
      return;
    }
    const result: PageTestResult = await requestPageTest().catch(() => 'no-answer' as const);
    setPreview(PAGE_TEST_FEEDBACK[result]);
  }

  async function save(): Promise<void> {
    setSaving(true);
    try {
      if (channel === 'desktop' && (limited || pattern || repeat)) await requestNotifications().catch(() => false);
      const levels = SENSITIVITY[sensitivity];
      await patch({
        timeReminderMinutes: minutes,
        reelReminderCount: count,
        dailyMinutes: current.dailyMinutes,
        dailyReels: current.dailyReels,
        repetitionEnabled: repeat,
        interventionEnabled: pattern,
        reminderChannel: channel,
        ...(pattern && (ladderTouched || !settings.interventionEnabled)
          ? {
              interventionLevels: {
                ...settings.interventionLevels,
                notifyAfterStreak: levels.notifyAfterStreak,
                overlayAfterStreak: gentleOnly ? GENTLE_ONLY_AFTER : levels.overlayAfterStreak,
                blockAfterStreak: gentleOnly ? GENTLE_ONLY_AFTER : levels.blockAfterStreak,
              },
            }
          : {}),
      });
      await onDone('saved');
    } finally {
      setSaving(false);
    }
  }

  const nothingChosen = !limited && !pattern && !repeat;
  const saveLabel = nothingChosen ? 'Keep reminders off' : 'Save my reminders';
  const unsaved =
    (pattern && ladderTouched) ||
    (Object.keys(changed) as (keyof typeof changed)[]).some((key) => changed[key] !== settings[key]);

  return (
    <section className="section setup" aria-labelledby="reminder-setup-heading">
      <h2 className="group-title" id="reminder-setup-heading" tabIndex={-1}>
        Choose your reminders
      </h2>
      <p className="section-note">
        All of them are off until you turn them on.
      </p>

      <fieldset>
        <legend>Time reminder</legend>
        <p className="fine">
          A reminder after a set amount of active Reel time in one session. Works from today and
          does not depend on what the Reels are about.
        </p>
        <label>
          Remind me in a session after{' '}
          <select value={minutes} onChange={(e) => change({ timeReminderMinutes: Number(e.target.value) })}>
            <option value={0}>No time reminder</option>
            {[1, 5, 10, 15, 30, 60].map((m) => (
              <option key={m} value={m}>
                {m} minute{m === 1 ? '' : 's'}
              </option>
            ))}
          </select>
        </label>
      </fieldset>

      <fieldset>
        <legend>Reel limit</legend>
        <p className="fine">
          A reminder after a set number of Reels in one session, whatever they are about.
        </p>
        <label>
          Remind me in a session once I reach{' '}
          <select value={count} onChange={(e) => change({ reelReminderCount: Number(e.target.value) })}>
            <option value={0}>No Reel limit</option>
            {COUNT_CHOICES.map((n) => <option key={n} value={n}>{n} Reels</option>)}
          </select>
        </label>
      </fieldset>

      <fieldset>
        <legend>Daily limit</legend>
        <p className="fine">
          Adds up all sessions of the day, so coming back later does not start it again.
        </p>
        <DailyLimitFields settings={current} onChange={change} />
      </fieldset>

      <fieldset>
        <legend>Repetition reminder</legend>
        <p className="fine">From your first session, get a gentle prompt when five distinct recent
          Reels use similar wording. Requires standard collection. No viewing history needed.</p>
        <label className="toggle">
          <input type="checkbox" checked={repeat} disabled={settings.collectionMode === 'minimal' && !repeat}
            onChange={(e) => change({ repetitionEnabled: e.target.checked })} />
          <span className="switch" />
          <span className="toggle-text">Remind me about repeated wording</span>
        </label>
      </fieldset>
      <fieldset>
        <legend>Where reminders appear</legend>
        <label>
          <input type="radio" name="setup-channel" checked={channel === 'page'} onChange={() => change({ reminderChannel: 'page' })} /> On
          the Instagram page (recommended: Doomscroll can confirm it appeared)
        </label>
        <label>
          <input
            type="radio"
            name="setup-channel"
            checked={channel === 'desktop'}
            onChange={() => change({ reminderChannel: 'desktop' })}
          />{' '}
          As desktop notifications (asks Chrome for permission; your system may hide them)
        </label>
        <button className="action" type="button" onClick={() => void previewReminder()}>
          Preview a reminder
        </button>
        <p className="fine" role="status">
          {preview ?? 'The preview is not recorded as a view, a reminder or a cooldown.'}
        </p>
      </fieldset>

      {__DOOMSCROLL_MODEL__ && <Experimental on={settings.interventionEnabled}>
        <fieldset>
          <legend>Personalized content reminder</legend>
          <p className="fine">
            A reminder when your recent Reels lean toward sad, breakup, anxious or angry content far
            more than your own usual mix. It describes the content, never you. It needs about a week
            of your viewing to learn your usual mix, so it cannot appear before then. If few of your
            Reels have words that show a clear tone, it may never start. A time or Reel limit always
            works.
          </p>
          {reason && <p className="setup-warning"><strong>This may never start for you.</strong> {reason}</p>}
          <label className="toggle">
            <input type="checkbox" checked={pattern} onChange={(e) => change({ interventionEnabled: e.target.checked })} />
            <span className="switch" />
            <span className="toggle-text">Turn on once there is enough history</span>
          </label>
          {pattern && (
            <>
              <label>
                How soon{' '}
                <select
                  value={sensitivity}
                  onChange={(e) => {
                    setSensitivity(e.target.value as Sensitivity);
                    setLadderTouched(true);
                  }}
                >
                  <option value="standard">After 5 similar Reels (standard)</option>
                  <option value="fewer">After 8 similar Reels (fewer reminders)</option>
                </select>
              </label>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={gentleOnly}
                  onChange={(e) => {
                    setGentleOnly(e.target.checked);
                    setLadderTouched(true);
                  }}
                />
                <span className="switch" />
                <span className="toggle-text">
                  Hold back full-screen prompts
                  <span className="fine">
                    A small card in the corner. Full-screen prompts are pushed back to 100 similar
                    Reels in a row, the most the settings allow. Turn this off to allow them sooner
                    when the pattern keeps going.
                  </span>
                </span>
              </label>
            </>
          )}
        </fieldset>
      </Experimental>}

      <p className="fine">
        You can change or turn off any reminder at any time here in Settings.
      </p>
      <div className={unsaved ? 'setup-footer is-unsaved' : 'setup-footer'}>
        <p className="setup-unsaved" role="status">
          {unsaved && `Not saved yet. Click “${saveLabel}” to use these choices.`}
        </p>
        <div className="setup-actions">
          <button className="action" type="button" disabled={saving} onClick={() => void save()}>
            {saveLabel}
          </button>
          <button className="link" type="button" disabled={saving} onClick={() => void onDone('skipped')}>
            Not now
          </button>
        </div>
      </div>
    </section>
  );
}
