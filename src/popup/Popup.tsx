// Popup dashboard.
//
// Copy discipline: everything here describes the CONTENT the feed served,
// never the person watching it. "Breakup was 70% of what you were shown" is a
// statement about Instagram and is supportable. "You seem heartbroken" would
// be a statement about the user, and this data cannot carry it.

import { useCallback, useEffect, useRef, useState } from 'react';
import { COUNT_REMINDER_KEY, readReelCount, SNOOZE_REELS, type ReelCount } from '@shared/count-reminder.js';
import { DAILY_LIMIT_KEY, dailyProgress, readDailyDays, type DailyDay, type DailyProgress } from '@shared/daily-limit.js';
import { TIME_REMINDER_KEY, readTimeBudget, type TimeBudget } from '@shared/time-reminder.js';
import { localDateKey, startOfLocalDayBefore } from '@shared/time.js';
import { send } from '@shared/client.js';
import { UNCLASSIFIED } from '@shared/aggregation.js';
import { isCharged } from '@shared/taxonomy.js';
import { MIN_BASELINE_DAYS, MIN_BASELINE_SAMPLE } from '@shared/patterns.js';
import { mayNeverStart, outlookAdvice, outlookProgress, outlookReason, reminderOutlook } from '@shared/reminder-outlook.js';
import { colorForCategory, UNCLASSIFIED_COLOR } from '@shared/palette.js';
import {
  chargedShareByDay,
  planTrend,
  THIN_DAY_SAMPLE,
  type DayShare,
  type SessionSummary,
} from '@shared/insights.js';
import { TrendChart } from './TrendChart.js';
import {
  isAudioDark,
  isDrifting,
  isShortcodeDegraded,
  readHealth,
  type ExtractionHealth,
} from '@shared/health.js';
import { displayCategory, formatDuration, formatPercent } from '@shared/format.js';
import { readDataNotice } from '@shared/data-notice.js';
import { readStorageFailure } from '@shared/storage-health.js';
import { pauseEnd, remindersPaused } from '@shared/intervene.js';
import type { DailyAggregate } from '@shared/types.js';
import './popup.css';

type Range = 'today' | '7d' | '30d';

const RANGE_TABS: { value: Range; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Week' },
  { value: '30d', label: 'Month' },
];

interface Slice {
  category: string;
  count: number;
  share: number;
}

interface Totals {
  reels: number;
  /** Null when any day in range predates sustained-exposure counting. */
  sustained: number | null;
  minutes: number;
  longestBingeMs: number;
  pace: number;
  slices: Slice[];
}

function summarize(days: DailyAggregate[]): Totals {
  const counts: Record<string, number> = {};
  let reels = 0;
  let sustained: number | null = 0;
  let minutes = 0;
  let longestBingeMs = 0;

  for (const day of days) {
    reels += day.totalReels;
    sustained = sustained === null || day.sustainedReels === undefined ? null : sustained + day.sustainedReels;
    minutes += day.totalMinutes;
    longestBingeMs = Math.max(longestBingeMs, day.longestBingeMs);
    for (const [category, n] of Object.entries(day.categoryBreakdown)) {
      counts[category] = (counts[category] ?? 0) + n;
    }
  }

  // Rank tier: charged findings first (what the tool is about), then topics,
  // then neutral, then no-text — each block sorted by count within itself.
  const rankOf = (category: string): number => {
    if (category === UNCLASSIFIED) return 3;
    if (category === 'neutral') return 2;
    return isCharged(category) ? 0 : 1;
  };

  const slices = Object.entries(counts)
    .map(([category, count]) => ({
      category,
      count,
      share: reels ? count / reels : 0,
    }))
    .sort((a, b) => rankOf(a.category) - rankOf(b.category) || b.count - a.count);

  return {
    reels,
    sustained,
    minutes,
    longestBingeMs,
    pace: minutes > 0 ? reels / (minutes * 60) : 0,
    slices,
  };
}

/** "Paused until 9:40 PM." or "Paused for the rest of today." */
export function describePause(until: number, now: number): string {
  const end = new Date(until);
  if (end.getHours() === 0 && end.getMinutes() === 0 && end.toDateString() !== new Date(now).toDateString()) {
    return 'Paused for the rest of today.';
  }
  return `Paused until ${end.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`;
}

