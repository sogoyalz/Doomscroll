// Pattern detection: is the feed currently pushing one category harder than
// it normally does for this person?
//
// Two conditions must hold together, and the second is the point of the whole
// design. Dominance alone ("60% of the last 15 reels were sad") false-flags
// anyone whose ordinary diet runs heavy in a category — exactly the people a
// tool like this should not be lecturing. Comparing against the user's OWN
// trailing rate is what makes the signal mean "this is unusual for you"
// rather than "this is unusual for some imagined average person".
//
// What this detects is repetition in a text-derived content CATEGORY. It is
// not a claim about how the viewer feels: someone perfectly fine can trip it
// by falling into an algorithmic loop, and someone having a hard week may
// deliberately want the content it flags. Copy built on this must describe
// the pattern shown, never the person watching.

import { UNCLASSIFIED } from './aggregation.js';
import { isCharged } from './taxonomy.js';
import { localDateKey, localDayRange, startOfLocalDayBefore } from './time.js';
import type { DailyAggregate, ReelEvent } from './types.js';

/**
 * Days of history required before a baseline is trusted.
 *
 * Below this there is deliberately no fallback. Substituting a fixed
 * threshold for the missing baseline would reintroduce precisely the false
 * positives the baseline exists to prevent, and would do it during the week
 * the user is deciding whether to trust the tool at all.
 */
export const MIN_BASELINE_DAYS = 7;

/**
 * Trailing window the baseline is computed over.
 *
 * Fourteen rather than seven because the baseline is now recency-weighted
 * (see BASELINE_HALF_LIFE_DAYS): the older half of the window contributes
 * little, but it contributes smoothly, which is the whole point. A hard
 * seven-day cutoff made a single heavy day change the baseline discontinuously
 * on the morning it aged out.
 */
export const BASELINE_WINDOW_DAYS = 14;

/**
 * Recency half-life of the baseline, in days.
 *
 * A day's contribution halves every seven days, so yesterday counts roughly
 * twice what a week ago does and eight times what a fortnight ago does. Seven
 * keeps the old window's centre of mass while removing its cliff edge: with a
 * flat window, the day a heavy Sunday fell out of range the baseline lurched,
 * and a run that was "within baseline" at 23:59 could be flagged at 00:01
 * without the feed changing at all.
 *
 * This is what makes the baseline track a genuine shift in someone's diet —
 * a new job, a breakup, a new interest — rather than defending a fortnight-old
 * average against the present.
 */
export const BASELINE_HALF_LIFE_DAYS = 7;

/**
 * Minimum classified reels in the recent window before dominance is
 * meaningful. Three out of four reels being sad says little when only four
 * reels could be read at all.
 */
export const MIN_WINDOW_SAMPLE = 8;

/** Minimum classified reels across the baseline period for it to be usable. */
export const MIN_BASELINE_SAMPLE = 20;

/**
 * Minimum CHARGED reels in the window before dominance is meaningful.
 *
 * Dominance is measured among emotional reels only (see chargedShares), and a
 * "100% breakup" window built from two reels is noise. Five keeps a genuine
 * loop detectable while refusing to fire on a couple of stray emotional clips
 * in an otherwise topical feed.
 */
export const MIN_CHARGED_SAMPLE = 5;

// A baseline-free streak trigger ("N in a row fires regardless") was designed,
// built, and removed here. Recording why, because it is an appealing idea that
// will be proposed again.
//
// The pitch was that dominance structurally misses a loop for someone whose
// feed already leans one way: their baseline is high, so an unbroken run stays
// "within baseline". That is true, and it is not a gap — it is the decision
// this module exists to make. A user whose ordinary diet is 70% sad content
// hits nine-in-a-row constantly by chance, and flagging them is precisely the
// lecture the baseline comparison was built to prevent.
//
// Making the required length scale with the user's own rate was tried next.
// It works in principle, but satisfying the existing invariants forces the
// surprise threshold below 0.5^15 — at which point the rule fires for nobody
// the dominance rule was not already going to catch, and the constant is being
// fitted to the test fixtures rather than to anything real.
//
// The streak length IS recorded on every log row. If a week of review shows
// genuine loops that dominance missed, that data will say so, and the rule can
// be built on evidence instead of on the argument above.

