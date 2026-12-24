// User settings.
//
// chrome.storage.local rather than IndexedDB: settings are a single small
// object, and chrome.storage fires change events that the popup and options
// page can subscribe to directly. They also survive clearAllData(), which
// only wipes tracked history.
//
// Lives in shared/ because the content script reads them too — the session
// gap threshold governs when one scrolling session ends and the next begins,
// and that decision is made where the reels are observed.

import { DATA_NOTICE_KEY, practicesChangedSince, readDataNotice, type DataNotice } from './data-notice.js';
import { DEFAULT_SETTINGS, MINUTE_MS, SETTING_BOUNDS } from './defaults.js';
import { CHARGED_CATEGORIES } from './taxonomy.js';
import { createSerialQueue } from './serial.js';
import type { UserSettings } from './types.js';

/** Exported so listeners can tell a settings change from any other write. */
export const SETTINGS_KEY = 'doomscroll:settings';
export const RETENTION_PENDING_KEY = 'doomscroll:retentionPending';

/** Year 2100: a ceiling for stored timestamps, so junk cannot pause reminders forever. */
const MAX_EPOCH_MS = 4_102_444_800_000;

/**
 * Stored settings merged over the defaults.
 *
 * Merging on read means a settings object written by an older version is
 * forward-compatible: fields added later appear with their default rather
 * than as undefined.
 */
export async function getSettings(): Promise<UserSettings> {
  try {
    return await readSettings();
  } catch {
    return { ...DEFAULT_SETTINGS, trackingEnabled: false };
  }
}

async function readStoredSettings(): Promise<Partial<UserSettings> | undefined> {
  const { [SETTINGS_KEY]: stored } = await chrome.storage.local.get(SETTINGS_KEY);
  if (stored !== undefined && (!stored || typeof stored !== 'object' || Array.isArray(stored))) {
    throw new Error('Saved settings are unreadable');
  }
  return stored;
}

export async function readSettings(): Promise<UserSettings> {
  return mergeSettings(DEFAULT_SETTINGS, await readStoredSettings());
}

export async function readPruneSettings(): Promise<UserSettings> {
  const stored = await readStoredSettings();
  if (stored?.retentionDays === undefined || !RETENTION_CHOICES.includes(stored.retentionDays)) {
    throw new Error('Saved retention policy is unreadable');
  }
  return mergeSettings(DEFAULT_SETTINGS, stored);
}

const serializeUpdate = createSerialQueue();

export function updateSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  return serializeUpdate(async () => {
    const previous = await readSettings();
    const next = mergeSettings(previous, patch);
    // Persist the obligation alongside the shorter policy before starting IndexedDB work.
    await chrome.storage.local.set({
      [SETTINGS_KEY]: next,
      ...(next.retentionDays < previous.retentionDays && { [RETENTION_PENDING_KEY]: true }),
    });
    return next;
  });
}

/** Whether any time or Reel limit is on, for a session or a day. */
export const hasLimit = (s: Pick<UserSettings, 'timeReminderMinutes' | 'reelReminderCount' | 'dailyMinutes' | 'dailyReels'>): boolean =>
  s.timeReminderMinutes > 0 || s.reelReminderCount > 0 || s.dailyMinutes > 0 || s.dailyReels > 0;

