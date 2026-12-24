// Settings and the detection log.
//
// The log table is the point of this page. Pattern detection currently runs
// in log-only mode, and its thresholds are guesses until they have been
// checked against a real week of one person's scrolling — that check happens
// here, which is why each tuning field names the log value that tells you it
// needs changing.

import { ENGINE } from '@shared/runtime.js';
import { COUNT_CHOICES } from '@shared/count-reminder.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getDB } from '../background/db.js';
import { reelEventRow, reelEventsToCSV } from '@shared/csv.js';
import { send } from '@shared/client.js';
import { showDesktopNotification, type NotificationResult } from '@shared/desktop-notification.js';
import type { ExportKind } from '@shared/messages.js';
import { CHARGED_CATEGORIES } from '@shared/taxonomy.js';
import { MINUTE_MS, SETTING_BOUNDS } from '@shared/defaults.js';
import { colorForCategory } from '@shared/palette.js';
import { formatDuration, formatPercent } from '@shared/format.js';
import { readStorageFailure, type StorageFailure } from '@shared/storage-health.js';
import {
  isAudioDark,
  isDrifting,
  isShortcodeDegraded,
  readHealth,
  textlessShare,
  type ExtractionHealth,
} from '@shared/health.js';
import { LEVEL_LABELS, summarizeInterventions } from '@shared/intervene.js';
import { stackByDay, type AuthorBreakdown, type SessionSummary } from '@shared/insights.js';
import { Inspector } from './Inspector.js';
import { Alerts } from './Alerts.js';
import { DayStacks } from './DayStacks.js';
import { DetectionLogPanel } from './DetectionLogPanel.js';
import { ExtractionHealthPanel } from './ExtractionHealthPanel.js';
import { readPipelineHealth, type PipelineHealth } from '@shared/pipeline-health.js';
import { TuningPanel } from './TuningPanel.js';
import { NotificationHealthPanel } from './NotificationHealthPanel.js';
import {
  needsReminderSetup,
  readReminderSetup,
  REMINDER_SETUP_KEY,
  ReminderSetup,
  type ReminderSetupRecord,
} from './ReminderSetup.js';
import { StartTracking } from './StartTracking.js';
import { DataNotice } from './DataNotice.js';
import { readDataNotice, type DataNotice as Notice, type DataNoticeChoice } from '@shared/data-notice.js';
import { CoveragePanel } from './CoveragePanel.js';
import type { CoverageReport } from '@shared/analysis.js';
import { Sessions } from './Sessions.js';
import { outlookAdvice, outlookProgress, outlookReason, reminderOutlook } from '@shared/reminder-outlook.js';
import { whyNoLabel } from './why.js';
import type { TuningReport } from '@shared/tuning.js';
import type {
  DailyAggregate,
  DetectionLogEntry,
  InterventionLogEntry,
  UserSettings,
} from '@shared/types.js';
import './options.css';

const LOG_LIMIT = 100;
const notificationFeedback: Record<NotificationResult, string> = {
  accepted: 'Chrome accepted the test notification. If you missed it, check your system notification settings for Chrome and any active Focus or Do Not Disturb mode.',
  'permission-required': 'Allow the notification permission when prompted, then try again.',
  blocked: 'Chrome reports that notifications are blocked. Check your notification settings and try again.',
  failed: 'Chrome could not send the test notification. Check your notification settings and try again.',
};

async function reelExport(): Promise<Blob> {
  const db = await getDB();
  const tx = db.transaction('reelEvents');
  const index = tx.store.index('by-startedAt');
  const parts: BlobPart[] = [reelEventsToCSV([])];
  let rows: string[] = [];
  for (let cursor = await index.openCursor(); cursor; cursor = await cursor.continue()) {
    rows.push(reelEventRow(cursor.value));
    if (rows.length === 500) {
      parts.push(new Blob(['\n', rows.join('\n')]));
      rows = [];
    }
  }
  await tx.done;
  if (rows.length) parts.push(new Blob(['\n', rows.join('\n')]));
  return new Blob(parts, { type: 'text/csv' });
}