/**
 * Every reason detection can decline to fire, as a runtime list.
 *
 * The union below is derived from this array rather than declared beside it,
 * so anything that must cover all of them — the labels the log table renders,
 * for one — can be typed exhaustively and fail to compile when a reason is
 * added and forgotten. A reason without a label reaches the UI as its raw
 * enum string, and `insufficient-charged-sample` did exactly that: it is the
 * single most common outcome on a real feed, so the most frequent row in the
 * review table was the one nobody had written words for.
 */
export const NOT_DETECTED_REASONS = [
  'insufficient-history',
  'insufficient-window-sample',
  'insufficient-baseline-sample',
  'insufficient-charged-sample',
  'not-dominant',
  'within-baseline',
  'category-not-watched',
  'not-significant',
  'unreliable-evidence',
] as const;

export type NotDetectedReason = (typeof NOT_DETECTED_REASONS)[number];

/**
 * Which rule fired, when one did.
 *
 * Only `dominance` exists today. The field is here because a log that records
 * *which* rule fired stays readable when a second one is added, where a log
 * that only records "detected" does not — and adding it later would leave
 * every historical row ambiguous.
 */
export type DetectionTrigger = 'dominance';

export interface PatternDetection {
  detected: boolean;
  /** The rule that fired. Null when nothing did. */
  trigger: DetectionTrigger | null;
  /** Length of the current run of the reported category. */
  streak: number;
  /**
   * Reels of the reported category in the window, consecutive or not. What
   * the gentlest reminder rung reads (see levelFor in intervene.ts).
   */
  windowCount: number;
  /**
   * Reels of the reported category among the last FRESH_WINDOW classified
   * reels. What makes the window-count rung current: five of a kind spread
   * over thirty reels can be a pattern that already ended (see levelFor).
   */
  recentCount: number;
  /** The dominant category in the recent window, when there is one. */
  category: string | null;
  /** Its share of classified reels in the window, 0–1. */
  share: number;
  /** The user's own trailing share for that category, 0–1. */
  baselineShare: number;
  /** share / baselineShare. Infinity when the baseline share is zero. */
  ratio: number;
  /** Classified reels in the window (charged + topic + neutral). Context only. */
  windowSample: number;
  /** Charged reels in the window — the denominator dominance is measured on. */
  chargedSample: number;
  /** Charged reels the baseline was computed from. */
  baselineSample: number;
  /**
   * Multiplicity-adjusted tail probability of a window at least this
   * concentrated, given the user's baseline (see concentrationPValue). Null
   * when the detector stopped before testing. Not a probability that anything
   * is wrong — a measure of how surprising the window is under "no change".
   */
  pValue?: number | null;
  /**
   * Estimated clustering of the feed's emotional categories (0 =
   * independent-looking, up to MAX_CLUSTERING), from history older than the
   * window; used to discount runs in the significance test. Absent when the
   * detector stopped before testing.
   */
  clustering?: number;
  /** Why nothing was flagged. Null when `detected` is true. */
  reason: NotDetectedReason | null;
}

export interface DetectionConfig {
  windowSize: number;
  dominantThreshold: number;
  baselineMultiplier: number;
  watchedCategories: string[];
  /**
   * Reels older than the window, newest first, for the clustering estimate.
   * May span earlier sessions. Defaults to `recentEvents` beyond the window.
   */
  clusteringHistory?: ReelEvent[];
  /** Overrides for simulation and tests; production uses the constants. */
  alpha?: number;
  clustering?: number;
  minChargedSample?: number;
}

/**
 * Per-check significance level for the concentration test.
 *
 * Detection runs after every reel on overlapping windows, so a nominal 5% per
 * check would alarm in most long sessions by chance alone. This value was
 * chosen with scripts/simulate-detector.mjs (tuning seed) and then checked on a
 * separate seed: with the default 30-reel window, a 100-reel session drawn from
 * an unchanged feed alarms in under 5% of sessions across the simulated
 * stationary mixes (5–60% charged), while most sudden shifts are still caught.
 * See docs/implementation/06_DETECTOR_VALIDATION.md for the tradeoff table.
 */