/** What is left of the time limit, and which limit is really in force. */
export function timeLeft(ms: number, limit: number): string {
  const set = `Your limit is ${limit} minute${limit === 1 ? '' : 's'}.`;
  if (ms <= 0) return `${set} Time is up: the reminder appears as soon as a Reel is on screen in the window you are using.`;
  const left = Math.ceil(ms / 60_000);
  return `${set} ${left} active minute${left === 1 ? '' : 's'} remaining.`;
}

/** "24 of 30 minutes · 6 left", from whole minutes that always add up. */
export function dailyText(unit: 'time' | 'count', { used, limit, reached }: Pick<DailyProgress, 'used' | 'limit' | 'reached'>): string {
  const per = unit === 'time' ? 60_000 : 1;
  const total = Math.round(limit / per);
  // Rounded down, so it never claims the limit before the reminder does.
  const done = Math.floor(used / per);
  return `${done} of ${total} ${unit === 'time' ? `minute${total === 1 ? '' : 's'}` : 'Reels'} · ${reached ? 'limit reached' : `${total - done} left`}`;
}

function DailyRow({ unit, progress, onSnooze }: { unit: 'time' | 'count'; progress: DailyProgress; onSnooze: (id: string) => void }) {
  const { used, limit, reached, snoozeId } = progress;
  const text = dailyText(unit, progress);
  return (
    <div className={`daily${reached ? ' is-reached' : ''}`}>
      <p>{text}</p>
      <progress max={limit} value={Math.min(used, limit)} aria-label={unit === 'time' ? 'Viewing time today' : 'Reels today'} aria-valuetext={text} />
      {snoozeId && (
        <button className="link" onClick={() => onSnooze(snoozeId)}>
          {unit === 'time' ? 'Remind me in 5 more minutes' : `Remind me in ${SNOOZE_REELS} more Reels`}
        </button>
      )}
    </div>
  );
}

/** The line under "Personalized patterns" while tracking works. `others`: any reminder that needs no history. */
export function reminderNote(state: {
  baselineReady: boolean; personalized: boolean; others: boolean; days: number; sample: number;
  /** Set when waiting is not the answer (see reminder-outlook.ts). */
  reason?: string | null; hasLimit?: boolean;
}): string {
  if (!state.baselineReady) {
    const none = state.personalized || state.others ? '' : 'No reminder is switched on. Choose and save one in Settings. ';
    if (state.reason) return `${none}This may never start for you. ${state.reason} ${outlookAdvice(state.hasLimit ?? false)}`;
    return `${none}${outlookProgress(state)} Time, Reel limit and repetition reminders work without history.`;
  }
  if (state.personalized) return 'Automatic reminders are on for the categories you selected in Settings.';
  return state.others
    ? 'Personalized reminders are off. Other reminders work independently.'
    : 'Automatic reminders are off. You can turn them on in Settings.';
}

/** Splits "1h 24m" so the units can be set quieter than the numbers. */
function heroParts(ms: number): { value: string; unit: string }[] {
  return formatDuration(ms)
    .split(' ')
    .map((part) => {
      const match = /^(\d+)(\D+)$/.exec(part);
      return match ? { value: match[1]!, unit: match[2]! } : { value: part, unit: '' };
    });
}


/** Days of history the trend is drawn over. */
const TREND_DAYS = 30;

/**
 * Change worth naming, in share points.
 *
 * Below this the halves are describing the same feed, and calling it a rise
 * would be inviting the reader to see a direction in noise.
 */
const TREND_MOVE = 0.1;

/**
 * A sentence about the direction, or none.
 *
 * Compares the first half of the period against the second rather than the
 * first day against the last: two single days are the noisiest possible
 * summary of a month.
 *
 * Copy rule, as everywhere: this describes what the feed served, never what
 * the reader is feeling. A rise in charged content is a fact about Instagram's
 * ranking; it is not evidence about the person watching.
 */
function describeTrend(days: DayShare[]): string {
  const usable = days.filter((d) => d.classified >= THIN_DAY_SAMPLE);
  if (usable.length < 6) return 'Not enough readable days yet to show a direction.';

  const mid = Math.floor(usable.length / 2);
  const mean = (rows: DayShare[]) => rows.reduce((sum, d) => sum + d.share, 0) / rows.length;
  const before = mean(usable.slice(0, mid));
  const after = mean(usable.slice(mid));
  const move = after - before;

  if (Math.abs(move) < TREND_MOVE) return 'Roughly steady across the period.';
  return move > 0
    ? `Your feed has been serving more of it lately — up ${formatPercent(move)} on the first half of the period.`
    : `Your feed has been serving less of it lately — down ${formatPercent(-move)} on the first half of the period.`;
}

