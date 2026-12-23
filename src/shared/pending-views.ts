import type { NewReelEvent } from './types.js';

/** Mirrors SCREEN_TEXT_MAX in the extractor, with room for multi-unit characters. */
const SCREEN_TEXT_LIMIT = 2000;

/** Assigned by the worker after the view has been durably queued. */
export const UNASSIGNED_SESSION_ID = 'doomscroll:unassigned';

export const PENDING_VIEW_PREFIX = 'doomscroll:pendingView:';
export const PENDING_VIEW_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const DISCARD_VIEWS_BEFORE_KEY = 'doomscroll:discardViewsBefore';

/** Validate persisted messages before they can reach classification or storage. */
export function isNewReelEvent(value: unknown): value is NewReelEvent {
  if (!value || typeof value !== 'object') return false;
  const e = value as Partial<NewReelEvent>;
  const boundedString = (s: unknown, max: number) =>
    typeof s === 'string' && s.length > 0 && s.length <= max;
  const nullableText = (s: unknown, max: number) =>
    s == null || (typeof s === 'string' && s.length <= max);
  return (
    (e.calendar === undefined || (
      e.calendar !== null && typeof e.calendar === 'object' &&
      /^\d{4}-\d{2}-\d{2}$/.test(e.calendar.startDay) && boundedString(e.calendar.zone, 128) &&
      !!e.calendar.watchMsByDay && typeof e.calendar.watchMsByDay === 'object' &&
      Object.entries(e.calendar.watchMsByDay).every(([day, ms]) =>
        /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(ms) && ms >= 0) &&
      Object.values(e.calendar.watchMsByDay).reduce((sum, ms) => sum + ms, 0) === e.watchDurationMs
    )) &&
    e.mediaReport === undefined && e.audit === undefined &&
    (e.contentBuild === undefined || (typeof e.contentBuild === 'string' && /^\d+\.\d+\.\d+\/(model|rules)\/capture-\d+(\/[0-9a-f]{12})?$/.test(e.contentBuild) && e.contentBuild.length <= 64)) &&
    (e.captionRecovered === undefined || e.captionRecovered === true) &&
    boundedString(e.id, 256) &&
    boundedString(e.sessionId, 256) &&
    boundedString(e.reelShortcode, 2048) &&
    typeof e.startedAt === 'number' &&
    Number.isFinite(e.startedAt) &&
    e.startedAt >= 0 &&
    typeof e.endedAt === 'number' &&
    Number.isFinite(e.endedAt) &&
    e.endedAt >= e.startedAt &&
    typeof e.watchDurationMs === 'number' &&
    Number.isFinite(e.watchDurationMs) &&
    e.watchDurationMs >= 0 &&
    e.watchDurationMs <= 600_000 &&
    e.watchDurationMs <= e.endedAt - e.startedAt &&
    nullableText(e.captionText, 30_000) &&
    nullableText(e.audioName, 4000) &&
    (e.screenText === undefined || nullableText(e.screenText, SCREEN_TEXT_LIMIT)) &&
    nullableText(e.authorHandle, 256) &&
    (e.minimized === undefined || (e.minimized === true && isTextless(e))) &&
    (e.captionCompleteness === undefined ||
      ['complete', 'truncated', 'missing'].includes(e.captionCompleteness)) &&
    Array.isArray(e.hashtags) &&
    e.hashtags.length <= 200 &&
    e.hashtags.every((tag) => boundedString(tag, 512))
  );
}

/** A minimized record carries no page text at all; anything else is rejected. */
function isTextless(e: Partial<NewReelEvent>): boolean {
  return (
    e.captionText == null &&
    e.audioName == null &&
    e.screenText == null &&
    e.authorHandle == null &&
    Array.isArray(e.hashtags) &&
    e.hashtags.length === 0
  );
}

/** Shortcode stand-in for a record whose reel identity was not kept. */
export const TEXTLESS_SHORTCODE = 'unknown|';

/**
 * The durable copy written in minimal collection mode.
 *
 * The pending queue exists so a view survives a worker restart or a page that
 * closes mid-delivery. In minimal mode it used to hold the full caption,
 * hashtags, audio title, creator and shortcode on disk until the worker saved
 * the minimized version — up to 24 hours if delivery kept failing. Now the
 * page sends the full text to the worker in memory only (for classification)
 * and the disk copy keeps just timing and session fields.
 *
 * The cost: a view recovered from this copy, because live delivery failed, is
 * saved with its watch time but no category and is not counted as a unique
 * reel.
 */