export const DETECTION_ALPHA = 0.01;

function logBeta(a: number, b: number): number {
  return lgamma(a) + lgamma(b) - lgamma(a + b);
}

// Lanczos approximation; exact enough (≈1e-10 relative) for tail sums of n ≤ 50.
const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
];
function lgamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  x -= 1;
  let a = LANCZOS[0]!;
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += LANCZOS[i]! / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/**
 * P(X ≥ k) for X ~ BetaBinomial(n, a, b).
 *
 * The window's count of one category is binomial given the true rate, and the
 * true rate is uncertain: the baseline estimates it from a finite history. A
 * Beta(a, b) posterior over that rate, integrated out, gives the beta-binomial
 * predictive. A thin baseline therefore makes a window *less* surprising than
 * a plain binomial would, which is the honest direction to err.
 */
export function betaBinomialTail(k: number, n: number, a: number, b: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let tail = 0;
  for (let x = k; x <= n; x++) {
    const logChoose = lgamma(n + 1) - lgamma(x + 1) - lgamma(n - x + 1);
    tail += Math.exp(logChoose + logBeta(x + a, n - x + b) - logBeta(a, b));
  }
  return Math.min(1, Math.max(0, tail));
}

/**
 * Multiplicity-adjusted p-value for "this category is over-represented in the
 * window relative to this user's baseline".
 *
 * - k of n charged window reels belong to the category;
 * - the baseline says its share among charged reels is `baselineShare`,
 *   estimated from `baselineSample` charged reels (uniform prior);
 * - the category was picked as the window's dominant one out of the watched
 *   list, so the p-value is Bonferroni-multiplied by that list's length.
 */
export function concentrationPValue(
  k: number,
  n: number,
  baselineShare: number,
  baselineSample: number,
  comparisons: number,
): number {
  const a = baselineShare * baselineSample + 1;
  const b = (1 - baselineShare) * baselineSample + 1;
  // k may be fractional after a clustering discount (see effectiveCounts):
  // interpolate between the neighbouring whole counts rather than rounding,
  // which would move the share.
  const lo = Math.floor(k);
  const frac = k - lo;
  const tail =
    frac === 0
      ? betaBinomialTail(lo, n, a, b)
      : (1 - frac) * betaBinomialTail(lo, n, a, b) + frac * betaBinomialTail(lo + 1, n, a, b);
  return Math.min(1, tail * Math.max(1, comparisons));
}

/** Upper bound on the estimated clustering, so one long run cannot zero the sample. */
export const MAX_CLUSTERING = 0.8;

/**
 * How strongly this feed repeats emotional categories back to back: the
 * estimated lag-1 autocorrelation of "this reel is in category c", pooled over
 * the charged categories.
 *
 * Feeds are not independent draws. A recommender that just served a sad reel
 * is more likely to serve another, so categories arrive in runs even when
 * their shares have not changed. The significance test assumes independent
 * reels; fed a clustered sequence it treats a run of six sad reels as six
 * pieces of evidence when it is closer to two, and alarms far more often than
 * alpha promises.
 *
 * Three choices, each forced by a failure of the simpler version:
 * - Estimated from reels OLDER than the window under test (`history`), never
 *   from the window. Otherwise the loop being judged reads as clustering and
 *   discounts itself.
 * - On the charged-category indicators only. An estimate over every category
 *   let food and comedy arriving in runs discount a genuine breakup loop.
 * - Pooled across charged categories, so a rare category (breakup at 1%) is
 *   not estimated from a handful of reels.
 *
 * For each category, near agreement (adjacent readable reels) is compared
 * with far agreement (4–8 apart). Clustering fades within a few reels (ρ^k),
 * while a genuine change in the mix makes near and far pairs agree equally.
 * For a chain that repeats its last category with probability ρ, the pooled
 * Σ(near − far) / Σ(1 − far) recovers ρ.
 *
 * With too little history (fewer than MIN_FAR_PAIRS far pairs) nothing is
 * estimated and no discount is applied — the pre-1.3 behaviour.
 *
 * With `only`, the same estimate for that one category.
 *
 * Returns 0 for independent-looking history, up to MAX_CLUSTERING.
 */
