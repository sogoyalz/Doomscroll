// Content script entry — the only layer that touches instagram.com.
//
// Watches which reel is at the viewport midpoint, times how long it stays
// there, and reports finished views to the service worker. Classification and
// storage happen there; this layer only observes.
//
// This code runs on the page the user is actively scrolling, so every sync is
// coalesced into an animation frame. A full sync walks the DOM and reads
// layout, and running that per scroll event is enough to be felt.

import {
  activeReelContainer,
  bridgeStatus,
  findReelContainers,
  findScrollContainerFor,
  startOnTrackingSurface,
  TRACKING_ATTR,
  isTrackingSurface,
} from './dom.js';
import { samplePlayer } from './media.js';
import { createDwellTracker, type CompletedView } from './dwell-timer.js';
import { clearHudRows, confirmHudDelivery, mountHud, pushHudRow, resetHud, unmountHud } from './hud.js';
import { hideOverlay, isOverlayShowing, syncBreakReminder, showBreakReminder, showOverlay } from './overlay.js';
import { hideNotice, showNotice } from './notice.js';
import {
  noteDelivery,
  readTestNoticeRequest,
  TEST_NOTICE_ENDED_KEY,
  TEST_NOTICE_KEY,
  type DeliveryReason,
} from '@shared/notification-health.js';
import { goTo } from './navigate.js';
import {
  BREAK_DESTINATION,
  BREAK_KEY,
  isBreakState,
  isReelsSurface,
  shouldRemind,
  type BreakState,
} from '@shared/break.js';
import {
  extractReel,
  fillMissingFields,
  isIncomplete,
  isSameReel,
  mergeExtractions,
  snapshotSettled,
  type ExtractedReel,
} from './extractor.js';
import { clampNewReelEvent, DISCARD_VIEWS_BEFORE_KEY, UNASSIGNED_SESSION_ID } from '@shared/pending-views.js';
import { keepPendingView, textlessCopy } from '@shared/pending-views.js';
import { noteStorageFailure } from '@shared/storage-health.js';
import { deliverReelView } from '@shared/deliver-view.js';
import { syncLayoutWarning } from './layout-warning.js';
import { BUILD, REFRESH } from '@shared/runtime.js';

let staleBuild = false;
function warnStale() {
  if (staleBuild) return;
  staleBuild = true;
  document.documentElement.setAttribute(TRACKING_ATTR, 'off');
  trackingEnabled = false;
  discardSample();
  stopObserving();
  const notice = document.createElement('div');
  notice.setAttribute('role', 'alert');
  notice.style.cssText = 'position:fixed;top:8px;left:12px;z-index:2147483647;background:#331c10;color:white;padding:12px;border-radius:8px;font:14px system-ui';
  notice.textContent = REFRESH;
  document.documentElement.append(notice);
}

import { readSettings, SETTINGS_KEY } from '@shared/settings.js';
import { COUNT_REMINDER_KEY, readReelCount } from '@shared/count-reminder.js';
import { DAILY_LIMIT_KEY, readDailyDays } from '@shared/daily-limit.js';
import type { PageState } from '@shared/limit-trace.js';
import { SAMPLE_MS, TIME_REMINDER_KEY, readTimeBudget } from '@shared/time-reminder.js';
import { send } from '@shared/client.js';
import { ACTIVITY_EVENTS, createIdleClock } from './idle.js';
import { readTimeReminder } from './reminder-message.js';
import type { ExtensionMessage } from '@shared/messages.js';
import type { NewReelEvent, UserSettings } from '@shared/types.js';

// Catches feed changes the observers miss (lazy-loaded batches, re-renders
// that do not mutate the observed subtree) and drives the periodic checks
// that are too expensive to run per frame.
const HEARTBEAT_MS = 1000;

/** Backoff between scroll-container scans that came up empty. */
const SCROLL_RESCAN_MS = 5000;

// A zero-height root band at the viewport's vertical centre: an element
// intersects it exactly when it straddles the midpoint, which is how the
// active reel is defined. Used only as a cheap change trigger — the
// authoritative pick is recomputed geometrically, since a zero-height root
// makes intersectionRatio useless for ranking.
const MIDPOINT_ROOT_MARGIN = '-50% 0px -50% 0px';

// Text captured while the reel is on screen. The feed is virtualized, so by
// the time a reel finishes its container may already hold the next one's
// content — reading at completion would attribute the wrong caption.
const snapshots = new WeakMap<HTMLElement, ExtractedReel>();

const tracker = createDwellTracker<HTMLElement>(handleCompletedView);

const observed = new Set<HTMLElement>();
let intersectionObserver: IntersectionObserver | null = null;
let mutationObserver: MutationObserver | null = null;
let mutationRoot: Node | null = null;
let scrollContainer: HTMLElement | null = null;
// Players do not come and go on a scroll frame. Rebuilt when the DOM mutates
// and on the one-second heartbeat, so a scroll frame only measures geometry.
let containerList: HTMLElement[] | null = null;
let lastScrollScanAt = 0;
let syncScheduled = false;
let observing = false;
let unloaded = false;
let trackingEnabled = false;
/**
 * Whether the durable backup copy must be text-free. Starts true (fail closed)
 * and is set from settings with tracking; an unreadable setting keeps it true,
 * which costs only the category of a view whose live delivery also fails.
 */
let minimalCollection = true;
let mediaEnabled = false;
let sample: { target: HTMLElement; finish: ReturnType<typeof samplePlayer> } | undefined;

function discardSample() {
  sample?.finish(true);
  sample = undefined;
}

