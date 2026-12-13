// One definition of what Doomscroll measures (audit DS-RES-003).
//
// | Term                     | Definition                                                     |
// |--------------------------|----------------------------------------------------------------|
// | Exposure                 | ≥ EXPOSURE_MIN_MS focused time at the viewport midpoint         |
// | Sustained exposure       | ≥ SUSTAINED_MS focused, non-idle time                            |
// | Focused viewing time     | Visible + focused + not idle + no overlay (see content/idle.ts) |
// | Session clock duration   | Wall-clock span of a session; includes pauses — not watch time |
// | Unique reels             | Distinct identities among exposures                              |
// | Repeated encounter       | An exposure whose identity was already seen that day             |
//
// None of these measure attention. SUSTAINED_MS is an operational threshold,
// not a validated attention boundary; research should report results at more
// than one threshold.

/** Shortest focused dwell that counts as an exposure. Mirrors dwell-timer. */
export const EXPOSURE_MIN_MS = 250;

/** Focused dwell at which an exposure counts as sustained. */
export const SUSTAINED_MS = 3_000;

/**
 * Version of the measurement rules a reel event was recorded under.
 * 1 (absent): before idle detection — watch time may include unattended loops.
 * 2: idle-aware focused time (90 s inactivity cap).
 */
export const MEASUREMENT_VERSION = 2;

export function isSustained(watchDurationMs: number): boolean {
  return watchDurationMs >= SUSTAINED_MS;
}

/** Fallback identities ("author|file") are not unique; only shortcodes count. */
export function uniqueIdentity(reelShortcode: string): string | null {
  // Shortcodes, and the keyed pseudonyms minimal mode stores instead.
  return /^(?:[A-Za-z0-9_-]{6,32}|p:[A-Za-z0-9_-]{22})$/.test(reelShortcode) ? reelShortcode : null;
}