export function feedClustering(history: ReelEvent[], only?: string): number {
  const readable: string[] = [];
  for (const event of history.slice(0, CLUSTERING_HISTORY)) {
    if (event.category !== null) readable.push(event.category);
  }
  const n = readable.length;
  let farPairs = 0;
  for (let lag = FAR_LAG_MIN; lag <= FAR_LAG_MAX; lag++) farPairs += Math.max(0, n - lag);
  if (farPairs < MIN_FAR_PAIRS) return 0;

  let excess = 0;
  let room = 0;
  for (const category of only ? [only] : new Set(readable)) {
    if (!isCharged(category)) continue;
    const agreeAt = (lag: number): number => {
      let agree = 0;
      for (let i = lag; i < n; i++) {
        if ((readable[i] === category) === (readable[i - lag] === category)) agree++;
      }
      return agree / (n - lag);
    };
    let farAgree = 0;
    for (let lag = FAR_LAG_MIN; lag <= FAR_LAG_MAX; lag++) farAgree += agreeAt(lag);
    const far = farAgree / (FAR_LAG_MAX - FAR_LAG_MIN + 1);
    excess += agreeAt(1) - far;
    room += 1 - far;
  }
  if (room <= 0) return 0;
  return Math.min(MAX_CLUSTERING, Math.max(0, excess / room));
}

/** How many dependent reels carry the information of one independent reel. */
const inflation = (rho: number): number => (1 + rho) / (1 - rho);

/**
 * The clustering that applies to one category: halfway between what the whole
 * feed shows and what this category shows by itself, and never less than the
 * whole feed shows.
 *
 * The pooled estimate misses a category that arrives in runs while the others
 * do not. That is what correlated mistakes look like: a trend whose wording is
 * misread as sad gives several "sad" labels in a row, again and again, in a
 * feed that has not changed. If this person's sad labels have always come in
 * runs, another run is not news.
 *
 * Halfway, because a rare category's own estimate rests on a handful of
 * reels. Using it alone, or the larger of the two, silenced many genuine loops.
 * Never less, because with a short history an estimate of nearly nothing would
 * otherwise halve a discount the whole feed supports
 * (docs/reminder-reliability.md). The average is taken of the inflations and
 * turned back into a ρ, so effectiveCounts and the log keep one scale.
 */
export function categoryClustering(history: ReelEvent[], category: string): number {
  const feed = feedClustering(history);
  const mean = (inflation(feed) + inflation(feedClustering(history, category))) / 2;
  return Math.max(feed, (mean - 1) / (mean + 1));
}

/** Reels of history (older than the window) the clustering estimate may use. */
export const CLUSTERING_HISTORY = 600;

export function selectClusteringHistory(recent: ReelEvent[], latest: ReelEvent[]): ReelEvent[] {
  const inWindow = new Set(recent.map((event) => event.id));
  const oldest = recent.at(-1)?.startedAt ?? Infinity;
  return latest.filter((event) => event.startedAt <= oldest && !inWindow.has(event.id))
    .slice(0, CLUSTERING_HISTORY);
}
/** Lags treated as "far": clustering of ρ ≤ 0.5 has faded below 7% by lag 4. */
const FAR_LAG_MIN = 4;
const FAR_LAG_MAX = 8;
/**
 * Far pairs needed before clustering is estimated at all: about 40 readable
 * reels of history.
 */
export const MIN_FAR_PAIRS = 160;

/**
 * Shrinks a count and its sample to what they are worth as independent draws.
 *
 * For a Markov chain that repeats its last state with probability ρ, the
 * variance of a category count is inflated by (1 + ρ) / (1 − ρ), so n
 * clustered reels carry the information of n(1 − ρ) / (1 + ρ) independent
 * ones. n is rounded to a whole sample and k is scaled to keep the observed
 * share EXACTLY as it was; k is left fractional on purpose. Rounding it as
 * well pushed the share up about half the time (14 of 23 became 8 of 12,
 * 61% → 67%), which leaked false alarms straight back in.
 */