function syncSample() {
  const target = tracker.currentTarget();
  if (!mediaEnabled || !isReelsSurface(location.pathname) || sample?.target !== target) discardSample();
  if (!mediaEnabled || !target || sample || !isReelsSurface(location.pathname) || !focusedExposure()) return;
  const video = target.querySelector('video');
  if (!video || video.readyState < 2) return;
  const code = target.getAttribute('data-reel-code');
  sample = { target, finish: samplePlayer(video, () =>
    mediaEnabled && focusedExposure() && isReelsSurface(location.pathname) &&
    tracker.currentTarget() === target && target.contains(video) &&
    (!code || target.getAttribute('data-reel-code') === code)) };
}
let limitMinutes = 0;
let timeDialogId: string | null = null;

/**
 * The worker-requested reminder on screen in this tab, until it is answered
 * or ends. Whatever ends it without an answer reports how, so every reminder
 * reaches a terminal state instead of staying "showing" forever.
 */
let activeReminder: { kind: 'pattern' | 'time'; id: string; repetition?: boolean; reels?: boolean; day?: boolean; card?: boolean } | null = null;

function endActiveReminder(state: 'expired' | 'cancelled', reason: DeliveryReason): void {
  const active = activeReminder;
  if (!active) return;
  activeReminder = null;
  void send('REMINDER_ENDED', { kind: active.kind, id: active.id, state, reason }).catch(() => undefined);
}

/** Answered: the answer itself is reported by the caller. */
function answeredReminder(id: string): void {
  if (activeReminder?.id === id) activeReminder = null;
}

/**
 * The test sample on screen in this tab, if any.
 *
 * Tracked separately from activeReminder: a test never blocks a real
 * reminder, but a real reminder replacing it must close its record, and the
 * other tabs showing the same sample must take theirs down once it ends.
 */
let activeTestId: string | null = null;

function endTest(state: 'dismissed' | 'expired' | 'cancelled', reason: DeliveryReason | null): void {
  const id = activeTestId;
  if (!id) return;
  activeTestId = null;
  void noteDelivery({ kind: 'test', at: Date.now(), channel: 'page', state, reason, ref: id });
  // Every tab showed the same sample; one answer ends it everywhere.
  void chrome.storage.local.set({ [TEST_NOTICE_ENDED_KEY]: { id, at: Date.now() } }).catch(() => undefined);
}

/** A real reminder is about to take the screen: the sample goes, recorded as replaced. */
function supersedeTest(): void {
  if (!activeTestId) return;
  hideNotice();
  endTest('cancelled', 'superseded');
}
/** Limit reminders this page has shown. */
const shownLimits = new Set<string>();
let activeSince: number | null = null;
const idle = createIdleClock(Date.now());

function focusedExposure(now: number = Date.now()): boolean {
  return observing && !unloaded && !document.hidden && document.hasFocus() &&
    !idle.isIdle(now) &&
    isTrackingSurface(location.pathname) && !isOverlayShowing() &&
    !(activeBreak && Date.now() < activeBreak.endsAt);
}

let lastSeen: number | null = null;

/**
 * Ends the counted time where the computer went to sleep.
 *
 * A page in front is seen at least once a second by the heartbeat, so a longer
 * silence means nothing was running. Without this the Reel left on screen was
 * credited with the sleep: whichever ran first after waking, a scroll or the
 * heartbeat, saw a clock that had simply moved on. The timer's own samples
 * already refuse such gaps (see syncTimeBudget); this is the same limit.
 */
function noticeSleep(now: number): void {
  const asleepSince = lastSeen;
  lastSeen = now;
  if (asleepSince === null || now - asleepSince <= SAMPLE_MS * 2) return;
  // Already paused for another reason: that earlier moment stands.
  tracker.pause(asleepSince);
  if (focusedExposure(now)) tracker.resume(now);
}

function timerEligible(): boolean {
  return limitMinutes > 0 && focusedExposure() && tracker.currentTarget() !== null;
}

let reportedState: PageState | null = null;

/** Why the clock runs or stands still, for the status page. Sent only when it changes. */
function reportTimerState(now: number): void {
  if (!limitMinutes || !trackingEnabled) {
    reportedState = null;
    return;
  }
  const state: PageState = document.hidden ? 'hidden'
    : !document.hasFocus() ? 'other-window'
    : !isTrackingSurface(location.pathname) ? 'not-reels'
    : activeBreak && now < activeBreak.endsAt ? 'break'
    : isOverlayShowing() ? 'covered'
    : idle.isIdle(now) ? 'idle'
    : timerEligible() ? 'counting' : 'no-reel';
  // A tab opened in the background says nothing about the one being watched.
  if (state === reportedState || (reportedState === null && state === 'hidden')) return;
  reportedState = state;
  void send('TIMER_STATE', { state }).catch(() => undefined);
}

// Flush on blur/hide as well as heartbeat, so short foreground visits count.
// Discard long gaps left by a sleeping device.
function syncTimeBudget(now: number): void {
  const eligible = timerEligible();
  if (activeSince !== null && (!eligible || now - activeSince >= SAMPLE_MS)) {
    const start = activeSince;
    activeSince = null;
    if (now > start && now - start <= SAMPLE_MS * 2 && trackingEnabled && isTrackingSurface(location.pathname)) {
      void send('TIME_TICK', { start, end: now }).catch(() => undefined);
    }
  }
  if (eligible) activeSince ??= now;
  reportTimerState(now);
}