export function textlessCopy(event: NewReelEvent): NewReelEvent {
  return {
    ...event,
    reelShortcode: TEXTLESS_SHORTCODE,
    captionText: null,
    hashtags: [],
    audioName: null,
    screenText: null,
    authorHandle: null,
    captionRecovered: undefined,
    captionCompleteness: 'missing',
    minimized: true,
  };
}

/**
 * Shrinks page-controlled text to the limits `isNewReelEvent` enforces.
 *
 * A caption, handle, or video name longer than those limits used to fail the
 * write and then expire out of the pending queue, so the view was lost. The
 * text is truncated instead; the watch time is what has to be kept.
 */
export function clampNewReelEvent(event: NewReelEvent): NewReelEvent {
  const text = (value: string | null, max: number): string | null =>
    value == null ? null : value.slice(0, max);
  const reelShortcode = event.reelShortcode.slice(0, 2048);
  return {
    // Durable capture has a closed set of fields. Live-only samples never
    // belong here, even if a caller accidentally passes an entire envelope.
    ...(event.contentBuild && { contentBuild: event.contentBuild }),
    id: event.id, sessionId: event.sessionId,
    startedAt: event.startedAt, endedAt: event.endedAt, watchDurationMs: event.watchDurationMs,
    ...(event.calendar && { calendar: event.calendar }),
    ...(event.captionRecovered && { captionRecovered: true }),
    ...(event.captionCompleteness && { captionCompleteness: event.captionCompleteness }),
    ...(event.minimized && { minimized: event.minimized }),
    ...(event.measurementVersion && { measurementVersion: event.measurementVersion }),
    reelShortcode: reelShortcode.length > 0 ? reelShortcode : 'unknown|',
    captionText: text(event.captionText, 30_000),
    audioName: text(event.audioName, 4000),
    ...(event.screenText === undefined ? {} : { screenText: text(event.screenText, SCREEN_TEXT_LIMIT) }),
    authorHandle: text(event.authorHandle, 256),
    hashtags: event.hashtags
      .filter((tag) => typeof tag === 'string' && tag.length > 0)
      .slice(0, 200)
      .map((tag) => tag.slice(0, 512)),
  };
}

export async function keepPendingView(event: NewReelEvent): Promise<void> {
  await chrome.storage.local.set({
    [PENDING_VIEW_PREFIX + event.id]: { event, queuedAt: Date.now() },
  });
}

export async function forgetPendingView(id: string): Promise<void> {
  await chrome.storage.local.remove(PENDING_VIEW_PREFIX + id);
}

export interface PendingRecord {
  event: NewReelEvent;
  queuedAt: number;
}

export async function readPendingViews(now?: number): Promise<NewReelEvent[]> {
  return (await readPendingRecords(now)).map((record) => record.event);
}

/** Valid queued views with when they were queued; invalid or expired ones are removed. */
export async function readPendingRecords(asOf?: number): Promise<PendingRecord[]> {
  const all = await chrome.storage.local.get(null);
  const now = asOf ?? Date.now();
  const valid: PendingRecord[] = [];
  for (const [key, value] of Object.entries(all)) {
    if (!key.startsWith(PENDING_VIEW_PREFIX)) continue;
    const pending = value as { event?: unknown; queuedAt?: unknown } | null;
    if (
      pending &&
      typeof pending.queuedAt === 'number' &&
      Number.isFinite(pending.queuedAt) &&
      pending.queuedAt >= 0 &&
      now - pending.queuedAt <= PENDING_VIEW_MAX_AGE_MS &&
      isNewReelEvent(pending.event) &&
      key === PENDING_VIEW_PREFIX + pending.event.id
    ) {
      valid.push({ event: pending.event, queuedAt: pending.queuedAt });
    } else {
      await chrome.storage.local.remove(key);
    }
  }
  return valid.sort((a, b) => a.event.startedAt - b.event.startedAt);
}

/**
 * Rewrites any queued copy that still holds page text into its textless form.
 *
 * Run when minimal collection is switched on, so copies queued a moment
 * before the switch do not keep their text until delivery. `queuedAt` is
 * preserved so expiry is unchanged.
 */
export async function scrubPendingViews(now?: number): Promise<number> {
  let scrubbed = 0;
  for (const { event, queuedAt } of await readPendingRecords(now)) {
    if (event.minimized) continue;
    await chrome.storage.local.set({
      [PENDING_VIEW_PREFIX + event.id]: { event: textlessCopy(event), queuedAt },
    });
    scrubbed++;
  }
  return scrubbed;
}

export async function clearPendingViews(): Promise<void> {
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter((key) => key.startsWith(PENDING_VIEW_PREFIX));
  if (keys.length) await chrome.storage.local.remove(keys);
}
