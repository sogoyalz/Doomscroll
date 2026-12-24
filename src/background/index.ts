import { validateReview } from '@shared/review.js';
// Service worker — message router and scheduled maintenance.
//
// Never touches the page. Owns every write to tracked HISTORY, so concurrent
// tabs cannot race each other over it: content scripts only report what they
// saw and this decides what to keep.
//
// Extraction counters are reported by content scripts and folded in here, on
// the same queue as history, so two tabs cannot drop a sample by writing the
// shared key at the same time.
//
// MV3 service workers are killed after ~30s idle, so nothing may be held in
// module scope across events. Anything periodic runs off chrome.alarms, which
// survives the worker being torn down and restarted.

import {
  clearAllData,
  putReelEvents,
  getAllReelEvents,
  getReelEvent,
  getDailyAggregates,
  getDetectionLog,
  getInterventionLog,
  getRecentSessions,
  getSessionEvents,
  pruneOldData,
  recordReelViewOnce,
} from './db.js';
import {
  AGGREGATE_ALARM,
  backfillMissingAggregates,
  flushDirtyDays,
  recomputeAllDays,
  recomputeDay,
  restoreAggregateAlarm,
  scheduleAggregateFlush,
  stageDirtyDays,
} from './aggregator.js';
import { fuseText } from '@shared/fusion.js';
import { validSample, type MediaSample } from '@shared/media.js';
import { CANCELLED, cancelInference, recognizeMedia } from './model.js';
import { auditView } from './audit.js';
import { failureOf, PIPELINE_HEALTH_KEY, recordPipeline } from '@shared/pipeline-health.js';
import { compatible, BUILD, REFRESH, MODEL_REVISION } from '@shared/runtime.js';
import { LEXICON_VERSION } from '@shared/lexicon.js';
import { TAXONOMY_VERSION } from '@shared/taxonomy.js';
import { classifyReel } from './classify.js';
import { runDetection } from './detect.js';
import { beginBreak, endBreak, endReminder, maybeIntervene, recordOutcome, settleInterventions } from './intervene.js';
import { reclassifyIfLexiconChanged, RECLASSIFY_PROGRESS_KEY } from './reclassify.js';
import { getSettings, initializeSettings, readPruneSettings, readSettings, RETENTION_PENDING_KEY, SETTINGS_KEY, trackingUndecided, updateSettings } from '@shared/settings.js';
import { DATA_NOTICE_KEY, DATA_NOTICE_SETTINGS, readDataNotice } from '@shared/data-notice.js';
import { noteStorageFailure, noteStorageWorking, STORAGE_RECOVERY_KEY } from '@shared/storage-health.js';
import { recordExtraction } from '@shared/health.js';
import { detectionLogToCSV, interventionLogToCSV, reelEventsToCSV } from '@shared/csv.js';
import { buildTuningReport } from '@shared/tuning.js';
import { authorBreakdown, summarizeSession } from '@shared/insights.js';
import { localDateKey, startOfLocalDayBefore } from '@shared/time.js';
import type { ExtensionMessage, MessageResponses } from '@shared/messages.js';
import { createSerialQueue } from '@shared/serial.js';
import { MEASUREMENT_VERSION } from '@shared/measurement.js';
import { minimizeEvent, PSEUDONYM_KEY } from './minimize.js';
import { analyze, coverageReport, describeEvent, minimalAnalysis } from '@shared/analysis.js';
import type { CaptureAudit, ClassificationResult, NewReelEvent, ReelEvent, UserSettings } from '@shared/types.js';
import type { ReelAnalysis } from '@shared/analysis.js';
import { currentSessionId, SESSION_KEY } from './session.js';
import {
  clearPendingViews,
  UNASSIGNED_SESSION_ID,
  forgetPendingView,
  clampNewReelEvent,
  isNewReelEvent,
  readPendingRecords,
  readPendingViews,
  scrubPendingViews,
  DISCARD_VIEWS_BEFORE_KEY,
  PENDING_VIEW_PREFIX,
} from '@shared/pending-views.js';

import { checkReelCount, endCountReminder, resetReelCount, respondToCount } from './count-reminder.js';
import { endDay, respondToDay } from './daily-limit.js';
import { endTimeReminder, tickBudget, respondToTimer } from './time-reminder.js';
import { COUNT_REMINDER_KEY } from '@shared/count-reminder.js';
import { DAILY_LIMIT_KEY } from '@shared/daily-limit.js';
import { isPageState, LIMIT_TRACE_KEY, newLimitTrace, updateLimitTrace } from '@shared/limit-trace.js';
import { TIME_REMINDER_KEY } from '@shared/time-reminder.js';
import { NOTIFICATION_HEALTH_KEY, PAGE_ENDINGS, TEST_NOTICE_ENDED_KEY, TEST_NOTICE_KEY } from '@shared/notification-health.js';

import { createMediaSchedule, MAX_MEDIA_JOBS } from './media-schedule.js';
import { RepetitionWindow } from '@shared/repetition.js';
import { diagnosticTarget, listenForDiagnostic, showDiagnostic, stopDiagnostic } from './diagnostic.js';
import { CONTACT_KEY } from './coordination.js';
import {
  CLEARING_KEY, discardCutoff, isMarked, LAST_PRUNE_KEY, mark, pruneAlarm, REBUILD_KEY, unmark,
} from './maintenance.js';
import { createHistoryQueue } from './history-queue.js';

const { enqueue: serializeHistory, yieldToCaptures } = createHistoryQueue();
const serializeDeliveryAlarm = createSerialQueue();
let settingsInitialization: { updated: boolean; previousVersion?: string } | null = null;

async function ensureSettingsInitialized(): Promise<void> {
  const pending = settingsInitialization;
  if (!pending) return;
  await initializeSettings(pending.updated, pending.previousVersion);
  if (settingsInitialization === pending) settingsInitialization = null;
}
const serializeCapture = createSerialQueue();
const serializeTimer = createSerialQueue();

/** All limits share one dialog; the id says which one it was. */
async function endLimitReminder(...args: Parameters<typeof endTimeReminder>): Promise<boolean> {
  return (await endTimeReminder(...args)) || (await endCountReminder(...args)) || endDay(...args);
}
listenForDiagnostic();
let mediaInFlight = 0;
const mediaSchedule = createMediaSchedule();
const repetition = new RepetitionWindow();

const PRUNE_ALARM = 'doomscroll:prune';
const DELIVERY_ALARM = 'doomscroll:delivery';

const STATS_RANGE_DAYS: Record<'today' | '7d' | '30d', number> = {
  today: 0,
  '7d': 6,
  '30d': 29,
};