/**
 * Coalesces sync requests into one per frame.
 *
 * Scroll and mutation events both fire far faster than the DOM can
 * meaningfully change, and a sync reads layout — doing it per event would
 * make the feed janky while scrolling.
 */
function scheduleSync(): void {
  if (syncScheduled || !observing || document.hidden) return;
  syncScheduled = true;
  requestAnimationFrame(() => {
    syncScheduled = false;
    if (observing) syncActiveReel();
  });
}

function reelContainers(refresh: boolean): HTMLElement[] {
  if (!refresh && containerList?.every((container) => container.isConnected))
    return containerList;
  containerList = findReelContainers();
  return containerList;
}

function syncActiveReel(now: number = Date.now(), refresh = false): void {
  if (!isTrackingSurface(location.pathname)) {
    stopObserving();
    return;
  }
  if (document.hidden) return;
  noticeSleep(now);
  const containers = reelContainers(refresh);

  if (intersectionObserver) {
    for (const target of observed) {
      if (target.isConnected) continue;
      intersectionObserver.unobserve(target);
      observed.delete(target);
    }
    for (const container of containers) {
      if (observed.has(container)) continue;
      observed.add(container);
      intersectionObserver.observe(container);
    }
  }

  const active = activeReelContainer(containers);
  if (active && !snapshots.has(active)) snapshots.set(active, extractReel(active));
  watchCutCaption(active);

  const previous = tracker.currentTarget();
  tracker.setActive(active, now);
  if (__DOOMSCROLL_MODEL__) syncSample();

  // A view shorter than the dwell minimum is dropped without completing, so
  // handleCompletedView never runs and its snapshot is never cleared. If
  // Instagram then recycles that container, the next activation would reuse
  // the previous reel's text. Completed views have already removed their own
  // entry, so this only cleans up the dropped ones.
  if (previous && previous !== active) snapshots.delete(previous);
}

/**
 * Rereads a cut-off caption the moment the page changes it, instead of at the
 * next heartbeat: someone who opens a caption may swipe on within a second.
 * Bound to the Reel on screen, and only while its caption is cut off.
 */
let cutCaption: { target: HTMLElement; observer: MutationObserver } | null = null;

function watchCutCaption(active: HTMLElement | null): void {
  const target = active && snapshots.get(active)?.captionCompleteness === 'truncated' ? active : null;
  if (cutCaption?.target === target) return;
  cutCaption?.observer.disconnect();
  cutCaption = null;
  if (!target) return;
  let queued = false;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!observing || document.hidden || cutCaption?.target !== target || tracker.currentTarget() !== target) return;
      reconcileActiveReel(Date.now());
      watchCutCaption(tracker.currentTarget());
    });
  });
  observer.observe(target, { childList: true, characterData: true, subtree: true });
  cutCaption = { target, observer };
}

/**
 * Reconciles the active reel on each heartbeat. Two jobs, both needing a fresh
 * read of the container:
 *
 * 1. Recycling — the dwell tracker keys on the element, so a container reused
 *    in place for a different reel would keep one view open across two reels
 *    and bank all the time against the first. A changed identity closes the
 *    old view and opens a new one.
 * 2. Late render — the caption and audio row often appear a beat after the
 *    reel becomes active, so the activation-time snapshot can be empty for a
 *    reel that is genuinely there. While it is still the same reel, fill the
 *    missing fields in so it is not later logged as an empty (no-text) reel.
 */
function reconcileActiveReel(now: number): void {
  const active = tracker.currentTarget();
  if (!active?.isConnected) return;

  const snapshot = snapshots.get(active);
  if (!snapshot) return;
  if (snapshotSettled(snapshot, active)) return;

  const fresh = extractReel(active);

  if (isSameReel(snapshot, fresh)) {
    if (isIncomplete(snapshot)) snapshots.set(active, fillMissingFields(snapshot, fresh));
    return;
  }

  // Recycled: finalize against the old snapshot before replacing it.
  tracker.setActive(null, now);
  snapshots.set(active, fresh);
  tracker.setActive(active, now);
}

/**
 * Binds scroll and mutation observation to the feed's scroll container.
 *
 * The container is re-resolved whenever the bound one detaches: the content
 * script matches all of instagram.com, so a page that loads on the home feed
 * and then navigates to /reels/ starts with no container at all.
 *
 * Resolving it walks every div on the page and reads layout on each, which is
 * far too expensive to repeat casually. The `isConnected` check alone does not
 * prevent that: when the scan finds nothing it leaves `scrollContainer` null,
 * the guard stays false, and it re-scans on every heartbeat — forever, on any
 * page without a reels feed, which is most of Instagram. Hence the two guards
 * below.
 */
function ensureObservationTargets(now: number): void {
  if (scrollContainer?.isConnected) return;

  // Cheap attribute-only check, no layout reads. No reels on the page means
  // there is nothing to bind to and no reason to pay for the scan at all.
  const reels = findReelContainers();
  if (!reels.length) return;

  // A reels page whose scroll container still will not resolve must not retry
  // every second either.
  if (now - lastScrollScanAt < SCROLL_RESCAN_MS) return;
  lastScrollScanAt = now;

  scrollContainer?.removeEventListener('scroll', scheduleSync);
  scrollContainer = findScrollContainerFor(reels[0]);
  scrollContainer?.addEventListener('scroll', scheduleSync, { passive: true });

  // Scope mutations to the feed where possible; document.body fires on every
  // unrelated Instagram re-render. Rebind only when the target actually
  // changed, so a failing scan does not churn a subtree observer on body.
  const nextRoot = scrollContainer?.parentElement ?? document.body;
  if (nextRoot !== mutationRoot) {
    mutationObserver?.disconnect();
    mutationObserver ??= new MutationObserver(() => {
      containerList = null;
      scheduleSync();
    });
    mutationObserver.observe(nextRoot, { childList: true, subtree: true });
    mutationRoot = nextRoot;
  }
}