export function effectiveCounts(k: number, n: number, rho: number): { k: number; n: number } {
  if (rho <= 0 || n <= 0) return { k, n };
  const nEff = Math.max(1, Math.round((n * (1 - rho)) / (1 + rho)));
  return { k: (k * nEff) / n, n: nEff };
}

/**
 * Share of each category among CLASSIFIED reels.
 *
 * Unclassified reels are excluded from the denominator rather than counted as
 * a category. Including them would dilute every share by however much of the
 * feed happens to be text-free that day, so the same run of sad reels would
 * or would not trip the threshold depending on how many dance clips sat
 * between them.
 */
export function categoryShares(counts: Record<string, number>): {
  shares: Record<string, number>;
  classified: number;
} {
  let classified = 0;
  for (const [category, n] of Object.entries(counts)) {
    if (category === UNCLASSIFIED) continue;
    classified += n;
  }

  const shares: Record<string, number> = {};
  if (classified > 0) {
    for (const [category, n] of Object.entries(counts)) {
      if (category === UNCLASSIFIED) continue;
      shares[category] = n / classified;
    }
  }
  return { shares, classified };
}

/**
 * Share of each CHARGED category among charged reels only.
 *
 * This is the denominator that makes detection work on a real feed. Most
 * reels are topical (comedy, food, cricket) or neutral — content with no
 * emotional register. Counting those toward the denominator meant a genuine
 * breakup loop of 5-in-15 reels read as 33%, far below any threshold, so the
 * detector was effectively disabled on any normal feed. Asking instead
 * "among the emotional reels, is one register dominating?" is the question
 * actually worth answering, and topics and neutral drop out of it the same
 * way unclassified always has.
 */
export function chargedShares(counts: Record<string, number>): {
  shares: Record<string, number>;
  charged: number;
} {
  let charged = 0;
  for (const [category, n] of Object.entries(counts)) {
    if (isCharged(category)) charged += n;
  }

  const shares: Record<string, number> = {};
  if (charged > 0) {
    for (const [category, n] of Object.entries(counts)) {
      if (isCharged(category)) shares[category] = n / charged;
    }
  }
  return { shares, charged };
}