// Input checks for message payloads. Only this extension's pages and its
// content script on Instagram reach the handlers (see the router below), so
// these guard against bugs and a compromised page context rather than against
// arbitrary senders. Each handler that takes input checks it here; a handler
// that cannot use its input throws, which the router reports as ok: false.

/** The analysis saved with a new view, from the full text it arrived with. */
function analysisToStore(
  payload: NewReelEvent,
  classification: ClassificationResult | null,
  minimal: boolean,
): ReelAnalysis {
  const analysis = describeEvent({
    ...payload,
    category: classification?.category ?? null,
    categoryConfidence: classification?.confidence ?? null,
    classificationDetails: classification?.details,
    subtags: [],
  });
  return minimal ? minimalAnalysis(analysis) : analysis;
}

/** A non-empty string of at most `max` characters. */
function boundedId(value: unknown, max = 128): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) {
    throw new Error('Invalid id');
  }
  return value;
}

/**
 * A positive whole number up to `max`; requests for more are capped. Omitted
 * means the default, as it always has: only a value that is present and
 * unusable is refused.
 */
function listLimit(value: unknown, max = 1000, fallback = Math.min(200, max)): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new Error('Invalid limit');
  }
  return Math.min(value, max);
}

const CAPTION_OUTCOMES = new Set(['complete', 'truncated', 'missing', 'error']);
/** The audio selectors the extractor reports; anything else is not a channel name. */
const AUDIO_CHANNELS = new Set(['href-reels-audio', 'href-audio', 'href-music', 'icon']);

/**
 * Handlers receive the sender as well as the payload.
 *
 * Only the intervention path uses it, and only for the tab id: an overlay has
 * to be delivered to the tab the reel was reported from, and trusting a tab id
 * carried in the payload would let any sender aim an interruption at any tab.
 */
type HandlerMap = {
  [M in ExtensionMessage as M['type']]?: (
    payload: M['payload'],
    sender: chrome.runtime.MessageSender,
    receivedAt: number,
    media?: MediaSample,
    dropped?: boolean,
    stage?: 'first' | 'refine',
  ) => Promise<MessageResponses[M['type']]>;
};

/** A view that ended seconds ago in an Instagram tab, so a reminder there still makes sense. */
function freshInTab(view: NewReelEvent, sender: chrome.runtime.MessageSender): boolean {
  return sender.tab?.id !== undefined &&
    sender.url?.startsWith('https://www.instagram.com/') === true &&
    view.endedAt <= Date.now() && Date.now() - view.endedAt < 10_000;
}

/**
 * Pattern checks for a view that is already saved. Must not be able to fail
 * the write: the reel is recorded either way, and that is what the message
 * promises. A thrown error would otherwise be swallowed by the content
 * script's catch and lose the view entirely.
 */
async function detectAndRemind(
  view: NewReelEvent, settings: UserSettings, sender: chrome.runtime.MessageSender, inserted: boolean, expired: boolean,
): Promise<void> {
  try {
    // Production repetition prompts need only the live wording window.
    // Exclude the experimental detector and its history queries from this bundle.
    if (!__DOOMSCROLL_MODEL__ && !settings.repetitionEnabled) return;
    const detection = __DOOMSCROLL_MODEL__
      ? await runDetection(view.sessionId, settings, Date.now(), inserted)
      : { detected: false, streak: 0, windowCount: 0, recentCount: 0, category: null, share: 0, ratio: 0 };

    // Interrupting is a separate decision with its own thresholds and
    // cooldowns, and it no-ops unless the user has switched it on.
    if (freshInTab(view, sender) && view.audit?.state !== 'partial' && !expired &&
        (!view.contentBuild || compatible(view.contentBuild))) {
      await serializeTimer(async () => {
        if (!freshInTab(view, sender)) return;
        const immediate = inserted && settings.repetitionEnabled &&
          settings.remindersPausedUntil <= Date.now() && settings.collectionMode === 'standard' &&
          !!sender.documentId && Date.now() - view.endedAt < 10_000 &&
          repetition.observe(view, sender.documentId, settings.sessionGapThresholdMs).eligible;
        await maybeIntervene(detection, settings, view.sessionId, sender.tab?.id,
          Date.now(), sender.documentId, immediate);
      });
    }
  } catch (err) {
    console.error('Doomscroll: detection failed for a recorded reel', err);
  }
}

/**
 * Replaces the first labels of a saved view with the full analysis. Only label
 * fields change: a correction, the session and the timing stay as they are.
 * Call under the history queue. Null when the view is gone.
 */
async function refineSaved(
  payload: NewReelEvent, input: NewReelEvent, classification: ClassificationResult | null,
  audit: (analysis: ReelAnalysis) => CaptureAudit,
): Promise<ReelEvent | null> {
  const saved = await getReelEvent(payload.id);
  if (!saved || saved.minimized) return null;
  const analysis = analysisToStore(input, classification, false);
  const refined: ReelEvent = {
    ...saved,
    ...(payload.mediaReport && { mediaReport: payload.mediaReport }),
    classificationDetails: classification?.details,
    analysis,
    audit: audit(analysis),
    category: classification?.category ?? null,
    categoryConfidence: classification?.confidence ?? null,
    subtags: classification?.subtags ?? [],
  };
  // Marked first: a worker stopped in between leaves an extra rebuild, not stale totals.
  await stageDirtyDays(saved.captureDays ?? [localDateKey(saved.startedAt)]);
  await putReelEvents([refined]);
  await scheduleAggregateFlush();
  return refined;
}