function handleCompletedView(view: CompletedView<HTMLElement>): void {
  const media = sample?.target === view.target ? sample.finish(!mediaEnabled || !isReelsSurface(location.pathname)) : undefined;
  if (sample?.target === view.target) sample = undefined;
  const snapshot = snapshots.get(view.target);
  if (!snapshot) return;
  snapshots.delete(view.target);

  // The MAIN-world bridge may have tagged the shortcode after activation, so
  // give the snapshot a chance to pick it up. Only when the container still
  // holds the same reel, though — a view finalised *because* the container was
  // recycled would otherwise adopt the incoming reel's identity for the
  // outgoing reel's watch time.
  const fresh = view.target.isConnected ? extractReel(view.target) : null;
  const later = fresh && isSameReel(snapshot, fresh) ? fresh : null;
  void reportView(mergeExtractions(snapshot, later), view, media);
}

async function reportView(
  reel: ExtractedReel,
  view: CompletedView<HTMLElement>,
  media?: import('@shared/media.js').MediaSample,
): Promise<void> {
  if (staleBuild || !chrome.runtime?.id) return warnStale();
  const event: NewReelEvent = clampNewReelEvent({
    contentBuild: BUILD,
    id: crypto.randomUUID(),
    reelShortcode: reel.identity,
    sessionId: UNASSIGNED_SESSION_ID,
    calendar: view.calendar,
    startedAt: view.startedAt,
    endedAt: view.endedAt,
    watchDurationMs: view.watchDurationMs,
    captionText: reel.captionText,
    captionCompleteness: reel.captionCompleteness,
    ...(reel.captionRecovered && { captionRecovered: true as const }),
    hashtags: reel.hashtags,
    audioName: reel.audioName,
    screenText: reel.screenText,
    authorHandle: reel.authorHandle,
  });

  // Watch for Instagram's layout moving underneath us. Extraction degrades to
  // nulls rather than throwing, so without this a selector break looks
  // identical to a quiet week.
  const hudGeneration = pushHudRow(reel, event.watchDurationMs, hudMetadataAllowed);
  try {
    // The cached mode, never a fresh read: nothing may be awaited before
    // deliverReelView issues both writes, or a view finished by pagehide is
    // never sent (the unloading page does not run the continuation). The
    // worker scrubs any full copy that lands after a switch to minimal mode.
    const delivered = await deliverReelView(
      event,
      minimalCollection ? (e) => keepPendingView(textlessCopy(e)) : keepPendingView,
      () => send('REEL_VIEW_LOGGED', event, media),
    );
    if (!delivered.stored) await noteStorageFailure(new Error('pending view was not stored'));
    confirmHudDelivery(delivered.result.queued, hudGeneration);
  } catch {
    // The worker retries a durable copy after reconnecting. The health sample
    // is separate and must not block that.
  }
  void send('EXTRACTION_OBSERVED', {
    hasAuthor: Boolean(reel.authorHandle),
    hasText: Boolean(reel.captionText || reel.hashtags.length || reel.audioName),
    hasAudio: Boolean(reel.audioName),
    fromFiber: reel.shortcodeSource === 'fiber',
    audioChannel: reel.audioChannel,
    caption: reel.failed?.includes('caption') ? 'error' : reel.captionCompleteness,
    readError: reel.failed !== undefined,
    bridgeStatus: bridgeStatus(),
    startedAt: view.startedAt,
    now: view.endedAt,
  }).catch(() => {
    // A missed health sample must not surface in the page console.
  });
}

function startObserving(): void {
  if (observing || unloaded || !isTrackingSurface(location.pathname)) return;
  observing = true;
  syncDwellClock();

  intersectionObserver = new IntersectionObserver(() => scheduleSync(), {
    rootMargin: MIDPOINT_ROOT_MARGIN,
    threshold: 0,
  });

  ensureObservationTargets(Date.now());
  syncActiveReel();
}

/**
 * Tears observation down.
 *
 * `discard` rather than `flush`: pausing should stop recording at the moment
 * the user asked, not bank the partial reel they happened to be on. On unload
 * the caller flushes first, because that view really did finish.
 */
function stopObserving(): void {
  discardSample();
  syncLayoutWarning(false);
  activeSince = null;
  if (!observing) return;
  observing = false;

  // An interruption outliving the tracking it was about would be a dialog the
  // user cannot explain and the extension is no longer entitled to show.
  timeDialogId = null;
  hideOverlay();
  hideNotice();
  endActiveReminder('cancelled', trackingEnabled ? 'left-feed' : 'tracking-paused');
  const previous = tracker.currentTarget();
  if (previous) snapshots.delete(previous);
  tracker.discard();
  intersectionObserver?.disconnect();
  intersectionObserver = null;
  mutationObserver?.disconnect();
  mutationObserver = null;
  mutationRoot = null;
  scrollContainer?.removeEventListener('scroll', scheduleSync);
  scrollContainer = null;
  containerList = null;
  watchCutCaption(null);
  // Resuming should re-bind immediately rather than sit out the backoff.
  lastScrollScanAt = 0;
  observed.clear();
}

let settingsRequest = 0;
let hudMetadataAllowed = false;
let retryDelay = 1000;
let retrySettings: ReturnType<typeof setTimeout> | undefined;