function countCategories(events: ReelEvent[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const event of events) {
    const key = event.category ?? UNCLASSIFIED;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/**
 * The user's trailing counts per category, pooled across the given days.
 *
 * Pooled rather than averaged per-day so a day with three reels does not
 * carry the same weight as a day with three hundred.
 */
function pooledBaseline(aggregates: DailyAggregate[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const day of aggregates) {
    for (const [category, n] of Object.entries(day.categoryBreakdown)) {
      totals[category] = (totals[category] ?? 0) + n;
    }
  }
  return totals;
}

/**
 * The same counts, each day scaled by how recent it is.
 *
 * Still pooled, so a heavy day outweighs a quiet one — that property is why
 * the baseline is counts-based in the first place, and decay multiplies it
 * rather than replacing it. A day's weight halves every
 * BASELINE_HALF_LIFE_DAYS.
 *
 * `reference` is the moment being judged; ages are measured in whole local
 * days back from it, so a day's weight does not drift over the hours of a
 * session.
 */
function decayedBaseline(
  aggregates: DailyAggregate[],
  reference: number,
): Record<string, number> {
  const todayKey = localDateKey(reference);
  const totals: Record<string, number> = {};

  for (const day of aggregates) {
    const age = daysBetweenKeys(day.date, todayKey);
    // A future-dated aggregate means a clock change, not a prediction. Weight
    // it as today rather than trusting a negative age to behave.
    const weight = Math.pow(0.5, Math.max(0, age) / BASELINE_HALF_LIFE_DAYS);
    for (const [category, n] of Object.entries(day.categoryBreakdown)) {
      totals[category] = (totals[category] ?? 0) + n * weight;
    }
  }
  return totals;
}

/** Whole local days from `fromKey` to `toKey`, both `YYYY-MM-DD`. */
function daysBetweenKeys(fromKey: string, toKey: string): number {
  const from = localDayRange(fromKey).from;
  const to = localDayRange(toKey).from;
  // Rounded because a DST transition leaves a 23- or 25-hour day in the span.
  return Math.round((to - from) / DAY_MS);
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function baselineShares(aggregates: DailyAggregate[]): {
  shares: Record<string, number>;
  classified: number;
} {
  return categoryShares(pooledBaseline(aggregates));
}

/**
 * Trailing charged-only shares — the baseline dominance is measured against.
 *
 * The returned `charged` count is deliberately the RAW total, not the decayed
 * one, while the shares come from the decayed counts. The two numbers answer
 * different questions: the shares are "what does this person's emotional diet
 * look like lately", where recency matters, and the count is "is there enough
 * history here to say anything at all", where it does not. Decaying the sample
 * guard would make MIN_BASELINE_SAMPLE mean something different depending on
 * when the reels happened to land.
 */
export function chargedBaselineShares(
  aggregates: DailyAggregate[],
  reference: number = Date.now(),
): {
  shares: Record<string, number>;
  charged: number;
} {
  const { shares } = chargedShares(decayedBaseline(aggregates, reference));
  const { charged } = chargedShares(pooledBaseline(aggregates));
  return { shares, charged };
}

/** Shared readiness rule for dashboard controls and their progress labels. */
export function baselineStatus(aggregates: DailyAggregate[], now = Date.now()) {
  const today = localDateKey(now);
  const from = localDateKey(startOfLocalDayBefore(now, BASELINE_WINDOW_DAYS));
  const days = aggregates.filter(
    (day) => day.date >= from && day.date < today && day.totalReels > 0,
  );
  const sample = chargedBaselineShares(days, now).charged;
  return {
    days: days.length,
    sample,
    ready: days.length >= MIN_BASELINE_DAYS && sample >= MIN_BASELINE_SAMPLE,
  };
}

function dominantOf(
  shares: Record<string, number>,
): { category: string; share: number } | null {
  let best: { category: string; share: number } | null = null;
  // Object.entries order is insertion order, which is not meaningful here, so
  // ties are broken alphabetically to keep the result deterministic.
  for (const [category, share] of Object.entries(shares).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (!best || share > best.share) best = { category, share };
  }
  return best;
}

const EMPTY: Omit<PatternDetection, 'reason'> = {
  detected: false,
  trigger: null,
  streak: 0,
  windowCount: 0,
  recentCount: 0,
  category: null,
  share: 0,
  baselineShare: 0,
  ratio: 0,
  windowSample: 0,
  chargedSample: 0,
  baselineSample: 0,
};

/**
 * Decides whether the recent window is anomalous for this user.
 *
 * `recentEvents` should be the most recent `windowSize` reels; `baselineDays`
 * the daily aggregates the trailing rate is drawn from, excluding today so
 * the current session cannot raise the bar it is being measured against.
 */
export function detectPattern(
  recentEvents: ReelEvent[],
  baselineDays: DailyAggregate[],
  config: DetectionConfig,
  now: number = Date.now(),
): PatternDetection {
  baselineDays = baselineDays.filter((day) => day.totalReels > 0);
  if (baselineDays.length < MIN_BASELINE_DAYS) {
    return { ...EMPTY, reason: 'insufficient-history' };
  }

  const window = recentEvents.slice(0, config.windowSize);
  const counts = countCategories(window);
  const { classified: windowSample } = categoryShares(counts);

  if (windowSample < MIN_WINDOW_SAMPLE) {
    return { ...EMPTY, windowSample, reason: 'insufficient-window-sample' };
  }

  // Dominance is asked of the emotional slice only. Topics and neutral are
  // real content but not what intervention is about, so they leave the
  // denominator just as unclassified always has.
  const { shares, charged: chargedSample } = chargedShares(counts);
  const { shares: baseline, charged: baselineSample } = chargedBaselineShares(
    baselineDays,
    now,
  );

  if (baselineSample < MIN_BASELINE_SAMPLE) {
    return {
      ...EMPTY,
      windowSample,
      chargedSample,
      baselineSample,
      reason: 'insufficient-baseline-sample',
    };
  }

  if (chargedSample < (config.minChargedSample ?? MIN_CHARGED_SAMPLE)) {
    return {
      ...EMPTY,
      windowSample,
      chargedSample,
      baselineSample,
      reason: 'insufficient-charged-sample',
    };
  }

  const dominant = dominantOf(shares);
  if (!dominant) {
    return { ...EMPTY, windowSample, chargedSample, baselineSample, reason: 'not-dominant' };
  }

  const baselineShare = baseline[dominant.category] ?? 0;
  // A category absent from the baseline is infinitely above it. Reported as
  // Infinity rather than clamped so the log shows what actually happened.
  const ratio = baselineShare > 0 ? dominant.share / baselineShare : Infinity;

  const base = {
    trigger: null,
    // Carried on every row, fired or not: it is the evidence a streak-based
    // rule would have to be justified from. See the note above.
    streak: currentStreak(recentEvents, dominant.category),
    windowCount: counts[dominant.category] ?? 0,
    recentCount: recentCount(recentEvents, dominant.category),
    category: dominant.category,
    share: dominant.share,
    baselineShare,
    ratio,
    windowSample,
    chargedSample,
    baselineSample,
  };

  if (dominant.share < config.dominantThreshold) {
    return { ...base, detected: false, reason: 'not-dominant' };
  }

  // Checked after dominance so the log records how far above baseline an
  // unwatched category ran, which is what tells you whether the watched list
  // is set sensibly.
  if (!config.watchedCategories.includes(dominant.category)) {
    return { ...base, detected: false, reason: 'category-not-watched' };
  }

  if (ratio < config.baselineMultiplier) {
    return { ...base, detected: false, reason: 'within-baseline' };
  }

  // Effect size alone is not evidence: with five charged reels, three of one
  // category is 60% and happens by chance constantly. Require the window to be
  // improbable under the user's own baseline, corrected for picking the
  // dominant category and for checking after every reel (via the alpha).
  //
  // The test is on ALL readable reels, not just the charged slice: a jump in
  // how much of the feed is emotional at all is part of the evidence, and the
  // charged-only view discards it.
  const readableBaseline = categoryShares(decayedBaseline(baselineDays, now)).shares;
  const { classified: readableBaselineSample } = categoryShares(pooledBaseline(baselineDays));
  // Runs of the same category are partly the recommender repeating itself, not
  // independent evidence of a shift; discount them (see categoryClustering).
  // From reels older than the window: the current session beyond the window,
  // or earlier sessions when the caller supplies them (see feedClustering).
  const clustering = config.clustering ?? categoryClustering(
    config.clusteringHistory ?? recentEvents.slice(config.windowSize),
    dominant.category,
  );
  const effective = effectiveCounts(counts[dominant.category] ?? 0, windowSample, clustering);
  const pValue = concentrationPValue(
    effective.k,
    effective.n,
    readableBaseline[dominant.category] ?? 0,
    readableBaselineSample,
    config.watchedCategories.length,
  );
  if (pValue > (config.alpha ?? DETECTION_ALPHA)) {
    return { ...base, pValue, clustering, detected: false, reason: 'not-significant' };
  }

  return { ...base, pValue, clustering, detected: true, trigger: 'dominance', reason: null };
}

/** How many of the latest classified reels count toward "current" (see recentCount). */
export const FRESH_WINDOW = 5;

/**
 * Reels of `category` among the last FRESH_WINDOW classified reels, newest
 * first. Unclassified reels are skipped, as in currentStreak.
 */
export function recentCount(recentEvents: ReelEvent[], category: string): number {
  let seen = 0;
  let hits = 0;
  for (const event of recentEvents) {
    if (event.category === null) continue;
    if (++seen > FRESH_WINDOW) break;
    if (event.category === category) hits++;
  }
  return hits;
}

/**
 * Length of the current run of consecutive reels in `category`, counting back
 * from the most recent.
 *
 * Unclassified reels neither extend nor break a run: a text-free clip in the
 * middle of a stretch of breakup content is not evidence the stretch ended,
 * and treating it as a break would make streaks depend on how much of the
 * feed happens to be readable.
 */
export function currentStreak(recentEvents: ReelEvent[], category: string): number {
  let streak = 0;
  for (const event of recentEvents) {
    if (event.category === category) streak++;
    else if (event.category !== null) break;
  }
  return streak;
}