export function Popup() {
  const [range, setRange] = useState<Range>('today');
  const [days, setDays] = useState<DailyAggregate[] | null>(null);
  const [history, setHistory] = useState<DailyAggregate[]>([]);
  const [health, setHealth] = useState<ExtractionHealth | null>(null);
  const [limit, setLimit] = useState(0);
  const [budget, setBudget] = useState<TimeBudget>();
  const [daily, setDaily] = useState<{ minutes: number; reels: number; days: DailyDay[] }>({ minutes: 0, reels: 0, days: [] });
  const [countLimit, setCountLimit] = useState(0);
  const [count, setCount] = useState<ReelCount>();
  const [tracking, setTracking] = useState(true);
  /** An update saves more than before and has not been answered yet. */
  const [asking, setAsking] = useState(false);
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [session, setSession] = useState<SessionSummary>();
  const [pausedUntil, setPausedUntil] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [writeFailed, setWriteFailed] = useState(false);
  /** A control that did not do what it said, on a popup that still works. */
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [month, extraction, settings, failure, notice] = await Promise.all([
        send('GET_STATS', { range: '30d' }),
        readHealth(),
        send('GET_SETTINGS', {}),
        readStorageFailure(),
        readDataNotice(),
      ]);
      setAsking(notice !== null);
      const since = localDateKey(startOfLocalDayBefore(Date.now(), { today: 0, '7d': 6, '30d': 29 }[range]));
      setDays(month.filter(day => day.date >= since));
      setHistory(month);
      setHealth(extraction);
      setTracking(settings.trackingEnabled);
      setLimit(settings.timeReminderMinutes);
      setCountLimit(settings.reelReminderCount);
      const saved = await chrome.storage.local.get([TIME_REMINDER_KEY, COUNT_REMINDER_KEY, DAILY_LIMIT_KEY]);
      setDaily({ minutes: settings.dailyMinutes, reels: settings.dailyReels, days: readDailyDays(saved[DAILY_LIMIT_KEY]) });
      const seen = readReelCount(saved[COUNT_REMINDER_KEY]);
      setCount(seen && Date.now() - seen.lastEnd <= settings.sessionGapThresholdMs ? seen : undefined);
      const state = readTimeBudget(saved[TIME_REMINDER_KEY]);
      setBudget(state && Date.now() - state.lastEnd <= settings.sessionGapThresholdMs ? state : undefined);
      setRemindersEnabled(settings.interventionEnabled);
      setRepeat(settings.repetitionEnabled && settings.collectionMode === 'standard');
      void send('GET_SESSIONS', { limit: 1 }).then(([latest]) => {
        setSession(latest && Date.now() - latest.endedAt <= settings.sessionGapThresholdMs ? latest : undefined);
      }).catch(() => setSession(undefined));
      setPausedUntil(settings.remindersPausedUntil ?? 0);
      setWriteFailed(failure !== null);
      setError(null);
    } catch (err) {
      setError(String(err));
    }
  }, [range]);

  /**
   * Flips tracking, and puts the switch back if the write did not land.
   *
   * This is the one control that must never lie. MV3 tears the service worker
   * down after ~30s idle and the send can genuinely fail, and an optimistic
   * flip with no rollback left the switch reading "paused" while the content
   * script went on recording — the worst failure this extension has, on the
   * button whose entire job is stopping it.
   */
  const toggleTracking = useCallback(async () => {
    const next = !tracking;
    setTracking(next);
    try {
      setTracking((await send('UPDATE_SETTINGS', { trackingEnabled: next })).trackingEnabled);
      setActionError(null);
    } catch {
      setTracking(!next);
      setActionError(next ? 'Couldn’t resume tracking.' : 'Couldn’t pause tracking.');
    }
  }, [tracking]);

  /** Pauses or resumes all reminders; the stored value is what the popup shows. */
  // Pausing swaps the buttons, which would drop keyboard focus onto the page; move it to the
  // button that replaces the one pressed.
  const refocus = useRef(false);
  const focusIfSwapped = useCallback((el: HTMLButtonElement | null) => {
    if (el && refocus.current) {
      refocus.current = false;
      el.focus();
    }
  }, []);
  const setPause = useCallback(async (until: number) => {
    try {
      refocus.current = true;
      setPausedUntil((await send('UPDATE_SETTINGS', { remindersPausedUntil: until })).remindersPausedUntil);
      setActionError(null);
    } catch {
      refocus.current = false;
      setActionError(until ? 'Couldn’t pause reminders.' : 'Couldn’t resume reminders.');
    }
  }, []);

  const snooze = async (id: string) => {
    try {
      const snoozed = await send('TIME_RESPONSE', { id, action: 'snooze' });
      if (!snoozed) setActionError('That reminder has expired.');
      await load();
    } catch { setActionError('Could not snooze the reminder. Please try again.'); }
  };

  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <div className="state">
        <strong>Couldn&rsquo;t load your stats</strong>
        {error}
      </div>
    );
  }

  if (!days) return <div className="state">Loading</div>;

  const totals = summarize(days);
  const now = Date.now();
  const today = summarize(history.filter((day) => day.date === localDateKey(now)));
  const saved = { reels: today.reels, watchMs: today.minutes * 60_000 };
  const anyLimit = limit > 0 || countLimit > 0 || daily.minutes > 0 || daily.reels > 0;
  // Off with nothing ever recorded: a new install, not a pause.
  const neverStarted = !tracking && !history.some((day) => day.totalReels > 0);
  // Match the detector's horizon, activity-day guard, and charged sample guard.
  const readiness = reminderOutlook(history);
  const readyDays = readiness.days;
  const baselineReady = readiness.state === 'ready';
  const waiting = !mayNeverStart(readiness);
  // Two different breakages, one banner: from the popup's point of view both
  // mean "the numbers below are unreliable, go read Settings". Which one it is
  // matters when fixing it, and that detail lives in the Options alerts.
  const degraded = health
    ? isDrifting(health) || isShortcodeDegraded(health) || isAudioDark(health)
    : false;

  // Drawn from the 30-day history regardless of the selected range: a trend
  // needs more days than "today" has, and the point of it is the slow drift
  // that a short window cannot show.
  const trend = chargedShareByDay(history).slice(-TREND_DAYS);
  // Through planTrend, not off the end of the raw series. The last day is
  // often today with a handful of reels in it, and one classified reel gives a
  // "share" of 0% or 100% — quoting that as the headline is the same
  // misreading the chart already refuses to draw. Both now use one answer.
  const trendPlan = planTrend(trend);
  const trendLatest = trendPlan.plotted[trendPlan.plotted.length - 1];

  return (
    <>
      <header className="head">
        <h1 className="brand">Doomscroll</h1>
        <div className="tabs" role="group" aria-label="Time range">
          {RANGE_TABS.map((tab) => (
            <button
              key={tab.value}
              className="tab"
              aria-pressed={range === tab.value}
              onClick={() => setRange(tab.value)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>
      <main>

      {asking && (
        <div className="state">
          <strong>Doomscroll now saves more than before</strong>
          Nothing new is recorded until you choose. See what changed in Settings.
        </div>
      )}
      {!asking && !tracking && !neverStarted && (
        <div className="paused">
          <span className="paused-dot" />
          Tracking is paused. Nothing is being recorded.
        </div>
      )}

      {writeFailed && (
        <div className="state alarm">
          <strong>Reels aren&rsquo;t being saved</strong>
          The last one couldn&rsquo;t be written to storage — usually a full disk, or site data
          blocked for this profile. Watching continues and saving resumes on its own once there
          is room; nothing below is up to date until then.
        </div>
      )}

      {(daily.minutes > 0 || daily.reels > 0) && !asking && !neverStarted && (
        <section className="strip" aria-labelledby="daily-label">
          <h2 className="strip-label" id="daily-label">Today’s limit</h2>
          {daily.minutes > 0 && (
            <DailyRow unit="time" onSnooze={(id) => void snooze(id)}
              progress={dailyProgress(daily.days, 'time', daily.minutes * 60_000, saved, now)} />
          )}
          {daily.reels > 0 && (
            <DailyRow unit="count" onSnooze={(id) => void snooze(id)}
              progress={dailyProgress(daily.days, 'count', daily.reels, saved, now)} />
          )}
        </section>
      )}
      {limit > 0 && tracking && (
        <section className="strip">
          <span className="strip-label">Reels time reminder</span>
          <p>{budget?.delivered ? 'Session reminder delivered' :
            timeLeft((budget?.targetMs ?? limit * 60000) - (budget?.spentMs ?? 0), limit)}</p>
          {budget?.delivered && budget.reminderId && (
            <button className="link" onClick={() => void snooze(budget.reminderId!)}>Snooze 5 minutes</button>
          )}
        </section>
      )}
      {countLimit > 0 && tracking && (
        <section className="strip">
          <span className="strip-label">Reel limit</span>
          <p>{count?.delivered ? 'Session reminder delivered' :
            `${Math.max(0, (count?.target ?? countLimit) - (count?.seen ?? 0))} Reels remaining`}</p>
          {count?.delivered && count.reminderId && (
            <button className="link" onClick={() => void snooze(count.reminderId!)}>Snooze {SNOOZE_REELS} Reels</button>
          )}
        </section>
      )}
      {tracking && (anyLimit || remindersEnabled || repeat) && (
        <section className="strip" aria-labelledby="reminder-pause-label">
          <span className="strip-label" id="reminder-pause-label">Reminders</span>
          {/* Always mounted, so screen readers announce the change when it is filled. */}
          <p role="status" className="pause-status">
            {remindersPaused({ remindersPausedUntil: pausedUntil }, Date.now())
              ? `${describePause(pausedUntil, Date.now())} Tracking carries on.`
              : ''}
          </p>
          {remindersPaused({ remindersPausedUntil: pausedUntil }, Date.now()) ? (
            <button className="link" ref={focusIfSwapped} onClick={() => void setPause(0)}>
              Resume reminders now
            </button>
          ) : (
            <div className="pause-actions">
              <button
                className="link"
                ref={focusIfSwapped}
                onClick={() => void setPause(pauseEnd('hour', Date.now()))}
              >
                Pause for 1 hour
              </button>
              <button className="link" onClick={() => void setPause(pauseEnd('today', Date.now()))}>
                Pause for the rest of today
              </button>
            </div>
          )}
        </section>
      )}
      {totals.reels === 0 && asking ? null : totals.reels === 0 ? (
        <div className="state">
          <strong>{neverStarted ? 'Tracking is off' : 'Nothing tracked yet'}</strong>
          {neverStarted
            ? 'Nothing is recorded until you start. See what is saved, then start it in Settings.'
            : tracking
            ? 'Open instagram.com and watch a few reels — this picks up the ones you actually stop on. Nothing to configure.'
            : 'Tracking is paused, so nothing is being recorded. Resume it below when you want it back.'}
        </div>
      ) : (
        <>
          <section className="hero">
            <div>
              <div className="hero-value">
                {heroParts(totals.minutes * 60_000).map((part, i) => (
                  <span key={i}>
                    {part.value}
                    <span className="unit">{part.unit}</span>
                  </span>
                ))}
              </div>
              <div className="hero-label">Focused viewing</div>
              <div className="hero-meta">
                <span title="Reels at the centre of the screen for at least a quarter second while the window was focused">
                  {totals.reels} reels shown
                </span>
                {totals.sustained !== null && (
                  <>
                    <span className="sep">·</span>
                    <span title="Reels kept on screen for 3 seconds or more. Not a measure of attention.">
                      {totals.sustained} watched 3s+
                    </span>
                  </>
                )}
                <span className="sep">·</span>
                <span title="Wall-clock length of the longest session, including pauses. Not watch time.">
                  {formatDuration(totals.longestBingeMs)} longest session (clock time)
                </span>
              </div>
            </div>
          </section>

          <section className="mix">
            {/* Decorative: the list below gives every category's count and share. */}
            <div className="mix-bar" aria-hidden="true">
              {totals.slices.map(({ category, share }) => (
                <span
                  key={category}
                  className={`mix-seg${category === UNCLASSIFIED ? ' is-empty' : ''}`}
                  style={{
                    width: `${share * 100}%`,
                    background:
                      category === UNCLASSIFIED
                        ? UNCLASSIFIED_COLOR
                        : colorForCategory(category),
                  }}
                />
              ))}
            </div>

            <div className="legend">
              {totals.slices.map(({ category, count, share }) => {
                const empty = category === UNCLASSIFIED;
                return (
                  <div className={`legend-row${empty ? ' is-empty' : ''}`} key={category}>
                    <span
                      className={`dot${empty ? ' is-empty' : ''}`}
                      style={{ background: colorForCategory(category) }}
                    />
                    <span className="legend-name">{displayCategory(category)}</span>
                    <span className="legend-count">{count}</span>
                    <span className="legend-pct">{formatPercent(share)}</span>
                  </div>
                );
              })}
            </div>
            <p className="trend-note">Labels are guesses from captions and hashtags.</p>
          </section>

          {trendPlan.drawable && trendLatest && (
            <section className="trend-block">
              <div className="trend-head">
                <span className="trend-label">Emotionally charged share</span>
                <span className="trend-value">{formatPercent(trendLatest.share)}</span>
              </div>
              <TrendChart days={trend} />
              <p className="trend-note">
                Share of readable reels carrying an emotional register, per day over the last{' '}
                {trend.length} days. {describeTrend(trend)}
              </p>
            </section>
          )}
        </>
      )}

      {tracking && session && (
        <section className="strip">
          <span className="strip-label">This session · saved views</span>
          <p>{formatDuration(session.totalDurationMs)} focused · {session.reelCount} Reels · {session.sustained} sustained</p>
          <p>Classified {session.analysis.classified} of {session.reelCount}.
            {session.concentration && <> Most common label: {session.concentration.topCategory}.</>}
            {session.themes?.[0] && <> Possible repeated theme: {session.themes[0].label}.</>}
          </p>
        </section>
      )}
      {/* The experimental reminder takes space only for people who switched it on. */}
      {__DOOMSCROLL_MODEL__ && remindersEnabled ? (
        <section className="strip">
          <div className="strip-head">
            <span className="strip-label">Personalized patterns</span>
            <span className="strip-value">
              {!tracking
                ? 'paused'
                : degraded
                  ? 'needs attention'
                  : baselineReady
                    ? 'watching'
                    : !waiting
                      ? 'may never start'
                      : readyDays < MIN_BASELINE_DAYS
                        ? `${readyDays}/${MIN_BASELINE_DAYS} days`
                        : `${readiness.sample}/${MIN_BASELINE_SAMPLE} Reels`}
            </span>
          </div>

          {!baselineReady && waiting && !degraded && (
            <div className="ticks" aria-hidden="true">
              {Array.from({ length: MIN_BASELINE_DAYS }, (_, i) => (
                <span key={i} className={`tick${i < readyDays ? ' on' : ''}`} />
              ))}
            </div>
          )}

          <p className={`strip-note${degraded ? ' warn' : ''}`}>
            {!tracking
              ? 'Automatic reminders are paused while tracking is off.'
              : degraded
                ? 'Instagram’s layout may have changed — these numbers are unreliable. See Settings.'
                : reminderNote({
                    baselineReady,
                    personalized: remindersEnabled,
                    others: repeat || anyLimit,
                    days: readiness.days,
                    sample: readiness.sample,
                    reason: outlookReason(readiness),
                    hasLimit: anyLimit,
                  })}
          </p>
        </section>
      ) : tracking && (degraded || !(repeat || anyLimit)) && (
        <section className="strip">
          <span className="strip-label">{degraded ? 'Needs attention' : 'Reminders'}</span>
          <p className={`strip-note${degraded ? ' warn' : ''}`}>
            {degraded
              ? 'Instagram’s layout may have changed — these numbers are unreliable. See Settings.'
              : 'Automatic reminders are off. You can set a time or Reel limit in Settings.'}
          </p>
        </section>
      )}

      {actionError && <p className="action-error">{actionError}</p>}
      </main>

      <footer className="foot">
        <button className="link" onClick={() => chrome.runtime.openOptionsPage()}>
          Settings
        </button>
        <button
          className={`link${tracking ? '' : ' is-paused'}`}
          // Starting for the first time happens beside the list of what is saved.
          onClick={() => (neverStarted || asking ? chrome.runtime.openOptionsPage() : void toggleTracking())}
        >
          {tracking ? 'Pause tracking' : asking ? 'See what changed' : neverStarted ? 'Start tracking' : 'Resume tracking'}
        </button>
      </footer>
    </>
  );
}