async function applyTrackingSetting(): Promise<void> {
  const request = ++settingsRequest;
  clearTimeout(retrySettings);
  if (staleBuild) return;
  const check = await send('CHECK_BUILD', { build: BUILD }).catch(() => null);
  if (request !== settingsRequest || unloaded) return;
  if (!check?.compatible || check.build !== BUILD) return warnStale();
  const settings = await readSettings().catch(() => null);
  if (request !== settingsRequest || unloaded) return;
  if (!settings) {
    hudMetadataAllowed = false;
    trackingEnabled = false;
    minimalCollection = true;
    activeSince = null;
    document.documentElement.setAttribute(TRACKING_ATTR, 'off');
    stopObserving();
    unmountHud();
    retrySettings = setTimeout(() => void applyTrackingSetting(), retryDelay);
    retryDelay = Math.min(retryDelay * 2, 60000);
    return;
  }
  retryDelay = 1000;
  // Either time limit needs the clock; which one is reached is the worker's business.
  const timed = settings.timeReminderMinutes || settings.dailyMinutes;
  if (limitMinutes !== timed || !settings.trackingEnabled) activeSince = null;
  limitMinutes = timed;
  minimalCollection = settings.collectionMode === 'minimal';
  trackingEnabled = settings.trackingEnabled;
  mediaEnabled = __DOOMSCROLL_MODEL__ && trackingEnabled && !minimalCollection &&
    settings.classificationMode === 'local-ml' && settings.mediaAnalysis;
  if (!mediaEnabled) discardSample();
  const { debugHud } = settings;
  hudMetadataAllowed = debugHud && trackingEnabled && !minimalCollection;
  if (debugHud) {
    console.log(`[Doomscroll] tracking ${trackingEnabled ? 'enabled' : 'PAUSED'}`);
  }

  // Published for the MAIN-world bridge, which has no chrome.* at all and so
  // cannot read this setting itself. Without it that script kept walking React
  // fiber and writing attributes into the page after the user switched
  // tracking off — the half of "stops watching the page" that was not true.
  document.documentElement.setAttribute(TRACKING_ATTR, trackingEnabled ? 'on' : 'off');

  if (trackingEnabled) startObserving();
  else stopObserving();

  // The HUD reports on tracking, so it follows tracking as well as its own
  // switch — a panel showing a frozen count while paused reads as a bug.
  if (debugHud && trackingEnabled) mountHud();
  else unmountHud();
}

/**
 * Holds the dwell clock while the page is hidden OR an overlay is up.
 *
 * The overlay half matters more than it looks. A prompt pauses the video and
 * then sits there — ten seconds at the block level, longer while someone
 * decides — and the reel underneath is still the one at the viewport midpoint,
 * so without this it banks every second of that as watch time. The extension
 * would be inflating the measurement of the very reel it interrupted, and the
 * break reminder, which can sit indefinitely, is worse.
 *
 * Expressed as one predicate over both conditions rather than paired
 * pause/resume calls at each site: with two independent reasons to be stopped,
 * whichever one resumed first would cancel the other. Returning from a
 * background tab must not restart the clock while the prompt is still up.
 */
function syncDwellClock(now: number = Date.now()): void {
  noticeSleep(now);
  syncTimeBudget(now);
  if (__DOOMSCROLL_MODEL__ && sample && !focusedExposure(now)) {
    // Freeze the already focused portion before pagehide flushes the view.
    // Do not resume sampling the same Reel after a focus change.
    const frozen = sample.finish(!mediaEnabled || !isReelsSurface(location.pathname));
    sample.finish = discard => discard ? undefined : frozen;
  }
  if (focusedExposure(now)) tracker.resume(now);
  // Idle: viewing stopped counting when the threshold passed, not when the
  // heartbeat noticed. Other pause reasons take effect now.
  else tracker.pause(idle.isIdle(now) ? Math.min(now, idle.idleSince()) : now);
}

/**
 * Leaves the reels feed.
 *
 * The substantive half of a break: the state and the reminder guard against
 * coming straight back, but only navigation actually ends the scroll. Same
 * origin, one tap from returning — this interrupts an automatic behaviour, it
 * does not lock anyone out.
 */
function leaveTheFeed(): void {
  timeDialogId = null;
  hideOverlay();
  // The worker also names a destination. Navigation is the one side effect
  // that moves the person, so it stays pinned to the known Instagram home
  // URL no matter what that reply contains.
  goTo(BREAK_DESTINATION);
}

/**
 * The interruption the worker is allowed to show.
 *
 * The listener used to spread `message.payload` straight into the overlay.
 * A message with a missing level, a non-numeric streak, or a category far
 * longer than any taxonomy label is not an interruption.
 */
function readIntervention(message: unknown): {
  id: string;
  level: 'notify' | 'overlay' | 'block';
  category: string | null;
  streak: number;
} | null {
  if (!message || typeof message !== 'object') return null;
  const candidate = message as { type?: unknown; payload?: unknown };
  if (
    candidate.type !== 'INTERVENE' ||
    !candidate.payload ||
    typeof candidate.payload !== 'object'
  ) {
    return null;
  }
  const payload = candidate.payload as {
    id?: unknown;
    level?: unknown;
    category?: unknown;
    streak?: unknown;
  };
  const { id, level, category, streak } = payload;
  if (typeof id !== 'string' || id.length === 0 || id.length > 128) return null;
  if (level !== 'notify' && level !== 'overlay' && level !== 'block') return null;
  if (!(category === null || (typeof category === 'string' && category.length <= 64)))
    return null;
  if (
    typeof streak !== 'number' ||
    !Number.isInteger(streak) ||
    streak < 0 ||
    streak > 10_000
  ) {
    return null;
  }
  return { id, level, category, streak };
}