const handlers: HandlerMap = {
  async CHECK_BUILD({ build }) {
    return { build: BUILD, compatible: compatible(build), classifier: LEXICON_VERSION,
      taxonomy: TAXONOMY_VERSION, revision: __DOOMSCROLL_MODEL__ ? MODEL_REVISION : '' };
  },
  async TIME_TICK({ start, end }, sender, receivedAt) {
    if (sender.tab?.id === undefined || !sender.url?.startsWith('https://www.instagram.com/')) return false;
    await tickBudget(sender.tab.id, start, end, receivedAt, sender.documentId);
    return true;
  },
  async TIMER_STATE({ state }, _sender, receivedAt) {
    if (!isPageState(state)) throw new Error('Invalid timer state');
    await updateLimitTrace((trace) => ({ ...trace, page: { state, at: receivedAt } }));
    return true;
  },
  async TIME_RESPONSE({ id, action }) {
    if (action !== 'snooze' && action !== 'break' && action !== 'dismiss') throw new Error('Invalid action');
    return (await respondToTimer(boundedId(id), action)) || (await respondToCount(id, action)) ||
      respondToDay(id, action, await getSettings());
  },
  async REMINDER_ENDED({ kind, id, state, reason }) {
    if (state !== 'expired' && state !== 'cancelled') throw new Error('Invalid ending');
    if (!PAGE_ENDINGS[state].has(reason)) throw new Error('Invalid reason');
    if (kind === 'pattern') await endReminder(boundedId(id), state, reason);
    else if (kind === 'time') await endLimitReminder(boundedId(id), state, reason);
    else throw new Error('Invalid reminder');
    return { ok: true };
  },
  async GET_SESSION_ID({ startedAt, endedAt }) {
    if (
      !Number.isFinite(startedAt) ||
      !Number.isFinite(endedAt) ||
      startedAt < 0 ||
      endedAt < startedAt
    ) {
      throw new Error('Invalid session timestamps');
    }
    return { id: await currentSessionId(endedAt, undefined, startedAt) };
  },
  /**
   * `stage` splits the experimental build's work in two (see the dispatcher):
   * `first` saves the view with the rules, `refine` updates that saved view
   * once image, sound and the model have been read. Without it, both happen
   * before the view is saved.
   */
  async REEL_VIEW_LOGGED(payload, sender, _receivedAt, media, dropped, stage) {
    if (!isNewReelEvent(payload)) throw new Error('Invalid reel event');
    // A view recorded just before an update waits for its settings; it is not a refusal.
    if (await trackingUndecided()) throw new Error('Settings are not ready');
    // Recorded before an update that asks about new data: kept until the answer, or 24 hours.
    if ((await readDataNotice())?.wasTracking) throw new Error('Waiting for the data notice');
    const settings = await readSettings();
    const canSave = async () => {
      const cutoff = await discardCutoff(Date.now());
      return cutoff === undefined || payload.startedAt > cutoff;
    };
    if (!settings.trackingEnabled || !(await canSave())) {
      await forgetPendingView(payload.id);
      return { queued: false };
    }
    const saved = await getReelEvent(payload.id);
    // Deleted, or minimal mode chosen, while it waited: there is nothing to improve.
    if (stage === 'refine' && (!saved || saved.minimized || settings.collectionMode !== 'standard')) return { queued: false };
    const previous = stage === 'refine' ? undefined : saved;
    // Never persist arbitrary message fields or diagnostic data.
    payload = clampNewReelEvent(payload);
    const inspector = settings.collectionMode === 'standard' && !payload.minimized && sender.tab && !previous && stage !== 'first'
      ? diagnosticTarget(payload.startedAt) : undefined;
    let ocr = '', speech = '';
    const recovered = !sender.url;
    const delivery = recovered ? 'recovery' : sender.url?.startsWith('https://www.instagram.com/') ? 'live' : 'extension';
    const incompatibleRecovery = recovered && !!payload.contentBuild && !compatible(payload.contentBuild);
    const workStarted = Date.now();
    const queueMs = Math.max(0, workStarted - _receivedAt);
    const expired = queueMs > 60000;
    let mediaState = !settings.mediaAnalysis || payload.minimized ? 'off'
      : recovered ? 'lost-on-recovery' : expired ? 'queue-timeout' : dropped ? 'queue-full' : !media ? 'no-sample' : 'invalid';
    if (stage === 'first') mediaState = 'pending';
    let input = payload;
    let cancelled = false;
    if (__DOOMSCROLL_MODEL__ && stage !== 'first' && !previous && !payload.minimized && settings.collectionMode === 'standard' && settings.mediaAnalysis && !expired && validSample(media)) {
      const text = payload;
      mediaState = mediaSchedule.skip({
        watchMs: payload.watchDurationMs, waitedMs: queueMs, now: workStarted, analysis: () => analyze(text),
      }) ?? 'sampled';
    }
    if (__DOOMSCROLL_MODEL__ && mediaState === 'sampled' && media) {
      const extra = await recognizeMedia(media).catch((err) => {
        cancelled = err instanceof Error && err.message === CANCELLED;
        const failure = err instanceof Error && err.message === 'Model timeout' ? 'timeout' as const : 'failed' as const;
        return { report: { ocr: media.frame ? failure : 'unavailable' as const,
          speech: media.audio === 'sampled' ? failure : media.audio }, ocr: '', speech: '' };
      });
      if (cancelled) mediaState = 'cancelled';
      else mediaSchedule.finished(extra.report, Date.now());
      if (inspector) { ocr = extra.ocr; speech = extra.speech; }
      const { screenText, sources } = fuseText(payload, extra.ocr, extra.speech);
      payload = { ...payload, mediaReport: { ...extra.report, sources } };
      input = { ...payload, screenText };
    }
    let reason = 'Local keyword rules';
    let candidate: ClassificationResult | null | undefined;
    let normalized = '';
    const report: import('@shared/media.js').MediaReport = payload.mediaReport ?? { ocr: 'unavailable', speech: 'unavailable' };
    const classification = previous || incompatibleRecovery ? null : await classifyReel(input, expired || cancelled || stage === 'first' ? 'local-rules' : settings.classificationMode, report,
      (why, model) => { reason = why; candidate = model; },
      inspector ? value => { normalized = value; } : undefined);
    if (incompatibleRecovery) {
      reason = 'Incompatible pending build. Saved timing only.';
      input = payload = { ...payload, captionText: null, screenText: null, audioName: null, authorHandle: null,
        hashtags: [], reelShortcode: 'unknown|', captionCompleteness: 'missing', minimized: true };
      mediaState = 'stale-build';
    }
    if (stage === 'first') reason = 'Saved with rules. The model has not read it yet.';
    if (expired && settings.classificationMode === 'local-ml') {
      report.semantic = 'timeout';
      reason = 'Queue deadline passed. Used rules.';
    }
    // Keep derived labels and channel status only. Recognized words stay in memory.
    if (classification && payload.mediaReport) classification.subtags = [];
    if (!expired && report.semantic === 'timeout') reason = 'Semantic deadline passed. Used local rules.';
    if (report.semantic === 'fallback') reason = 'Semantic input unsupported or inference failed. Used local rules.';

    // Pause and deletion can complete while inference is running. Check again
    // under the writer lock before assigning a session or committing history.
    return serializeHistory(async () => {
      const settings = await readSettings();
      if (!settings.trackingEnabled || !(await canSave())) {
        await forgetPendingView(payload.id);
        return { queued: false };
      }
      if (stage === 'refine') {
        const refined = await refineSaved(payload, input, classification, (analysis) =>
          auditView(input, analysis, classification?.category ?? null, candidate, delivery, mediaState, report.semantic, reason,
            { queueMs, processMs: Math.max(0, Date.now() - workStarted) }));
        if (!refined) return { queued: false };
        payload = refined;
        await recordPipeline({ queueMs, processMs: refined.audit?.processMs ?? 0, now: Date.now(),
          failure: refined.audit ? failureOf(refined.audit, payload.mediaReport) : null });
        if (inspector && refined.analysis) {
          showDiagnostic(inspector, payload, input, refined.analysis, classification,
            settings.mediaAnalysis ? ocr : '', settings.mediaAnalysis ? speech : '', Date.now() - _receivedAt, refined.audit?.reason ?? reason, candidate, normalized);
        }
        await detectAndRemind(payload, settings, sender, true, expired);
        return { queued: true };
      }
      if (previous) payload = previous;
      else payload = { ...payload, measurementVersion: MEASUREMENT_VERSION };
      if (!previous && payload.sessionId === UNASSIGNED_SESSION_ID) {
        payload = { ...payload, sessionId: await currentSessionId(
          payload.endedAt, settings.sessionGapThresholdMs, payload.startedAt,
        ) };
      }
      let inserted: boolean;
      const undoDirty = await stageDirtyDays(new Set([
        payload.calendar?.startDay ?? localDateKey(payload.startedAt),
        ...Object.keys(payload.calendar?.watchMsByDay ?? {}),
      ]));
      try {
        // Classified above on the full text; in minimal mode only the
        // derived fields are persisted (see minimize.ts).
        const toStore = !previous && settings.collectionMode === 'minimal' ? await minimizeEvent(payload) : payload;
        const minimal = !previous && (settings.collectionMode === 'minimal' || !!payload.minimized);
        const analysis = previous ? undefined : analysisToStore(input, classification, minimal);
        if (analysis) {
          toStore.audit = auditView(input, analysis, classification?.category ?? null,
            candidate, delivery, mediaState, report.semantic, reason,
            { queueMs, processMs: Math.max(0, Date.now() - workStarted) });
          reason = toStore.audit.reason;
        }
        const stored = await recordReelViewOnce(
          toStore,
          minimal && classification ? { ...classification, subtags: [] } : classification,
          // Analysed once, here, so dashboards read it instead of re-scoring
          // every stored reel. In minimal mode the text is gone after this
          // write, so this is the only moment its reasons exist at all.
          analysis,
        );
        inserted = stored.inserted;
        const audit = toStore.audit;
        if (inserted && audit && stage !== 'first') {
          await recordPipeline({ queueMs, processMs: audit.processMs ?? 0, now: Date.now(),
            failure: failureOf(audit, payload.mediaReport) });
        }
        if (inserted && !minimal && inspector && analysis) {
          showDiagnostic(inspector, payload, input, analysis, classification,
            settings.mediaAnalysis ? ocr : '', settings.mediaAnalysis ? speech : '', Date.now()-_receivedAt, reason, candidate, normalized);
        }
      } catch (err) {
        await undoDirty().catch(() => undefined);
        await noteStorageFailure(err);
        throw err;
      }
      await noteStorageWorking();

      await scheduleAggregateFlush();
      await forgetPendingView(payload.id);
      // A previous worker may have saved this view and stopped before marking
      // its day dirty. Retry bookkeeping, while keeping analysis once per view.
      // A recovery alarm can win the race with live delivery. A recent live
      // duplicate still gets a chance to interrupt; persisted cooldowns prevent
      // repeated prompts. Historical recovery never interrupts unrelated tabs.
      const isFreshTabDelivery = () => freshInTab(payload, sender);
      // The person's own Reel limit: only the number of saved views matters, so
      // it runs before, and apart from, anything that depends on labels.
      const limitTab = sender.tab?.id;
      if ((settings.reelReminderCount || settings.dailyReels || settings.dailyMinutes) && limitTab !== undefined && sender.url?.startsWith('https://www.instagram.com/')) {
        await serializeTimer(() => checkReelCount(payload, limitTab, sender.documentId)).catch((err) =>
          console.error('Doomscroll: Reel limit check failed', err));
      }
      // Reminders about content wait for the final labels.
      if (stage === 'first') return { queued: true, refine: inserted };
      if (!inserted && !isFreshTabDelivery()) return { queued: true };
      await detectAndRemind(payload, settings, sender, inserted, expired);
      return { queued: true };
    // Admit only recent live writes during cleanup. Recovered and historical
    // rows must never be inserted behind an advancing retention cursor.
    }, delivery === 'live' && payload.startedAt >= startOfLocalDayBefore(Date.now(), 1));
  },

  async EXTRACTION_OBSERVED(payload) {
    const bridge = payload?.bridgeStatus;
    if (
      typeof payload?.hasAuthor !== 'boolean' ||
      typeof payload?.hasText !== 'boolean' ||
      typeof payload?.hasAudio !== 'boolean' ||
      typeof payload?.fromFiber !== 'boolean' ||
      // An enum, not free text: the value becomes a key in stored health, so
      // an arbitrary string would put page text into storage and let the
      // object grow without bound.
      (payload.audioChannel != null && !AUDIO_CHANNELS.has(payload.audioChannel)) ||
      (payload.caption !== undefined && !CAPTION_OUTCOMES.has(payload.caption)) ||
      (payload.readError !== undefined && typeof payload.readError !== 'boolean') ||
      (bridge !== 'ok' &&
        bridge !== 'no-fiber' &&
        bridge !== 'no-code' &&
        bridge !== 'absent') ||
      typeof payload.now !== 'number' ||
      !Number.isFinite(payload.now) || (payload.startedAt !== undefined &&
        (!Number.isFinite(payload.startedAt) || payload.startedAt > payload.now))
    ) {
      throw new Error('Invalid extraction sample');
    }
    const cutoff = await discardCutoff(Date.now());
    if ((await getSettings()).trackingEnabled && (cutoff === undefined || (payload.startedAt !== undefined && payload.startedAt > cutoff))) {
      await recordExtraction(payload);
    }
    return { ok: true as const };
  },

  async GET_STATS({ range }) {
    if (!Object.hasOwn(STATS_RANGE_DAYS, range)) throw new Error('Invalid range');
    const now = Date.now();
    const { sessionGapThresholdMs } = await getSettings();

    // Today's aggregate is only materialized on the debounced alarm, so
    // recompute it here — the dashboard should never show stale numbers for
    // a session the user is still in the middle of.
    const today = localDateKey(now);
    await recomputeDay(today, sessionGapThresholdMs);

    const from = localDateKey(startOfLocalDayBefore(now, STATS_RANGE_DAYS[range]));
    return getDailyAggregates(from, today);
  },

  async GET_SETTINGS() {
    return readSettings();
  },

  // Replies with what was stored, not with an acknowledgement. Every numeric
  // setting is clamped on the way in, so a patch and the result of applying it
  // are different objects whenever the caller sent something out of range —
  // and the page that sent it has no other way to learn the difference.
  async UPDATE_SETTINGS(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('Invalid settings patch');
    }
    await ensureSettingsInitialized();
    if (payload.trackingEnabled && (await readDataNotice())) throw new Error('Answer the notice in Settings first');
    const before = await readSettings();
    // Never supersede a committed shorter policy while its cleanup is pending.
    if (payload.retentionDays !== undefined) await finishRetentionChange();
    const unfinishedRebuild = await isMarked(REBUILD_KEY);
    // Marked before the new gap is stored, so no worker can stop in between unnoticed.
    if (payload.sessionGapThresholdMs !== undefined) await mark(REBUILD_KEY);
    const after = await updateSettings(payload);
    if (!after.trackingEnabled || after.collectionMode !== 'standard' ||
      before.mediaAnalysis !== after.mediaAnalysis || before.classificationMode !== after.classificationMode) stopDiagnostic();
    if (__DOOMSCROLL_MODEL__) {
      if (!after.trackingEnabled || after.collectionMode !== 'standard' || !after.mediaAnalysis || after.classificationMode !== 'local-ml') cancelInference();
      // Switching it on again is a request to try again.
      if (!before.mediaAnalysis && after.mediaAnalysis) mediaSchedule.reset();
    }
    if (!after.trackingEnabled || !after.repetitionEnabled || after.collectionMode === 'minimal' ||
        after.remindersPausedUntil !== before.remindersPausedUntil) repetition.clear();
    if (!after.trackingEnabled || after.timeReminderMinutes !== before.timeReminderMinutes) {
      await serializeTimer(() => chrome.storage.local.remove(TIME_REMINDER_KEY));
    }
    // Also when tracking starts again: views saved before the pause do not count.
    if (after.trackingEnabled !== before.trackingEnabled || after.reelReminderCount !== before.reelReminderCount) {
      await serializeTimer(() => resetReelCount(after.trackingEnabled ? after.reelReminderCount : 0));
    }
    if (after.trackingEnabled !== before.trackingEnabled || after.reelReminderCount !== before.reelReminderCount ||
        after.timeReminderMinutes !== before.timeReminderMinutes || after.dailyMinutes !== before.dailyMinutes ||
        after.dailyReels !== before.dailyReels) {
      await serializeTimer(() => updateLimitTrace(() => newLimitTrace(Date.now())));
    }
    if (!after.trackingEnabled) {
      await chrome.storage.local.set({ [DISCARD_VIEWS_BEFORE_KEY]: Date.now() });
      await clearPendingViews();
    }

    // Shortening retention takes effect now, not at the next daily prune.
    if (after.retentionDays < before.retentionDays) {
      await flushDirtyDays(after.sessionGapThresholdMs);
      await deleteOldHistory(after.retentionDays);
    }

    // The session gap is not only a query parameter: it is baked into every
    // stored aggregate's longestBingeMs when the day is rolled up. Nothing
    // used to react to it changing, and only today is recomputed on demand,
    // so the dashboard showed today under the new rule and every past day
    // under the old one.
    //
    // Compared before-to-after rather than against the patch, because the
    // patch is clamped on the way in: re-sending an out-of-range value stores
    // the same number twice and must not rebuild twice.
    if (after.sessionGapThresholdMs !== before.sessionGapThresholdMs) {
      // Keep this inside the history queue so a later delete or write cannot
      // race a rebuild based on an older snapshot.
      await rebuildDays(after.sessionGapThresholdMs).catch((err: unknown) => {
        // The mark stays, so the next worker tries again.
        console.error('Doomscroll: rebuilding aggregates after a gap change failed', err);
      });
    } else if (payload.sessionGapThresholdMs !== undefined && !unfinishedRebuild) {
      await unmark(REBUILD_KEY);
    }

    return after;
  },

  async GET_DETECTION_LOG({ limit }) {
    return getDetectionLog(listLimit(limit));
  },

  async GET_INTERVENTION_LOG({ limit }) {
    // Close reminders left open by a closed tab or a stopped worker first, so
    // the log and the Reminder status panel never show a stale "showing".
    await settleInterventions().catch(() => undefined);
    return getInterventionLog(listLimit(limit));
  },

  async INTERVENTION_DISMISSED({ id, userAction }) {
    if (userAction !== 'accepted' && userAction !== 'bypassed') throw new Error('Invalid action');
    await recordOutcome(boundedId(id), userAction);
    return { ok: true };
  },

  async START_BREAK({ id }) {
    return beginBreak(boundedId(id));
  },

  async END_BREAK({ early }) {
    if (typeof early !== 'boolean') throw new Error('Invalid break end');
    await endBreak(early);
    return { ok: true };
  },

  async GET_TUNING_REPORT({ limit }) {
    return buildTuningReport(await getAllReelEvents(), listLimit(limit, 200));
  },

  async GET_AUTHOR_STATS({ limit }) {
    return authorBreakdown(await getAllReelEvents(), listLimit(limit, 200));
  },

  async GET_HISTORY_REPORTS({ tuningLimit, authorLimit }) {
    const events = await getAllReelEvents();
    return {
      tuning: buildTuningReport(events, listLimit(tuningLimit, 200)),
      authors: authorBreakdown(events, listLimit(authorLimit, 200)),
      coverage: coverageReport(events),
    };
  },

  async GET_SESSIONS({ limit }) {
    const sessions = await getRecentSessions(listLimit(limit, 200));
    // Summarised here rather than in the page: the alternative is shipping
    // every reel of every session across the message boundary so the UI can
    // count them itself.
    return Promise.all(
      sessions.map(async (session) =>
        summarizeSession(session, await getSessionEvents(session.id)),
      ),
    );
  },

  async REVIEW_REEL(payload) {
    const event = await getReelEvent(payload?.id);
    if (!event) throw new Error('Reel no longer exists');
    const updated = { ...event, review: validateReview(event, payload) };
    // The correction also counts as reminder evidence for its day. Marked
    // before the write, so a worker stopped in between leaves a harmless
    // extra rebuild rather than totals nobody knows are stale.
    await stageDirtyDays(event.captureDays ?? [localDateKey(event.startedAt)]);
    await putReelEvents([updated]);
    await scheduleAggregateFlush();
    return updated;
  },

  async GET_SESSION_REELS({ sessionId }) {
    return getSessionEvents(boundedId(sessionId, 256));
  },

  // One export per call. Building all three and letting the caller pick meant
  // reading every reel and both logs for a button that wanted one of them, so
  // exporting all three read the whole database three times.
  async EXPORT_DATA({ which }) {
    switch (which) {
      case 'reels':
        return {
          filename: 'doomscroll-reels.csv',
          csv: reelEventsToCSV(await getAllReelEvents()),
        };
      case 'detection':
        return {
          filename: 'doomscroll-detection-log.csv',
          csv: detectionLogToCSV(await getDetectionLog(Infinity)),
        };
      case 'interventions':
        return {
          filename: 'doomscroll-interventions.csv',
          csv: interventionLogToCSV(await getInterventionLog(Infinity)),
        };
      default:
        throw new Error('Invalid export');
    }
  },

  async ANSWER_DATA_NOTICE(payload) {
    if (!payload || !Object.hasOwn(DATA_NOTICE_SETTINGS, payload.choice)) throw new Error('Invalid choice');
    const notice = await readDataNotice();
    // Answered in another tab: an old card must not undo that choice.
    if (!notice) return readSettings();
    await chrome.storage.local.remove(DATA_NOTICE_KEY);
    let settings: UserSettings;
    try {
      settings = await handlers.UPDATE_SETTINGS!(DATA_NOTICE_SETTINGS[payload.choice], {}, Date.now());
    } catch (err) {
      await chrome.storage.local.set({ [DATA_NOTICE_KEY]: notice });
      throw err;
    }
    void retryPendingViews()
      .then(() => relabelHistory(settings.classificationMode))
      .catch((err: unknown) => console.error('Doomscroll: work held for the data notice failed', err));
    return settings;
  },

  async CLEAR_DATA() {
    stopDiagnostic();
    if (__DOOMSCROLL_MODEL__) cancelInference();
    repetition.clear();
    await chrome.storage.local.set({ [CLEARING_KEY]: true, [DISCARD_VIEWS_BEFORE_KEY]: Date.now() });
    await clearPendingViews();
    await serializeTimer(() => chrome.storage.local.remove([TIME_REMINDER_KEY, COUNT_REMINDER_KEY, DAILY_LIMIT_KEY, LIMIT_TRACE_KEY]));
    await chrome.storage.local.remove([
      CONTACT_KEY,
      SESSION_KEY,
      'doomscroll:extractionHealth',
      'doomscroll:storageFailure',
      STORAGE_RECOVERY_KEY,
      RECLASSIFY_PROGRESS_KEY,
      'doomscroll:break',
      'doomscroll:dirtyDays',
      'doomscroll:interventionState',
      'doomscroll:interventionRetryAfter',
      NOTIFICATION_HEALTH_KEY,
      PIPELINE_HEALTH_KEY,
      TEST_NOTICE_KEY,
      TEST_NOTICE_ENDED_KEY,
      // Minimal mode's pseudonym secret. Keeping it would let pseudonyms
      // created after the wipe be matched to exports made before it.
      PSEUDONYM_KEY,
      REBUILD_KEY,
      RETENTION_PENDING_KEY,
    ]);
    await clearAllData();
    await unmark(CLEARING_KEY);
    return { ok: true };
  },
};

chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
  const handler = handlers[message?.type as keyof HandlerMap] as
    | ((payload: unknown, sender: chrome.runtime.MessageSender, receivedAt: number, media?: MediaSample, dropped?: boolean, stage?: 'first' | 'refine') => Promise<unknown>)
    | undefined;

  // Returning false releases the channel, so unknown senders get a prompt
  // failure instead of hanging until the port closes.
  if (typeof handler !== 'function' || !Object.hasOwn(handlers, message?.type)) return false;

  const extensionPage =
    sender.id === chrome.runtime.id &&
    typeof sender.url === 'string' &&
    sender.url.startsWith(chrome.runtime.getURL(''));
  const contentCommands = new Set([
    'CHECK_BUILD',
    'GET_SETTINGS',
    'GET_SESSION_ID',
    'TIME_TICK',
    'TIMER_STATE',
    'TIME_RESPONSE',
    'REEL_VIEW_LOGGED',
    'EXTRACTION_OBSERVED',
    'INTERVENTION_DISMISSED',
    'REMINDER_ENDED',
    'START_BREAK',
    'END_BREAK',
  ]);
  let instagramContent = false;
  try {
    const url = new URL(sender.url ?? '');
    // Chrome retains the original document URL across same-document navigation.
    // Only the top frame can use its tab's current location.
    const current = sender.frameId === 0 && sender.tab?.url ? new URL(sender.tab.url) : url;
    instagramContent =
      sender.id === chrome.runtime.id &&
      sender.tab?.id !== undefined &&
      url.origin === 'https://www.instagram.com' &&
      current.origin === url.origin &&
      !/^\/(direct|accounts)(\/|$)/.test(current.pathname);
  } catch {
    /* Missing or malformed sender URLs are untrusted. */
  }
  if (!extensionPage && !(instagramContent && contentCommands.has(message.type))) {
    sendResponse({ ok: false, error: 'Unauthorized message sender' });
    return false;
  }

  if (instagramContent && message.type === 'REEL_VIEW_LOGGED' && !compatible(message.payload?.contentBuild)) {
    sendResponse({ ok: false, error: REFRESH });
    return false;
  }
  // Settings reads cannot mutate history and should remain responsive during
  // exports/rebuilds. GET_STATS does write aggregates, so stays serialized.
  const receivedAt = Date.now();
  // Bound large frame/PCM closures. Excess views still enter ordinary text tracking.
  const media = message.type === 'REEL_VIEW_LOGGED' && instagramContent && mediaInFlight < MAX_MEDIA_JOBS ? message.media : undefined;
  if (media) mediaInFlight++;
  const command = message.type;
  const payload = message.payload;
  const dropped = message.type === 'REEL_VIEW_LOGGED' && instagramContent && !!message.media && !media;
  const run = (stage?: 'first' | 'refine') => handler(payload, sender, receivedAt, media, dropped, stage);
  /**
   * The model, image and sound take seconds and run one view at a time. With
   * them on, a view is saved with the rules at once and improved afterwards,
   * so a slow analysis delays labels, never the record of the view.
   */
  const saveView = async () => {
    const release = () => { if (media) mediaInFlight--; };
    let improving = false;
    try {
      const settings = __DOOMSCROLL_MODEL__ && instagramContent ? await readSettings() : null;
      if (settings?.classificationMode !== 'local-ml' || settings.collectionMode !== 'standard' || (message.payload as Partial<NewReelEvent> | undefined)?.minimized)
        return await serializeCapture(() => run());
      const { queued, refine } = await run('first') as MessageResponses['REEL_VIEW_LOGGED'];
      if (refine) {
        improving = true;
        void serializeCapture(() => run('refine')).catch((err: unknown) => {
          console.error('Doomscroll: a saved view keeps its first labels', err);
        }).finally(release);
      }
      return { queued };
    } finally {
      if (!improving) release();
    }
  };
  let request;
  if (message.type === 'REEL_VIEW_LOGGED') request = saveView();
  else if (message.type === 'TIME_TICK' || message.type === 'TIMER_STATE') request = serializeTimer(() => run());
  else if (message.type === 'TIME_RESPONSE') request = serializeHistory(() => serializeTimer(() => run()));
  else if (['CHECK_BUILD', 'GET_SETTINGS'].includes(message.type))
    request = Promise.resolve().then(() => run());
  else if (['GET_AUTHOR_STATS', 'GET_TUNING_REPORT', 'GET_HISTORY_REPORTS', 'EXPORT_DATA'].includes(message.type))
    // A report requested during pruning must not see a partially pruned snapshot.
    request = Promise.resolve(activePrune).then(() => run());
  else request = serializeHistory(() => run(), message.type === 'EXTRACTION_OBSERVED');
  request
    .then((result) => sendResponse({ ok: true, data: result }))
    .catch((err: unknown) => {
      console.error(`Doomscroll: ${command} failed`, err);
      sendResponse({ ok: false, error: String(err) });
    });

  return true; // response is async
});