/** A number inside its bounds, or the fallback when it is not a number at all. */
function clamp(value: unknown, bounds: { min: number; max: number }, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(bounds.max, Math.max(bounds.min, value));
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * The intervention ladder, bounded and back in order.
 *
 * Bounded for the same reason every other number here is: this is the only
 * function a write can arrive through, and these four were passing through it
 * untouched. A threshold of 0 is the sharp edge — `levelForStreak` returns
 * that rung for a run of length zero, so every detection fired the harshest
 * interruption available.
 *
 * Sorted because an out-of-order ladder is not a stricter setting, it is an
 * unreachable rung. `levelForStreak` tests block first, then overlay, then
 * notify, so with notify above block any run long enough to notify has
 * already returned block and notify can never fire at all. Sorting keeps the
 * numbers the user asked for and only fixes which rung each belongs to.
 */
function mergeLevels(
  base: UserSettings['interventionLevels'],
  patch: Partial<UserSettings['interventionLevels']> | undefined,
): UserSettings['interventionLevels'] {
  const merged = { ...base, ...(patch ?? {}) };
  const fallback = DEFAULT_SETTINGS.interventionLevels;

  const [notifyAfterStreak, overlayAfterStreak, blockAfterStreak] = (
    [
      ['notifyAfterStreak', SETTING_BOUNDS.notifyAfterStreak] as const,
      ['overlayAfterStreak', SETTING_BOUNDS.overlayAfterStreak] as const,
      ['blockAfterStreak', SETTING_BOUNDS.blockAfterStreak] as const,
    ] satisfies readonly (readonly [keyof typeof fallback, { min: number; max: number }])[]
  )
    .map(([key, bounds]) => Math.round(clamp(merged[key], bounds, fallback[key])))
    .sort((a, b) => a - b) as [number, number, number];

  return {
    notifyAfterStreak,
    overlayAfterStreak,
    blockAfterStreak,
    blockCooldownMs: Math.round(
      clamp(merged.blockCooldownMs, SETTING_BOUNDS.blockCooldownMs, fallback.blockCooldownMs),
    ),
  };
}

const WATCHABLE = new Set<string>(CHARGED_CATEGORIES);
export const RETENTION_CHOICES: UserSettings['retentionDays'][] = [7, 30, 90];

/**
 * The settings patch an extension UPDATE must apply so existing history is not
 * shortened silently. Releases up to 1.1.2 kept 90 days; the new default is 30.
 * Applies whether or not a settings object was ever saved — someone who never
 * opened Settings still has 90 days of history.
 */
export function retentionMigration(stored: unknown): Partial<UserSettings> | null {
  if (stored && typeof stored === 'object' && 'retentionDays' in stored) return null;
  return { retentionDays: 90 };
}

function isLegacyRetentionVersion(version: string | undefined): boolean {
  if (!version || !/^\d+\.\d+(?:\.\d+){0,2}$/.test(version)) return false;
  const [major = 0, minor = 0, patch = 0, build = 0] = version.split('.').map(Number);
  return major === 0 || (major === 1 &&
    (minor === 0 || (minor === 1 && (patch < 2 || (patch === 2 && build === 0)))));
}

/** True between an update and initializeSettings: nobody has said on or off yet. */
export async function trackingUndecided(): Promise<boolean> {
  return (await readStoredSettings())?.trackingEnabled === undefined;
}

/**
 * Writes down, once, the choices whose default changed between versions.
 *
 * Tracking used to be on without being stored. Someone who updates was already
 * being tracked and keeps it, unless what is saved has changed since their
 * version: then tracking waits until they answer the notice (data-notice.ts). A new install stores "off", so that a later
 * update can tell "never started" from "started before this was asked".
 */
export function initializeSettings(updated: boolean, previousVersion?: string): Promise<void> {
  return serializeUpdate(async () => {
    const stored = await readStoredSettings();
    const next = { ...stored };
    if (retentionMigration(stored))
      next.retentionDays = isLegacyRetentionVersion(previousVersion) ? 90 : DEFAULT_SETTINGS.retentionDays;
    if (stored?.trackingEnabled === undefined) next.trackingEnabled = updated;
    let notice: DataNotice | undefined;
    if (updated && practicesChangedSince(previousVersion) && !(await readDataNotice())) {
      notice = { wasTracking: next.trackingEnabled === true };
      next.trackingEnabled = false;
    }
    if (!notice && next.retentionDays === stored?.retentionDays && next.trackingEnabled === stored?.trackingEnabled) return;
    // One write, so tracking is never off without the question that turns it on again.
    await chrome.storage.local.set({ [SETTINGS_KEY]: next, ...(notice && { [DATA_NOTICE_KEY]: notice }) });
  });
}
const MODES: UserSettings['classificationMode'][] = ['local-rules', 'local-ml'];

/**
 * The engine a stored setting may actually use in this build.
 *
 * The default store build ships no model. A profile that selected the model in
 * an experimental build (or an older release that bundled it) keeps working by
 * falling back to rules, rather than failing every classification.
 */
export function normalizeClassificationMode(
  mode: unknown,
  modelAvailable: boolean = __DOOMSCROLL_MODEL__,
): UserSettings['classificationMode'] {
  if (!MODES.includes(mode as UserSettings['classificationMode'])) {
    return DEFAULT_SETTINGS.classificationMode;
  }
  return mode === 'local-ml' && !modelAvailable ? 'local-rules' : (mode as UserSettings['classificationMode']);
}

/**
 * Shallow merge, except for `interventionLevels` — a plain spread would let a
 * patch touching one threshold silently drop the other three — and except that
 * every field is checked before it is kept.
 *
 * Validating here rather than at the inputs is deliberate. This is the one
 * function every write passes through, from the options page, from a settings
 * object written by an older version, and from anything added later. Guarding
 * the inputs instead would leave the store trusting whoever called it, and the
 * failure it prevents is silent: a window size of 0 stops detection for good
 * and says nothing, and a negative one keeps firing against the wrong reels.
 */
function mergeSettings(base: UserSettings, patch: unknown): UserSettings {
  if (typeof patch !== 'object' || patch === null) return { ...base };
  const incoming = patch as Partial<UserSettings>;

  const merged = {
    ...base,
    ...Object.fromEntries(
      Object.entries(incoming).filter(([key]) => Object.hasOwn(DEFAULT_SETTINGS, key)),
    ),
    // Spread rather than replaced, so a patch touching one threshold does not
    // silently drop the other three. Validated by mergeLevels below.
    interventionLevels: mergeLevels(base.interventionLevels, incoming.interventionLevels),
  };

  return {
    ...merged,
    trackingEnabled: bool(merged.trackingEnabled, false),
    repetitionEnabled: bool(merged.repetitionEnabled, false),
    interventionEnabled: __DOOMSCROLL_MODEL__ && bool(merged.interventionEnabled, DEFAULT_SETTINGS.interventionEnabled),
    timeReminderMinutes: Math.round(clamp(merged.timeReminderMinutes, { min: 0, max: 180 }, 0)),
    reelReminderCount: Math.round(clamp(merged.reelReminderCount, { min: 0, max: 500 }, 0)),
    dailyMinutes: Math.round(clamp(merged.dailyMinutes, { min: 0, max: 720 }, 0)),
    dailyReels: Math.round(clamp(merged.dailyReels, { min: 0, max: 5000 }, 0)),
    dailyWarnPercent: Math.round(clamp(merged.dailyWarnPercent, { min: 0, max: 95 }, 0)),
    dailyFirm: bool(merged.dailyFirm, false),
    debugHud: bool(merged.debugHud, DEFAULT_SETTINGS.debugHud),
    reminderChannel: merged.reminderChannel === 'desktop' ? 'desktop' : 'page',
    remindersPausedUntil: Math.round(clamp(merged.remindersPausedUntil, { min: 0, max: MAX_EPOCH_MS }, 0)),
    collectionMode: merged.collectionMode === 'minimal' ? 'minimal' : 'standard',
    retentionDays: RETENTION_CHOICES.includes(merged.retentionDays)
      ? merged.retentionDays
      : DEFAULT_SETTINGS.retentionDays,
    mediaAnalysis: __DOOMSCROLL_MODEL__ && merged.collectionMode === 'standard' &&
      merged.classificationMode === 'local-ml' && merged.mediaAnalysis === true,
    classificationMode: normalizeClassificationMode(merged.classificationMode),
    patternWindowSize: Math.round(
      clamp(
        merged.patternWindowSize,
        SETTING_BOUNDS.patternWindowSize,
        DEFAULT_SETTINGS.patternWindowSize,
      ),
    ),
    patternDominantThreshold: clamp(
      merged.patternDominantThreshold,
      SETTING_BOUNDS.patternDominantThreshold,
      DEFAULT_SETTINGS.patternDominantThreshold,
    ),
    patternBaselineMultiplier: clamp(
      merged.patternBaselineMultiplier,
      SETTING_BOUNDS.patternBaselineMultiplier,
      DEFAULT_SETTINGS.patternBaselineMultiplier,
    ),
    sessionGapThresholdMs:
      Math.round(
        clamp(
          (merged.sessionGapThresholdMs ?? NaN) / MINUTE_MS,
          SETTING_BOUNDS.sessionGapMinutes,
          DEFAULT_SETTINGS.sessionGapThresholdMs / MINUTE_MS,
        ),
      ) * MINUTE_MS,
    // Only charged categories can drive detection, so anything else in the
    // list is inert at best. Deduplicated because the chips append.
    watchedCategories: Array.isArray(merged.watchedCategories)
      ? [...new Set(merged.watchedCategories.filter((c) => WATCHABLE.has(c)))]
      : [...DEFAULT_SETTINGS.watchedCategories],
  };
}