/**
 * The break currently running, held in memory.
 *
 * Cached rather than read per heartbeat. The check runs every second on the
 * page the user is scrolling, breaks are rare, and an async storage round trip
 * a second to almost always learn "no break" is the kind of cost that does not
 * look like much until it is measured. Kept fresh by the storage listener
 * below, which is how the state changes in the first place.
 */
let activeBreak: BreakState | null = null;

async function refreshBreak(): Promise<void> {
  try {
    const { [BREAK_KEY]: stored } = await chrome.storage.local.get(BREAK_KEY);
    activeBreak = isBreakState(stored) ? stored : null;
  } catch {
    activeBreak = null;
  }
}

/**
 * Notices the reels feed reappearing while a break is running.
 *
 * This is the only place the ladder is measured by behaviour rather than by
 * which button someone pressed: a break that is never cut short held, and one
 * that is did not. Checked on the heartbeat because Instagram is a single-page
 * app — navigating back to /reels/ fires no load event.
 */
function checkBreak(now: number): void {
  syncBreakReminder(activeBreak, now);
  if (isOverlayShowing() || (!isReelsSurface(location.pathname) && !tracker.currentTarget())) return;
  if (!shouldRemind(activeBreak, now) || !activeBreak) return;

  showBreakReminder({
    state: activeBreak,
    now,
    onKeep: () => leaveTheFeed(),
    onEnd: () => {
      syncDwellClock();
      activeBreak = null;
      void chrome.runtime
        .sendMessage({ type: 'END_BREAK', payload: { early: true } })
        .catch(() => {
          // The break lapses on its own at endsAt either way; only the record
          // of it having been cut short is lost.
        });
    },
  });

  syncDwellClock(now);
}