/** Re-reading history also saves how each label was decided, so it waits for the notice too. */
async function relabelHistory(mode: UserSettings['classificationMode']): Promise<void> {
  if (await readDataNotice()) return;
  await reclassifyIfLexiconChanged(mode, serializeHistory);
}

async function rebuildDays(gapMs: number): Promise<void> {
  await recomputeAllDays(gapMs);
  await unmark(REBUILD_KEY);
}

let activePrune: Promise<number> | undefined;

/** Under the history queue. */
async function deleteOldHistory(retentionDays: number): Promise<void> {
  activePrune = pruneOldData(Date.now(), retentionDays, yieldToCaptures);
  try {
    await activePrune;
    await chrome.storage.local.set({ [LAST_PRUNE_KEY]: Date.now() });
    await unmark(RETENTION_PENDING_KEY);
  } finally {
    activePrune = undefined;
  }
}

async function finishRetentionChange(): Promise<void> {
  if (!(await isMarked(RETENTION_PENDING_KEY))) return;
  const { sessionGapThresholdMs, retentionDays } = await readPruneSettings();
  await flushDirtyDays(sessionGapThresholdMs);
  await deleteOldHistory(retentionDays);
}

/** Completes what a stopped worker had begun. Queued before anything else, so nothing new is deleted with the old. */
async function finishInterrupted(): Promise<void> {
  if (await isMarked(CLEARING_KEY)) await handlers.CLEAR_DATA!({}, {}, Date.now());
  if (await isMarked(REBUILD_KEY)) await rebuildDays((await getSettings()).sessionGapThresholdMs);
  await finishRetentionChange();
}