function download(filename: string, contents: string | Blob): void {
  const url = URL.createObjectURL(contents instanceof Blob ? contents : new Blob([contents], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function Options() {
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [log, setLog] = useState<DetectionLogEntry[]>([]);
  const [health, setHealth] = useState<ExtractionHealth | null>(null);
  const [pipeline, setPipeline] = useState<PipelineHealth | null>(null);
  const [tuning, setTuning] = useState<TuningReport | null>(null);
  const [interventions, setInterventions] = useState<InterventionLogEntry[]>([]);
  const [authors, setAuthors] = useState<AuthorBreakdown | null>(null);
  const [coverage, setCoverage] = useState<CoverageReport | null>(null);
  const [reportsBusy, setReportsBusy] = useState(false);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [daily, setDaily] = useState<DailyAggregate[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  // Granted separately from install, so it has to be read rather than assumed.
  const [canNotify, setCanNotify] = useState(true);
  /** undefined until read; null when no reminder choice has been made yet. */
  const [setupRecord, setSetupRecord] = useState<ReminderSetupRecord | null | undefined>(undefined);
  const [setupOpen, setSetupOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [answered, setAnswered] = useState(false);
  const answerNote = useRef<HTMLParagraphElement>(null);
  const [testingNotification, setTestingNotification] = useState(false);
  const [notificationResult, setNotificationResult] = useState<NotificationResult | null>(null);
  const [writeFailure, setWriteFailure] = useState<StorageFailure | null>(null);
  // Panels fail silently on purpose, so "empty" and "never arrived" look the
  // same in state. Anything that reads meaning into emptiness has to know
  // which it is.
  const [panelsFailed, setPanelsFailed] = useState(0);
  const [panelsSettled, setPanelsSettled] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Distinct from `error`, which means the page could not load at all. This
  // one is a button that did not do what it said, on a page that otherwise
  // still works, so it is reported in place instead of replacing everything.
  const [actionError, setActionError] = useState<string | null>(null);
  /** The export being built, for the button's label and disabled state. */
  const [exporting, setExporting] = useState<ExportKind | null>(null);
  /**
   * The same fact, readable synchronously.
   *
   * The guard cannot use the state value: a double-click dispatches both
   * handlers before React re-renders, so the second one closes over the
   * `null` the first one saw and starts a second full export. Disabling the
   * button is for the eye; this is what actually stops the work.
   */
  const exportingRef = useRef<ExportKind | null>(null);
  const historyReportRequest = useRef(0);

  const load = useCallback(async () => {
    historyReportRequest.current++;
    // Settings load on their own, and their failure is the only one that
    // blanks the page. Everything else here is a panel: a chart query that
    // fails should cost you that chart, not the tracking switch. Bundled into
    // one Promise.all they shared a fate, and a failing session query took the
    // privacy control down with it.
    try {
      const [current, asking] = await Promise.all([send('GET_SETTINGS', {}), readDataNotice()]);
      setNotice(asking);
      setSettings(current);
      setError(null);
    } catch (err) {
      setError(String(err));
      return;
    }
    void chrome.storage.local
      .get(REMINDER_SETUP_KEY)
      .then((stored) => setSetupRecord(readReminderSetup(stored[REMINDER_SETUP_KEY])))
      .catch(() => setSetupRecord(null));

    // Each panel settles independently. A rejection leaves that panel at its
    // initial empty state, which every one of them already renders as "nothing
    // to show yet" — the honest reading when the data could not be fetched.
    //
    // Counted, though, because one thing on this page does read meaning into
    // an empty state: the welcome below treats no log and no history as a
    // fresh install. Left uncounted, a user with months of history whose
    // queries happened to fail would be told they were new.
    setTuning(null);
    setCoverage(null);
    setAuthors(null);
    setReportsBusy(false);
    setReportsError(null);
    setPanelsFailed(0);
    const panel = <T,>(p: Promise<T>, apply: (value: T) => void) =>
      p.then(apply).catch((err: unknown) => {
        console.error('Doomscroll: a dashboard panel failed to load', err);
        setPanelsFailed((n) => n + 1);
      });

    await Promise.all([
      panel(chrome.permissions.contains({ permissions: ['notifications'] }), setCanNotify),
      panel(send('GET_DETECTION_LOG', { limit: LOG_LIMIT }), setLog),
      panel(readHealth(), setHealth),
      panel(readPipelineHealth(), setPipeline),
      panel(readStorageFailure(), setWriteFailure),
      panel(send('GET_INTERVENTION_LOG', { limit: LOG_LIMIT }), setInterventions),
      panel(send('GET_STATS', { range: '30d' }), setDaily),
      panel(send('GET_SESSIONS', { limit: 15 }), setSessions),
    ]);
    setPanelsSettled(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // The pressed button is gone; continue where the page says what happens next.
  useEffect(() => {
    if (answered) answerNote.current?.focus();
  }, [answered]);
  const justStarted = useRef(false);
  const tracking = settings?.trackingEnabled;
  useEffect(() => {
    if (!tracking || !justStarted.current) return;
    justStarted.current = false;
    document.getElementById('welcome')?.focus();
  }, [tracking]);

  /**
   * Writes a settings change and adopts whatever was actually stored.
   *
   * The reply is the clamped object, not the patch, and the difference is
   * visible: typing 999 into a field bounded at 100 used to leave 999 on
   * screen looking saved while detection ran on 100. Applied optimistically
   * first so the control still responds at typing speed.
   *
   * A failure has to be shown. The service worker is torn down after ~30s
   * idle and a send can genuinely fail; silently keeping the optimistic value
   * would leave the page reporting a setting that was never written.
   */
  const patch = useCallback(
    async (update: Partial<UserSettings>) => {
      setSettings((prev) => (prev ? { ...prev, ...update } : prev));
      try {
        setSettings(await send('UPDATE_SETTINGS', update));
        setSaved(true);
        setTimeout(() => setSaved(false), 1500);
      } catch (err) {
        setActionError(`Couldn’t save that setting. ${String(err)}`);
        // Back to what is actually stored, so the page stops showing a value
        // that only ever existed in this tab.
        void load();
      }
    },
    [load],
  );

  /**
   * Runs one export and hands the file to the browser.
   *
   * Guarded against a second click while the first is still reading: these
   * walk the whole history, and a double-click used to run two full exports
   * and save the same file twice.
   */
  const exportCsv = useCallback(async (which: ExportKind) => {
    if (exportingRef.current) return;
    exportingRef.current = which;
    setExporting(which);
    try {
      if (which === 'reels') {
        download('doomscroll-reels.csv', await reelExport());
        return;
      }
      const { filename, csv } = await send('EXPORT_DATA', { which });
      download(filename, csv);
    } catch (err) {
      setActionError(`Couldn’t build that export. ${String(err)}`);
    } finally {
      exportingRef.current = null;
      setExporting(null);
    }
  }, []);

  // Call from the click handler while Chrome still recognizes the user gesture.
  async function requestNotifications(): Promise<boolean> {
    const allowed = await chrome.permissions.request({ permissions: ['notifications'] });
    setCanNotify(allowed);
    return allowed;
  }

  async function finishSetup(choice: ReminderSetupRecord['choice']): Promise<void> {
    const record: ReminderSetupRecord = { decidedAt: Date.now(), choice };
    await chrome.storage.local.set({ [REMINDER_SETUP_KEY]: record }).catch(() => undefined);
    setSetupRecord(record);
    setSetupOpen(false);
  }

  /** Reads the whole history, so it runs only when asked. */
  async function loadReports(): Promise<void> {
    const request = ++historyReportRequest.current;
    setReportsBusy(true);
    try {
      const reports = await send('GET_HISTORY_REPORTS', { tuningLimit: 24, authorLimit: 10 });
      if (request !== historyReportRequest.current) return;
      setTuning(reports.tuning);
      setAuthors(reports.authors);
      setCoverage(reports.coverage);
      setReportsError(null);
    } catch (err) {
      if (request === historyReportRequest.current) setReportsError(String(err));
    } finally {
      if (request === historyReportRequest.current) setReportsBusy(false);
    }
  }

  async function startTracking(): Promise<void> {
    justStarted.current = true;
    await patch({ trackingEnabled: true });
  }

  async function answerNotice(choice: DataNoticeChoice): Promise<void> {
    try {
      const next = await send('ANSWER_DATA_NOTICE', { choice });
      setSettings(next);
      setNotice(null);
      setAnswered(true);
      setActionError(null);
    } catch (err) {
      setActionError(`Couldn’t save your choice. ${String(err)}`);
    }
  }

  async function enableInterventions(on: boolean): Promise<void> {
    if (on && settings?.reminderChannel === 'desktop') {
      await requestNotifications().catch(() => setCanNotify(false));
    }
    await patch({ interventionEnabled: on });
  }

  async function testNotification(): Promise<void> {
    setTestingNotification(true);
    setNotificationResult(null);
    try {
      const allowed = await requestNotifications();
      if (!allowed) {
        setNotificationResult('permission-required');
        return;
      }
      const result = await showDesktopNotification(
        'Doomscroll notification test',
        'This is a test of your desktop break reminders.',
      );
      setNotificationResult(result);
    } catch {
      setNotificationResult('failed');
    } finally {
      setTestingNotification(false);
    }
  }

  if (error) return <div className="page empty">Couldn&rsquo;t load settings. {error}</div>;
  if (!settings) return <div className="page empty">Loading</div>;

  // Nothing observed and nothing rolled up, and we actually know that rather
  // than having failed to ask. Derived rather than stored, so the welcome
  // retires itself the moment there is history and there is no "dismissed"
  // flag to go stale.
  const interventionSummary = summarizeInterventions(interventions);
  const failedDeliveries = interventions.filter((entry) => entry.deliveredAt === null).length;
  const brandNew = panelsSettled && panelsFailed === 0 && log.length === 0 && !daily.some((day) => day.totalReels > 0);
  const outlook = reminderOutlook(daily);
  const outlookNote = outlookReason(outlook);
  const baselineReady = outlook.state === 'ready';
  const drifting = health ? isDrifting(health) : false;
  const shortcodeDegraded = health ? isShortcodeDegraded(health) : false;
  const audioDark = health ? isAudioDark(health) : false;
  const textless = health ? textlessShare(health) : 0;

  return (
    <main className="page">
      <p className="section-note">After an extension update, refresh open Instagram tabs before tracking more Reels.</p>
      <header className="masthead">
        <h1>Doomscroll</h1>
        <p>
          Catches when the feed locks onto one kind of content and keeps serving it.
          <span className="fine">
            Everything stays on this machine. No account, no server, nothing sent anywhere.
          </span>
        </p>
      </header>

      {notice && (
        <DataNotice
          wasTracking={notice.wasTracking}
          minimal={settings.collectionMode === 'minimal'}
          onAnswer={(choice) => void answerNotice(choice)}
        />
      )}
      {answered && (
        <p className="section-note" role="status" tabIndex={-1} ref={answerNote}>
          {settings.trackingEnabled
            ? 'Tracking is on. Refresh open Instagram tabs to continue.'
            : 'Tracking stays off. You can start it below at any time.'}
        </p>
      )}
      {brandNew && !notice && !answered && !settings.trackingEnabled && (
        <StartTracking retentionDays={settings.retentionDays} onStart={() => void startTracking()} />
      )}
      <Alerts
        brandNew={brandNew && settings.trackingEnabled}
        writeFailure={writeFailure}
        health={health}
        drifting={drifting}
        shortcodeDegraded={shortcodeDegraded}
        audioDark={audioDark}
        textless={textless}
      />

      {(setupOpen || (settings.trackingEnabled && setupRecord !== undefined && needsReminderSetup(settings, setupRecord))) && (
        <ReminderSetup
          settings={settings}
          patch={patch}
          requestNotifications={requestNotifications}
          onDone={finishSetup}
          reason={outlookNote}
        />
      )}

      <section className="section">
        <h2 className="section-label">Tracking</h2>
        <p className="section-note">
          When off, nothing is observed or recorded at all — the extension stops watching the
          page. Your existing history is kept.
        </p>
        <label className="toggle">
          <input
            type="checkbox"
            checked={settings.trackingEnabled}
            disabled={notice !== null}
            onChange={(e) => void patch({ trackingEnabled: e.target.checked })}
          />
          <span className="switch" />
          <span className="toggle-text">Record the reels I watch</span>
        </label>
      </section>

      <section className="section">
        <h2 className="section-label">Repetition reminder</h2>
        <label className="toggle">
          <input type="checkbox" checked={settings.repetitionEnabled}
            disabled={settings.collectionMode === 'minimal' && !settings.repetitionEnabled}
            onChange={(e) => {
              if (e.target.checked && settings.reminderChannel === 'desktop') void requestNotifications().catch(() => setCanNotify(false));
              void patch({ repetitionEnabled: e.target.checked });
            }} />
          <span className="switch" />
          <span className="toggle-text">Flag repeated wording in this session</span>
        </label>
        <p className="section-note">
          Five distinct Reels with similar wording among the last six can trigger a gentle prompt
          from day one. This needs standard collection. It shares one gentle prompt per session
          with personalized reminders. It waits ten minutes after any other reminder.
        </p>
      </section>
      <section className="section">
        <h2 className="section-label">Reels time and count reminders</h2>
        <label className="choice">
          Remind me after{' '}
          <select value={settings.timeReminderMinutes} onChange={(event) => {
            const minutes = Number(event.target.value);
            if (minutes && settings.reminderChannel === 'desktop') {
              void requestNotifications().catch(() => setCanNotify(false));
            }
            void patch({ timeReminderMinutes: minutes });
          }}>
            <option value={0}>Off — just track</option>
            {[1, 5, 10, 15, 30, 60].map((minutes) =>
              <option key={minutes} value={minutes}>{minutes} minute{minutes === 1 ? '' : 's'}</option>)}
          </select>
        </label>
        <label className="choice">
          Remind me once I reach{' '}
          <select value={settings.reelReminderCount} onChange={(event) => {
            const count = Number(event.target.value);
            if (count && settings.reminderChannel === 'desktop') {
              void requestNotifications().catch(() => setCanNotify(false));
            }
            void patch({ reelReminderCount: count });
          }}>
            <option value={0}>No Reel limit</option>
            {COUNT_CHOICES.map((count) => <option key={count} value={count}>{count} Reels</option>)}
          </select>
        </label>
        <p className="section-note">
          Counts every Reel view Doomscroll saves in the session, starting when you set the limit.
          Going back to a Reel counts again. You can snooze for ten more. If both limits are set,
          the time reminder waits at least one minute after the Reel reminder, and the Reel
          reminder at least ten minutes after the time reminder.
        </p>
        <p className="section-note">
          Works from your first session and does not depend on what the Reels are about. Only time
          on a visible Reel in the focused window counts as time. One reminder of each kind per
          session; you can snooze the time reminder for five more active minutes.
        </p>
        <label>
          Show reminders{' '}
          <select
            value={settings.reminderChannel}
            onChange={(event) => {
              const channel = event.target.value === 'desktop' ? 'desktop' : 'page';
              if (channel === 'desktop') void requestNotifications().catch(() => setCanNotify(false));
              void patch({ reminderChannel: channel });
            }}
          >
            <option value="page">On the Instagram page</option>
            <option value="desktop">As desktop notifications</option>
          </select>
        </label>
        <p className="section-note">
          On the page, Doomscroll can confirm the reminder appeared. A desktop notification can be
          hidden by your system&rsquo;s Focus or Do Not Disturb settings even after Chrome accepts
          it; if Chrome refuses it, the reminder is shown on the page instead.
        </p>
      </section>
      {!setupOpen && (
        <button className="link" type="button" onClick={() => setSetupOpen(true)}>
          Walk me through choosing reminders
        </button>
      )}
      <NotificationHealthPanel
        settings={settings}
        outlook={outlook}
        latest={log[0] ?? null}
        canNotify={canNotify}
      />

      <section className="section">
        <h2 className="section-label">Personalized reminders</h2>
        <p className="section-note">
          Personalized reminders compare your recent mix with your history. These can include full-screen prompts.
        </p>

        {!baselineReady && (
          <div className="gate">
            {outlookNote ? (
              <>
                <strong>The personalized reminder may never start for you.</strong> {outlookNote}{' '}
                {outlookAdvice(settings.timeReminderMinutes > 0 || settings.reelReminderCount > 0)}
              </>
            ) : (
              <>
                <strong>Personalized reminders are waiting for more history.</strong>{' '}
                {outlookProgress(outlook)}
              </>
            )}
          </div>
        )}

        <label className="toggle">
          <input
            type="checkbox"
            checked={settings.interventionEnabled}
            disabled={!baselineReady && !settings.interventionEnabled}
            onChange={(e) => void enableInterventions(e.target.checked)}
          />
          <span className="switch" />
          <span className="toggle-text">
            Allow Doomscroll to interrupt me
            {settings.interventionEnabled && settings.reminderChannel === 'desktop' && !canNotify && (
              <span className="fine">
                Desktop notifications need permission. Use the test below to try again.
                Until then, reminders appear on the Instagram page.
              </span>
            )}
          </span>
        </label>
        <button
          className="action"
          type="button"
          disabled={testingNotification}
          onClick={() => void testNotification()}
        >
          Test desktop notification
        </button>
        <p className="section-note" role="status">
          {notificationResult
            ? notificationFeedback[notificationResult]
            : 'Sends one sample without changing automatic reminders or viewing history.'}
        </p>
      </section>

      <section className="section">
        <h2 className="section-label">Categories worth flagging</h2>
        <p className="section-note">
          Only these can trigger a personalized intervention. Being shown a lot of joyful content is not a
          problem worth interrupting.
        </p>
        <div className="chips">
          {CHARGED_CATEGORIES.map((category) => {
            const on = settings.watchedCategories.includes(category);
            return (
              <label className={`chip${on ? ' on' : ''}`} key={category}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) =>
                    void patch({
                      watchedCategories: e.target.checked
                        ? [...settings.watchedCategories, category]
                        : settings.watchedCategories.filter((c) => c !== category),
                    })
                  }
                />
                <span className="swatch" style={{ background: colorForCategory(category) }} />
                {category}
              </label>
            );
          })}
        </div>
      </section>



      <section className="section" aria-labelledby="labels-heading">
        <h2 className="section-label" id="labels-heading">Labels and creators</h2>
        <p className="section-note">
          Reads your saved history on this device to show why some Reels have no label and which
          creators you watch most.
        </p>
        <button className="action" type="button" aria-disabled={reportsBusy}
          onClick={() => { if (!reportsBusy) void loadReports(); }}>
          {reportsBusy ? 'Reading history…' : coverage ? 'Check again' : 'Why no label?'}
        </button>
        <div role="status">
          {coverage && (
            <>
              <h3 className="why-title">Why no label?</h3>
              <ul className="why">
                {whyNoLabel(coverage).map((line) => <li key={line}>{line}</li>)}
              </ul>
              <p className="section-note">
                Doomscroll leaves a Reel unlabelled rather than guess. Open a session below to
                correct a label yourself. Full counts are under Advanced.
              </p>
            </>
          )}
        </div>
        {reportsError && <p className="action-error" role="alert">Couldn’t read your history. {reportsError}</p>}
      </section>

      {daily.length >= 3 && (
        <section className="section">
          <h2 className="section-label">What each day was made of</h2>
          <p className="section-note">
            One bar per day, scaled to the same height so the mix is comparable — a day you
            barely opened Instagram is dimmed, since three reels should not read as confidently
            as three hundred. The thirteen topic categories are pooled into one band: they are
            context, not the finding, and twenty-one colours in a bar this size is a texture
            rather than a chart. Hover a bar for the counts.
          </p>
          <DayStacks days={stackByDay(daily)} />
        </section>
      )}

      {sessions.length > 0 && (
        <section className="section">
          <h2 className="section-label">Sessions</h2>
          <p className="section-note">
            Each continuous stretch of scrolling. Open one to see the reels in the order they
            arrived — a run of one category shows up as a block of one colour, which is the
            thing detection acts on and the one thing no summary can show you.
          </p>
          <Sessions sessions={sessions} />
        </section>
      )}

      {authors && authors.authors.length > 0 && (
        <section className="section">
          <h2 className="section-label">Who you watch most</h2>
          <p className="section-note">
            By time spent, not reel count — thirty seconds on one creator says more than five
            reels flicked past in as many seconds. The share is how much of that creator&rsquo;s
            readable content carried an emotional register.
            {authors.unattributed > 0 && (
              <>
                {' '}
                {authors.unattributed} older reel
                {authors.unattributed === 1 ? '' : 's'}{' '}
                {authors.unattributed === 1 ? 'is' : 'are'} missing from this — creator names
                were only recorded from a later version onward, so long-standing creators are
                understated here.
              </>
            )}
          </p>
          <table className="log">
            <thead>
              <tr>
                <th>Creator</th>
                <th className="num">Time</th>
                <th className="num">Reels</th>
                <th className="num">Charged</th>
              </tr>
            </thead>
            <tbody>
              {authors.authors.map((row) => (
                <tr key={row.author}>
                  <td className="cat">{row.author}</td>
                  <td className="num">{formatDuration(row.watchMs)}</td>
                  <td className="num">{row.reels}</td>
                  <td className="num">
                    {/* Blank rather than 0% when nothing of theirs could be read:
                        a zero would claim a finding the data cannot support. */}
                    {row.classified ? formatPercent(row.chargedShare) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="section">
        <h2 className="section-label">Your data</h2>
        <p className="section-note">
          Reel history is kept for {settings.retentionDays} days (change it below). Daily
          summaries remain until you delete your data.
        </p>
        <div className="row">
          <button
            className="action"
            disabled={exporting !== null}
            onClick={() => void exportCsv('reels')}
          >
            {exporting === 'reels' ? 'Building\u2026' : 'Export reels'}
          </button>
          <button
            className="action"
            disabled={exporting !== null}
            onClick={() => void exportCsv('detection')}
          >
            {exporting === 'detection' ? 'Building\u2026' : 'Export detection log'}
          </button>
          {interventions.length > 0 && (
            <button
              className="action"
              disabled={exporting !== null}
              onClick={() => void exportCsv('interventions')}
            >
              {exporting === 'interventions' ? 'Building\u2026' : 'Export interruptions'}
            </button>
          )}
          <button
            className="action danger"
            onClick={() => {
              if (!confirm('Delete all tracked history? Settings are kept.')) return;
              // Reported rather than swallowed: this is the one button whose
              // silent failure leaves someone believing their history is gone.
              void send('CLEAR_DATA', {})
                .then(() => load())
                .catch((err: unknown) => {
                  setActionError(`Your history was not deleted. ${String(err)}`);
                });
            }}
          >
            Delete history
          </button>
          {saved && <span className="saved">Saved</span>}
        </div>
        {actionError && <p className="action-error">{actionError}</p>}
        <label className="toggle retention">
          <input
            type="checkbox"
            checked={settings.collectionMode === 'minimal'}
            onChange={(e) => void patch({ collectionMode: e.target.checked ? 'minimal' : 'standard' })}
          />
          <span className="switch" />
          <span className="toggle-text">
            Minimal collection: keep only categories and timings
            <span className="fine">
              New reels are classified on this device, then saved without their caption,
              hashtags, audio name or creator; the reel itself is stored as a keyed pseudonym so
              repeats can be counted. Reviews, creator statistics and text in exports are
              unavailable for those reels. Already-saved history is not changed.
            </span>
          </span>
        </label>
        <label className="retention">
          Keep reel history for{' '}
          <select
            aria-describedby="retention-note"
            value={settings.retentionDays}
            onChange={(e) => {
              const next = Number(e.target.value) as UserSettings['retentionDays'];
              if (
                next < settings.retentionDays &&
                !confirm(`Delete reel history older than ${next} days now? This cannot be undone.`)
              ) {
                return;
              }
              void patch({ retentionDays: next });
            }}
          >
            <option value={7}>7 days</option>
            <option value={30}>30 days</option>
            <option value={90}>90 days</option>
          </select>
        </label>
        <p className="section-note" id="retention-note">
          Reel history means captions, hashtags, audio names, creator handles, timings and
          content labels, stored only in this browser. Older reels are removed automatically;
          daily summaries (counts per category) are kept until you delete history. Exported
          CSV files are outside the extension&apos;s control once downloaded.
        </p>
      </section>

      <details className="advanced">
        <summary>Advanced</summary>
        <p className="section-note">
          Tuning, technical details and checks. You do not need anything here for tracking or
          reminders to work.
        </p>
        <section className="section">
          <h2 className="section-label">Diagnostic panel</h2>
          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.debugHud}
              onChange={(e) => void patch({ debugHud: e.target.checked })}
            />
            <span className="switch" />
            <span className="toggle-text">
              Show the diagnostic panel on Instagram
              <span className="fine">
                A small overlay listing what was read from each reel as you scroll. For checking
                the extension still works after an Instagram update — see the live session
                protocol in the docs.
              </span>
            </span>
          </label>
        </section>
        {settings.trackingEnabled && settings.collectionMode === 'standard' && <Inspector download={download} />}
        {__DOOMSCROLL_MODEL__ && (
          <section className="section">
            <h2 className="section-label">Classification engine</h2>
            <label>
              Engine{' '}
              <select
                value={settings.classificationMode}
                onChange={(e) =>
                  void patch({
                    classificationMode: e.target.value as UserSettings['classificationMode'],
                  })
                }
              >
                <option value="local-rules">Local keyword rules</option>
                <option value="local-ml">Experimental zero-shot language model</option>
              </select>
            </label>
            <p className="section-note">
              {ENGINE.name} reads text on this device and falls back to rules if unavailable.
              {ENGINE.reads === 'english' ? ' Results are experimental and English-focused.' : ' Results are experimental and have not been checked against people’s answers.'}
            </p>
            <label className="toggle">
              <input type="checkbox" checked={settings.mediaAnalysis}
                disabled={settings.collectionMode !== 'standard'}
                onChange={e => void patch(e.target.checked
                  ? { classificationMode: 'local-ml', mediaAnalysis: true }
                  : { mediaAnalysis: false })} />
              <span className="switch" />
              <span className="toggle-text">Use local OCR and speech recognition</span>
            </label>
            <p className="section-note">
              Enables the semantic model in standard mode. On the focused Reels page, look at up to three frames, read one of them
              and up to five seconds of player audio per view. No microphone. Samples and transcripts
              stay in memory. Labels and recognition status are saved locally. Only English speech is used, and it can be
              misread; other languages are noted and ignored. Short or protected
              clips may have no usable sample.
            </p>
          </section>
        )}
        <ExtractionHealthPanel health={health} pipeline={pipeline} />
        <section className="section">
          <h2 className="section-label">What counts as a pattern</h2>
          <p className="section-note">
            A category is flagged only when it both dominates your recent reels and runs well
            above your own usual rate for it. Both have to be true.
          </p>

          <div className="field">
            <div>
              <label className="field-name" htmlFor="window-size">
                Recent window
              </label>
              <div className="field-hint">How many of your latest reels are examined.</div>
            </div>
            <input
              id="window-size"
              type="number"
              min={SETTING_BOUNDS.patternWindowSize.min}
              max={SETTING_BOUNDS.patternWindowSize.max}
              value={settings.patternWindowSize}
              onChange={(e) => void patch({ patternWindowSize: Number(e.target.value) })}
            />
          </div>

          <div className="field">
            <div>
              <label className="field-name" htmlFor="dominance">
                Dominance
              </label>
              <div className="field-hint">
                Share of that window one category must hold. Raise it if the log rarely says
                &ldquo;no single category dominated&rdquo;.
              </div>
            </div>
            <input
              id="dominance"
              type="number"
              min={SETTING_BOUNDS.patternDominantThreshold.min}
              max={SETTING_BOUNDS.patternDominantThreshold.max}
              step={SETTING_BOUNDS.patternDominantThreshold.step}
              value={settings.patternDominantThreshold}
              onChange={(e) => void patch({ patternDominantThreshold: Number(e.target.value) })}
            />
          </div>

          <div className="field">
            <div>
              <label className="field-name" htmlFor="above-normal">
                Above normal
              </label>
              <div className="field-hint">
                How many times your own trailing rate it must exceed. Lower it if the log is full
                of &ldquo;normal for you&rdquo;.
              </div>
            </div>
            <input
              id="above-normal"
              type="number"
              min={SETTING_BOUNDS.patternBaselineMultiplier.min}
              max={SETTING_BOUNDS.patternBaselineMultiplier.max}
              step={SETTING_BOUNDS.patternBaselineMultiplier.step}
              value={settings.patternBaselineMultiplier}
              onChange={(e) => void patch({ patternBaselineMultiplier: Number(e.target.value) })}
            />
          </div>

          <div className="field">
            <div>
              <label className="field-name" htmlFor="session-gap">
                Session gap
              </label>
              <div className="field-hint">Minutes away before a new session starts.</div>
            </div>
            <input
              id="session-gap"
              type="number"
              min={SETTING_BOUNDS.sessionGapMinutes.min}
              max={SETTING_BOUNDS.sessionGapMinutes.max}
              value={Math.round(settings.sessionGapThresholdMs / MINUTE_MS)}
              onChange={(e) =>
                void patch({
                  sessionGapThresholdMs: Number(e.target.value) * MINUTE_MS,
                })
              }
            />
          </div>
        </section>
        {interventions.length > 0 && (
          <section className="section">
            <h2 className="section-label">Intervention history</h2>
            <p className="section-note">
              The latest {LOG_LIMIT} attempts are included. Desktop delivery means Chrome accepted
              the notification. In-page delivery means the prompt rendered. Failed deliveries are
              excluded; older records without delivery information are included. “No early end
              recorded” means this extension did not receive a request to end the break early; it
              does not prove you stopped scrolling or measure activity on another device. These
              numbers do not establish effectiveness.
            </p>
            {failedDeliveries > 0 && (
              <p className="section-note">
                {failedDeliveries} delivery attempts failed. These are excluded from the counts
                below.
              </p>
            )}
            {interventionSummary.length > 0 && (
              <table className="log">
                <thead>
                  <tr>
                    <th>Level</th>
                    <th className="num">Delivered or legacy</th>
                    <th className="num">Took a break</th>
                    <th className="num">Dismissed</th>
                    <th className="num">No recorded response</th>
                    <th className="num">No early end recorded</th>
                  </tr>
                </thead>
                <tbody>
                  {interventionSummary.map((row) => (
                    <tr key={row.level}>
                      <td>{LEVEL_LABELS[row.level]}</td>
                      <td className="num">{row.shown}</td>
                      <td className="num">{row.accepted}</td>
                      <td className="num">{row.bypassed}</td>
                      <td className="num">{row.pending}</td>
                      <td className="num">
                        {/* A dash, not 0 of 0: no breaks taken is an absence of
                          evidence about breaks, not evidence they fail. */}
                        {row.breaks > 0
                          ? `${row.breaks - row.brokenEarly} of ${row.breaks}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}
        <CoveragePanel coverage={coverage} />
        <TuningPanel tuning={tuning} />
        <DetectionLogPanel log={log} />
      </details>
    </main>
  );
}