function start(): void {
  let missingPlayerSince: number | null = null;
  const onHeartbeat = () => {
    if (staleBuild || !chrome.runtime?.id) return warnStale();
    if (trackingEnabled && isTrackingSurface(location.pathname)) startObserving();
    else stopObserving();
    if (!observing || document.hidden || !document.hasFocus()) {
      missingPlayerSince = null;
      return;
    }
    const now = Date.now();
    ensureObservationTargets(now);

    syncActiveReel(now, true);
    reconcileActiveReel(now);
    const missingPlayer = !tracker.currentTarget() && isReelsSurface(location.pathname) &&
      Array.from(document.querySelectorAll('video')).some(video => {
        const box = video.getBoundingClientRect();
        return box.width > 0 && box.bottom > 0 && box.top < innerHeight && box.height > 0;
      });
    missingPlayerSince = missingPlayer ? missingPlayerSince ?? now : null;
    syncLayoutWarning(bridgeStatus() === 'no-fiber' ||
      (missingPlayerSince !== null && now - missingPlayerSince >= 5000));
    checkBreak(now);
    // Cheap, and the only thing that notices an overlay being dismissed by a
    // path that does not route through here.
    syncDwellClock(now);
  };
  let heartbeat = setInterval(onHeartbeat, HEARTBEAT_MS);

  // Only the time of the interaction is kept (see idle.ts). Capture phase so
  // Instagram's own handlers cannot hide it; passive so scrolling is never held.
  const onActivity = () => {
    const now = Date.now();
    const wasIdle = idle.isIdle(now);
    noticeSleep(now);
    idle.noteActivity(now);
    if (wasIdle) syncDwellClock(now);
  };
  for (const type of ACTIVITY_EVENTS) {
    window.addEventListener(type, onActivity, { capture: true, passive: true });
  }

  window.addEventListener('focus', () => syncDwellClock());
  window.addEventListener('blur', () => syncDwellClock());
  document.addEventListener('visibilitychange', () => syncDwellClock());

  // React to the pause switch being flipped from the popup or options page,
  // in every open Instagram tab, without needing a reload.
  // One read at startup; the listener below keeps it current from there. A
  // tab opened mid-break has to learn about it somehow.
  void refreshBreak();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const limitChange = changes[activeReminder?.day ? DAILY_LIMIT_KEY : activeReminder?.reels ? COUNT_REMINDER_KEY : TIME_REMINDER_KEY];
    const stillAsked = (id: string) => activeReminder?.day
      ? readDailyDays(limitChange?.newValue).some((day) => day.time?.reminderId === id || day.count?.reminderId === id)
      : (activeReminder?.reels ? readReelCount(limitChange?.newValue) : readTimeBudget(limitChange?.newValue))?.reminderId === id;
    if (timeDialogId && limitChange && !stillAsked(timeDialogId)) {
      // Answered elsewhere (the popup's snooze): the worker recorded it.
      answeredReminder(timeDialogId);
      hideOverlay();
      timeDialogId = null;
      syncDwellClock();
    }
    const settingsChange = changes[SETTINGS_KEY];
    if (settingsChange) {
      const next = settingsChange.newValue as Partial<UserSettings> | undefined;
      hudMetadataAllowed = false;
      // Do not wait for the worker handshake to stop an active sample or reminder.
      if (next?.trackingEnabled === false) {
        trackingEnabled = false;
        document.documentElement.setAttribute(TRACKING_ATTR, 'off');
        stopObserving();
      }
      if (next?.collectionMode === 'minimal' || next?.mediaAnalysis === false) {
        mediaEnabled = false;
        discardSample();
        if (next.collectionMode === 'minimal') minimalCollection = true;
      }
      if (!next?.debugHud || next.trackingEnabled === false || next.collectionMode === 'minimal') {
        clearHudRows();
      }
      void applyTrackingSetting();
    }
    // A reminder switched off while it is on screen is withdrawn.
    const nextSettings = settingsChange?.newValue as Partial<UserSettings> | undefined;
    if (activeReminder && nextSettings) {
      const off =
        activeReminder.kind === 'pattern'
          ? activeReminder.repetition ? !nextSettings.repetitionEnabled || nextSettings.collectionMode === 'minimal' : nextSettings.interventionEnabled === false
          : activeReminder.day
            ? (activeReminder.reels ? nextSettings.dailyReels : nextSettings.dailyMinutes) === 0
            : (activeReminder.reels ? nextSettings.reelReminderCount : nextSettings.timeReminderMinutes) === 0;
      if (off || (nextSettings.remindersPausedUntil ?? 0) > Date.now()) {
        if (activeReminder.kind === 'time') timeDialogId = null;
        hideOverlay();
        hideNotice();
        endActiveReminder('cancelled', 'reminders-off');
        syncDwellClock();
      }
    }
    const testRequest = readTestNoticeRequest(changes[TEST_NOTICE_KEY]?.newValue);
    if (testRequest && activeReminder) {
      // A test must never displace, or be confused with, a real reminder.
      void noteDelivery({
        kind: 'test', at: Date.now(), channel: 'page', state: 'failed', reason: 'another-reminder', ref: testRequest.id,
      });
    } else if (testRequest) {
      // A test from the dashboard. Shown whether or not this tab is focused
      // (the person is on the settings page when they ask for it), and it
      // records only that it rendered: no view, no intervention row, no
      // cooldown, nothing a detector or baseline reads.
      const shown = showNotice({
        title: 'Doomscroll test reminder',
        body: 'This is how a gentle reminder appears on this page. Nothing was recorded.',
        timeoutMs: 60_000,
        onDismiss: () => endTest('dismissed', null),
        onTimeout: () => endTest('expired', 'timed-out'),
      });
      if (shown) {
        activeTestId = testRequest.id;
        void noteDelivery({
          kind: 'test', at: Date.now(), channel: 'page', state: 'rendered', reason: null, ref: testRequest.id,
        });
      }
    }
    const ended = changes[TEST_NOTICE_ENDED_KEY]?.newValue as { id?: unknown } | undefined;
    if (activeTestId && ended?.id === activeTestId) {
      // Answered or timed out in another tab, which recorded it.
      activeTestId = null;
      hideNotice();
    }
    if (changes[DISCARD_VIEWS_BEFORE_KEY]) {
      // History was deleted, reminder records with it: anything on screen
      // goes, and nothing is reported about it.
      activeReminder = null;
      activeTestId = null;
      timeDialogId = null;
      hideOverlay();
      hideNotice();
      resetHud();
      const target = tracker.currentTarget();
      if (target) snapshots.delete(target);
      discardSample();
      tracker.discard();
      scheduleSync();
    }
    // A break started in this tab, or in another one — either way this tab
    // should honour it, which is the point of keeping the state in storage
    // rather than in the page.
    if (changes[BREAK_KEY]) {
      const next = changes[BREAK_KEY].newValue;
      activeBreak = isBreakState(next) ? next : null;
      // A break taken in another tab answers the question a pattern reminder
      // left open here; leaving it up would ask again.
      if (activeBreak && activeReminder?.kind === 'pattern') {
        hideNotice();
        if (isOverlayShowing()) hideOverlay();
        endActiveReminder('cancelled', 'superseded');
      }
      syncBreakReminder(activeBreak, Date.now());
      syncDwellClock();
    }
  });

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return false;
    if (message?.type === 'PATTERN_REMINDER_READY') {
      respond(focusedExposure() && tracker.currentTarget() !== null);
      return false;
    }
    if (message?.type === 'TIME_REMINDER_READY') {
      respond(timerEligible());
      return false;
    }
    if (message?.type !== 'SHOW_TIME_REMINDER') return false;
    const reminder = readTimeReminder(message);
    const reels = !!reminder && 'reels' in reminder;
    // Asked again because the worker stopped before it heard the first answer.
    if (reminder && shownLimits.has(reminder.id)) {
      respond(true);
      return false;
    }
    if (!reminder || !(reels ? focusedExposure() && tracker.currentTarget() !== null : timerEligible())) {
      respond(false);
      return false;
    }
    const { id, ...limit } = reminder;
    supersedeTest();
    // The time dialog takes the screen; a gentle card under it is withdrawn.
    if (activeReminder?.kind === 'pattern' || activeReminder?.card) {
      hideNotice();
      endActiveReminder('cancelled', 'superseded');
    }
    if (limit.day?.warning) {
      showNotice({
        title: 'Close to your daily limit',
        body: 'reels' in limit
          ? `${limit.reels} of ${limit.day.limit} Reels today.`
          : `${limit.minutes} of ${limit.day.limit} minutes of Reels today.`,
        onDismiss: () => {
          answeredReminder(id);
          void send('TIME_RESPONSE', { id, action: 'dismiss' }).catch(() => undefined);
        },
        onTimeout: () => endActiveReminder('expired', 'timed-out'),
      });
      activeReminder = { kind: 'time', id, reels, day: true, card: true };
      shownLimits.add(id);
      respond(true);
      return false;
    }
    timeDialogId = id;
    activeReminder = { kind: 'time', id, reels, day: !!limit.day };
    showOverlay({
      level: limit.day?.firm ? 'block' : 'overlay', streak: 0, category: null,
      timeLimit: { ...limit, onSnooze: () => {
        timeDialogId = null;
        answeredReminder(id);
        syncDwellClock();
        void send('TIME_RESPONSE', { id, action: 'snooze' }).catch(() => undefined);
      } },
      onDismiss: (action) => {
        timeDialogId = null;
        answeredReminder(id);
        syncDwellClock();
        if (action === 'accepted') {
          void send('TIME_RESPONSE', { id, action: 'break' }).catch(() => false).finally(leaveTheFeed);
        } else {
          void send('TIME_RESPONSE', { id, action: 'dismiss' }).catch(() => undefined);
        }
      },
    });
    shownLimits.add(id);
    syncDwellClock();
    respond(true);
    return false;
  });
  // The one message that arrives rather than leaves. Everything else in this
  // file reports outward; interruptions are decided in the worker, which owns
  // the history and the cooldowns, and only the rendering happens here.
  chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
    const payload = readIntervention(message);
    if (!payload) return false;
    // Only this extension may raise a prompt on the Instagram tab. Messages
    // from it always carry its id, so a sender with a different id OR none at
    // all is refused; the previous check let a sender without an id through.
    if (sender?.id !== chrome.runtime.id) {
      sendResponse({ ok: true, data: { shown: false } });
      return false;
    }

    // One reminder at a time: a pattern reminder never stacks on a time
    // dialog or another prompt. The worker retries later.
    if (isOverlayShowing() || activeReminder?.kind === 'time') {
      sendResponse({ ok: true, data: { shown: false, reason: 'another-reminder' } });
      return false;
    }
    // Nothing is shown over a paused tracker: the user has already said they
    // do not want this extension acting right now.
    if (!focusedExposure() || !tracker.currentTarget()) {
      sendResponse({ ok: true, data: { shown: false, reason: 'tab-not-ready' } });
      return false;
    }

    const { id, level, category, streak } = payload;
    supersedeTest();
    // A stronger rung replaces a gentle card still on screen.
    if (activeReminder && activeReminder.id !== id) {
      hideNotice();
      endActiveReminder('cancelled', 'superseded');
    }
    if (level === 'notify') {
      // The gentle rung, delivered on the page: a corner card that covers
      // nothing and pauses nothing. The worker sends it here when desktop
      // delivery is not chosen or not available (see background/intervene.ts).
      const respond = (userAction: 'accepted' | 'bypassed') => {
        answeredReminder(id);
        void send('INTERVENTION_DISMISSED', { id, userAction }).catch(() => undefined);
      };
      const shown = showNotice({
        title: 'Ready for a pause?',
        body: category
          ? `Your recent Reels have leaned toward ${category} content much more than your usual mix.`
          : 'Several recent Reels used similar wording. Would you like a short break?',
        primary: {
          label: 'Take a break',
          onClick: () => {
            respond('accepted');
            void send('START_BREAK', { id })
              .catch(() => undefined)
              .finally(leaveTheFeed);
          },
        },
        onDismiss: () => respond('bypassed'),
        onTimeout: () => endActiveReminder('expired', 'timed-out'),
      });
      if (shown) activeReminder = { kind: 'pattern', id, repetition: category === null };
      sendResponse({ ok: true, data: { shown } });
      return false;
    }

    activeReminder = { kind: 'pattern', id };
    showOverlay({
      level,
      category,
      streak,
      onDismiss: (userAction) => {
        answeredReminder(id);
        syncDwellClock();
        void (async () => {
          // Accepting has to produce the thing the button names. Closing the
          // overlay and handing the feed straight back made "Take a break" a
          // label for nothing, and made the effectiveness figures meaningless
          // — both buttons did the same thing, so the log could only report
          // which one was nicer to press.
          //
          // Each step is caught on its own, and the navigation happens either
          // way. Gating it behind the two reports would put the substantive
          // half of the feature behind the failure of the bookkeeping about
          // it: a worker that could not be reached would leave the user on the
          // feed, having just asked to leave it.
          try {
            await chrome.runtime.sendMessage({
              type: 'INTERVENTION_DISMISSED',
              payload: { id, userAction },
            });
          } catch {
            // The record stays 'pending', which is the honest outcome for a
            // response that never made it back.
          }

          if (userAction !== 'accepted') return;

          try {
            await chrome.runtime.sendMessage({
              type: 'START_BREAK',
              payload: { id },
            });
          } catch {
            // No stored break, so no reminder and no observation — but the
            // break itself still happens, because leaving is what makes it one.
          }

          leaveTheFeed();
        })();
      },
    });

    // Immediately, rather than waiting up to a heartbeat: the prompt pauses
    // the video, and the reel underneath must stop banking time with it.
    syncDwellClock();

    sendResponse({ ok: true, data: { shown: true } });
    return false;
  });

  // pagehide fires for bfcache navigations where beforeunload does not.
  window.addEventListener('pagehide', () => {
    unloaded = true;
    syncTimeBudget(Date.now());
    tracker.flush(Date.now());
    stopObserving();
    clearInterval(heartbeat);
  });
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    unloaded = false;
    heartbeat = setInterval(onHeartbeat, HEARTBEAT_MS);
    void refreshBreak();
    void applyTrackingSetting();
  });

  void applyTrackingSetting();
}

startOnTrackingSurface(start);