async function flushPending(): Promise<void> {
  const { sessionGapThresholdMs } = await getSettings();
  await flushDirtyDays(sessionGapThresholdMs);
}

/**
 * How long a text-free (minimal-mode) pending copy is left alone.
 *
 * The page sends the full view and writes the text-free copy at the same
 * moment. A worker that starts up on that message runs recovery first, and
 * without this pause it could save the copy — no text, so no category —
 * before the live message, after which the live one is a duplicate and its
 * classification is discarded. Full copies carry the same content either way
 * and need no pause.
 */
const TEXTLESS_RECOVERY_GRACE_MS = 60_000;

async function retryPendingViews(): Promise<void> {
  const records = await readPendingRecords();
  const awaitingMedia = records.length > 0 && (await readSettings()).mediaAnalysis;
  const now = Date.now();
  for (const { event, queuedAt } of records) {
    // Queued "in the future": the clock was corrected since, so it has waited long enough.
    const waited = now - queuedAt;
    if ((event.minimized || awaitingMedia) && waited >= 0 && waited < TEXTLESS_RECOVERY_GRACE_MS) continue;
    // Recovered views update history and detection, but never interrupt a tab
    // that may now be showing unrelated content.
    try {
      await serializeCapture(() => handlers.REEL_VIEW_LOGGED!(event, {}, Date.now()));
    } catch {
      // Retain this durable copy for the next attempt, but do not let a
      // single failing record starve every later view. Never log its payload.
      console.error('Doomscroll: a pending view could not be saved; will retry');
    }
  }
  await syncDeliveryAlarm();
}

/**
 * Keeps the one-minute delivery retry alarm only while there is pending work
 * (audit DS-MV3-001: it used to wake the worker 1,440 times a day forever).
 *
 * Durability does not depend on the alarm alone: a pending write also fires
 * storage.onChanged (which wakes the worker), and every worker start runs
 * recovery. Checked after each retry and after each queue change, so a view
 * queued while the alarm was being cleared re-creates it.
 */
function syncDeliveryAlarm(): Promise<void> {
  return serializeDeliveryAlarm(async () => {
    const pending = (await readPendingViews()).length > 0;
    const existing = await chrome.alarms.get(DELIVERY_ALARM);
    if (pending && !existing) await chrome.alarms.create(DELIVERY_ALARM, { periodInMinutes: 1 });
    else if (!pending && existing) await chrome.alarms.clear(DELIVERY_ALARM);
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const pendingKeys = Object.keys(changes).filter((key) => key.startsWith(PENDING_VIEW_PREFIX));
  if (pendingKeys.length) {
    void syncDeliveryAlarm().catch(() => undefined);
    // A page that had not yet seen a switch to minimal mode can write a full
    // copy after the scrub below ran. Catch it as it lands.
    const fullCopy = pendingKeys.some((key) => {
      const value = changes[key]?.newValue as { event?: { minimized?: unknown } } | undefined;
      return value?.event !== undefined && value.event.minimized !== true;
    });
    if (fullCopy) {
      void serializeHistory(async () => {
        if ((await readSettings()).collectionMode === 'minimal') await scrubPendingViews();
      }, true)
        .catch(() => undefined);
    }
  }
  // Switching minimal collection on must not leave text in copies that were
  // queued a moment before the switch.
  const settings = changes[SETTINGS_KEY]?.newValue as { collectionMode?: unknown } | undefined;
  if (settings?.collectionMode === 'minimal') {
    void serializeHistory(scrubPendingViews, true).catch(() => undefined);
  }
});

// Restore missing alarms without postponing existing deadlines whenever the
// worker wakes. Browsers may discard alarms across restarts.
async function ensureMaintenanceAlarms(): Promise<void> {
  if (!(await chrome.alarms.get(PRUNE_ALARM))) {
    await chrome.alarms.create(PRUNE_ALARM, await pruneAlarm(Date.now()));
  }
  // The delivery alarm exists only while views are pending.
  await syncDeliveryAlarm();
  await restoreAggregateAlarm().catch(() => undefined);
}
// A worker can start after an extension reload or process eviction without
// runtime.onStartup firing. Recover durable deliveries on every worker start;
// transactional event IDs make overlapping startup/alarm retries safe.
const interrupted = serializeHistory(finishInterrupted).catch((err: unknown) => {
  console.error('Doomscroll: unfinished work could not be completed; will retry', err);
});
// Tests that restart the worker must wait for all database users to finish.
export const startupRecovery = (async () => {
  await interrupted;
  await ensureMaintenanceAlarms();
  await retryPendingViews();
  // Not inside serializeHistory: each chunk takes the lock on its own, so new
  // views are saved between chunks instead of waiting for the whole pass.
  // Reminders a previous worker left mid-delivery, or tabs closed under.
  // Queued with history writes: a delivery that starts while this worker is
  // waking must not have its result overwritten by a stale copy of its row.
  await serializeHistory(() => settleInterventions()).catch(() => undefined);
  const settings = await getSettings();
  await relabelHistory(settings.classificationMode);
})().catch((err: unknown) => {
  console.error('Doomscroll: worker recovery failed', err);
});

// Desktop reminders end here. Chrome reports a close by the person, or by the
// system (a timeout, the notification centre being cleared). Neither says
// the person read it, and neither is reported as more than that. Pattern
// reminder ids start with "notify-"; time reminder ids are the budget's own.
// Registered at top level so a click wakes the worker. The listeners exist
// only while the optional permission is granted.
function onDesktopClosed(id: string, byUser: boolean): void {
  const state = byUser ? 'dismissed' : 'expired';
  const reason = byUser ? null : 'closed-by-system';
  // In the same queues as the page's answers, so a desktop close and a
  // settle pass or delivery cannot interleave their writes to one row.
  const settle = id.startsWith('notify-')
    ? serializeHistory(() =>
        byUser ? recordOutcome(id, 'bypassed') : endReminder(id, 'expired', 'closed-by-system').then(() => undefined))
    : serializeHistory(() => serializeTimer(() => endLimitReminder(id, state, reason)));
  void settle.catch(() => undefined);
}

function onDesktopClicked(id: string): void {
  chrome.runtime.openOptionsPage(() => void chrome.runtime.lastError);
  const settle = id.startsWith('notify-')
    ? serializeHistory(() => recordOutcome(id, 'bypassed', Date.now(), 'opened-dashboard'))
    : serializeHistory(() => serializeTimer(() => endLimitReminder(id, 'dismissed', 'opened-dashboard')));
  void settle.catch(() => undefined);
  chrome.notifications?.clear(id);
}

function listenToDesktopReminders(): void {
  if (!chrome.notifications?.onClosed || chrome.notifications.onClosed.hasListener(onDesktopClosed)) return;
  chrome.notifications.onClosed.addListener(onDesktopClosed);
  chrome.notifications.onClicked.addListener(onDesktopClicked);
}
listenToDesktopReminders();
// Granted after the worker started: chrome.notifications appears then.
chrome.permissions?.onAdded?.addListener(() => listenToDesktopReminders());

chrome.runtime.onInstalled.addListener((details) => {
  // Say something once, on a fresh install only — not on every update. The
  // exception is an update that saves more than before: see below.
  //
  // Nothing is recorded until the person starts tracking, so the options page
  // opens with what would be saved and the button to begin. Installed
  // silently, that would be indistinguishable from broken.
  // Retention became configurable in 1.2 with a 30-day default. A profile that
  // already had history was promised 90 days; keep that until the user changes it.
  if (details.reason === 'install') {
    chrome.runtime.openOptionsPage(() => {
      // Ignored: failing to open a tab is not a reason to abort the install
      // tasks below, and chrome.runtime.lastError must be read or it logs.
      void chrome.runtime.lastError;
    });
  }

  if (details.reason === 'install' || details.reason === 'update') {
    const updated = details.reason === 'update';
    settingsInitialization = { updated, previousVersion: updated ? details.previousVersion : undefined };
  }
  void serializeHistory(async () => {
    await ensureSettingsInitialized();
    // Tracking waits for an answer, so the question must not wait to be found.
    if (details.reason === 'update' && (await readDataNotice())) {
      chrome.runtime.openOptionsPage(() => void chrome.runtime.lastError);
    }
    const { sessionGapThresholdMs, classificationMode } = await getSettings();
    // Rolls up history recorded before aggregation existed.
    await backfillMissingAggregates(sessionGapThresholdMs);
    await flushDirtyDays(sessionGapThresholdMs);
    return { classificationMode };
  }).then(({ classificationMode }) =>
    // Re-labels history if the lexicon moved since the last load, one locked
    // chunk at a time. Joins the startup pass if that one is already running.
    relabelHistory(classificationMode),
  ).catch((err: unknown) => {
    console.error('Doomscroll: install tasks failed', err);
  });
});

// The browser may have closed before a debounced flush fired, leaving days
// marked dirty across restarts.
chrome.runtime.onStartup.addListener(() => {
  void retryPendingViews().then(() => serializeHistory(flushPending)).catch((err: unknown) => {
    console.error('Doomscroll: startup flush failed', err);
  });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === DELIVERY_ALARM) {
    void retryPendingViews().catch((err: unknown) => {
      console.error('Doomscroll: pending views could not be saved', err);
    });
    return;
  }
  if (alarm.name === PRUNE_ALARM) {
    // Flush first: pruning destroys the events an aggregate is derived from,
    // so a day rolled up after its events are gone would read as empty.
    void serializeHistory(async () => {
      await ensureSettingsInitialized();
      const { sessionGapThresholdMs, retentionDays } = await readPruneSettings();
      await finishInterrupted();
      await mark(RETENTION_PENDING_KEY);
      await flushDirtyDays(sessionGapThresholdMs);
      await deleteOldHistory(retentionDays);
    }).catch((err: unknown) => {
      console.error('Doomscroll: prune failed', err);
    });
    return;
  }

  if (alarm.name === AGGREGATE_ALARM) {
    void serializeHistory(flushPending).catch((err: unknown) => {
      console.error('Doomscroll: aggregate flush failed', err);
    });
  }
});
