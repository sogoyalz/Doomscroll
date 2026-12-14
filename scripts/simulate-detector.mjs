// Monte-Carlo validation of the shipped pattern detector.
//
//   node scripts/simulate-detector.mjs                 # final-validation seed, default config
//   node scripts/simulate-detector.mjs --calibrate     # sweep alpha × min charged sample (tuning seed)
//   node scripts/simulate-detector.mjs --json out.json # machine-readable results
//
// Runs the real detectPattern() from src/shared/patterns.ts. All feeds are
// synthetic; results describe the detector under these generative models,
// not real Instagram feeds. Calibration uses SEED_TUNE; the reported table
// uses SEED_FINAL so the chosen constants are not scored on the data that
// picked them.
import { writeFileSync } from 'node:fs';
import { loadModule } from './lib/sheet.mjs';

const P = await loadModule('src/shared/patterns.ts');
const D = await loadModule('src/shared/defaults.ts');
const I = await loadModule('src/shared/intervene.ts');
const SEED_TUNE = 20261213;
// --seed overrides the reported seed. 2.0 results were checked on a seed
// never used for tuning (20270114) in addition to the historical 9001.
const seedArg = process.argv.includes('--seed') ? Number(process.argv[process.argv.indexOf('--seed') + 1]) : NaN;
const SEED_FINAL = Number.isFinite(seedArg) ? seedArg : 9001;
const LADDER = D.DEFAULT_SETTINGS.interventionLevels;

const WATCHED = ['sad', 'breakup', 'anxious', 'angry'];
const CHARGED_MIX = { sad: 0.3, joyful: 0.15, motivational: 0.2, romantic: 0.2, breakup: 0.05, anxious: 0.05, angry: 0.05 };
const SAD_HEAVY = { sad: 0.45, romantic: 0.25, joyful: 0.1, motivational: 0.1, breakup: 0.1 };
const TOPICS = { neutral: 0.4, comedy: 0.3, music: 0.3 };
const UNCLASSIFIED = 0.24;
const NOTIFY_STREAK = 5;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Category distribution for a feed with `charged` share of readable reels. */
function distribution(charged, mix) {
  const readable = 1 - UNCLASSIFIED;
  const d = { unclassified: UNCLASSIFIED };
  for (const [c, p] of Object.entries(TOPICS)) d[c] = readable * (1 - charged) * p;
  for (const [c, p] of Object.entries(mix)) d[c] = readable * charged * p;
  return d;
}
function draw(dist, r) {
  let x = r() * Object.values(dist).reduce((a, b) => a + b, 0);
  for (const [c, p] of Object.entries(dist)) if ((x -= p) <= 0) return c;
  return Object.keys(dist).at(-1);
}

/** Shift the watched category `sad` to `share` of charged and raise charged share. */
function shifted(base, mix, sadShare, chargedBoost) {
  const others = Object.fromEntries(Object.entries(mix).filter(([c]) => c !== 'sad'));
  const rest = Object.values(others).reduce((a, b) => a + b, 0);
  const next = { sad: sadShare };
  for (const [c, p] of Object.entries(others)) next[c] = ((1 - sadShare) * p) / rest;
  return distribution(Math.min(0.9, base + chargedBoost), next);
}

function baseline(dist, r, days = 14, perDay = 120, now) {
  const out = [];
  for (let d = 1; d <= days; d++) {
    const breakdown = {};
    for (let i = 0; i < perDay; i++) {
      const c = draw(dist, r);
      breakdown[c] = (breakdown[c] ?? 0) + 1;
    }
    out.push({
      date: new Date(now - d * 86_400_000).toISOString().slice(0, 10),
      totalReels: perDay,
      totalMinutes: 30,
      avgReelsPerSec: 0,
      longestBingeMs: 0,
      categoryBreakdown: breakdown,
    });
  }
  return out;
}

/**
 * One scenario. `feedAt(i)` gives the distribution for reel i; `stick` is the
 * probability of repeating the previous category (autocorrelation, marginal
 * preserved); `noise` replaces a label with a random category.
 */
function run(scenario, config, seed, sessions) {
  const r = rng(seed);
  const now = Date.UTC(2026, 11, 13, 18);
  const cats = Object.keys(scenario.feedAt(0));
  let alarmed = 0, notified = 0, notifiedWindow = 0, detectedShift = 0, delays = [], checks = 0;
  const windowDelays = [];
  const t0 = performance.now();
  for (let s = 0; s < sessions; s++) {
    const days = baseline(scenario.baselineDist ?? scenario.feedAt(0), r, scenario.days ?? 14, scenario.perDay ?? 120, now);
    // An earlier session from the same feed: detection needs a week of
    // history, so a user it runs for always has one. Newest first.
    const baseFeed = scenario.baselineDist ?? scenario.feedAt(0);
    const prior = [];
    for (let i = 0, p = null; i < 120; i++) {
      const stickiness = scenario.stickTopics !== undefined
        ? (p in TOPICS ? scenario.stickTopics : 0)
        : (scenario.stick ?? 0);
      const c = p && r() < stickiness ? p : draw(baseFeed, r);
      p = c;
      prior.unshift({ category: c === 'unclassified' ? null : c });
    }
    const events = [];
    let prev = null, streakCat = null, streak = 0, fired = false, notify = false, firstAfterShift = null;
    let notifyWindow = false, firstReminderAfterShift = null;
    for (let i = 0; i < scenario.length; i++) {
      const forced = scenario.exactAfterShift && i >= scenario.shiftAt;
      const stickiness = scenario.stickTopics !== undefined
        ? (prev in TOPICS ? scenario.stickTopics : 0)
        : (scenario.stick ?? 0);
      let c = !forced && prev && r() < stickiness ? prev : draw(scenario.feedAt(i), r);
      prev = c;
      if (scenario.noise && r() < scenario.noise) c = cats[Math.floor(r() * cats.length)];
      const category = c === 'unclassified' ? null : c;
      events.unshift({ category });
      if (category) {
        streak = category === streakCat ? streak + 1 : 1;
        streakCat = category;
      }
      const result = P.detectPattern(events, days, {
        ...config,
        clusteringHistory: noPrior ? undefined : [...events.slice(config.windowSize), ...prior],
      }, now);
      checks++;
      if (result.detected && WATCHED.includes(result.category)) {
        fired = true;
        if (streakCat === result.category && streak >= NOTIFY_STREAK) notify = true;
        // The shipped 2.0 ladder (levelFor): an unbroken run OR enough reels
        // of the category anywhere in the window reaches the gentlest rung.
        if (I.levelFor(result.streak, result.windowCount, LADDER) !== null) {
          notifyWindow = true;
          if (scenario.shiftAt !== undefined && i >= scenario.shiftAt && firstReminderAfterShift === null) {
            firstReminderAfterShift = i - scenario.shiftAt;
          }
        }
        if (scenario.shiftAt !== undefined && i >= scenario.shiftAt && firstAfterShift === null) {
          firstAfterShift = i - scenario.shiftAt;
        }
      }
    }
    if (fired) alarmed++;
    if (notify) notified++;
    if (notifyWindow) notifiedWindow++;
    if (firstReminderAfterShift !== null) windowDelays.push(firstReminderAfterShift);
    if (firstAfterShift !== null) {
      detectedShift++;
      delays.push(firstAfterShift);
    }
  }
  delays.sort((a, b) => a - b);
  const rate = (k) => ({ rate: k / sessions, ci: wilson(k, sessions) });
  return {
    scenario: scenario.name,
    kind: scenario.shiftAt === undefined ? 'null' : 'shift',
    sessions,
    alarm: rate(alarmed),
    notify: rate(notified),
    notifyWindow: rate(notifiedWindow),
    medianReminderDelayReels: windowDelays.length
      ? windowDelays.sort((a, b) => a - b)[Math.floor(windowDelays.length / 2)]
      : null,
    detection: scenario.shiftAt === undefined ? null : rate(detectedShift),
    medianDelayReels: delays.length ? delays[Math.floor(delays.length / 2)] : null,
    usPerCheck: ((performance.now() - t0) * 1000) / checks,
  };
}

function wilson(k, n, z = 1.96) {
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n);
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
}

const stationary = (charged, mix = CHARGED_MIX, extra = {}) => ({
  name: `stationary ${Math.round(charged * 100)}% charged${extra.label ?? ''}`,
  length: extra.length ?? 100,
  feedAt: () => distribution(charged, mix),
  ...extra,
});
const shift = (name, base, shape) => ({
  name,
  length: 100,
  shiftAt: 30,
  baselineDist: distribution(base, CHARGED_MIX),
  feedAt: (i) => shape(i),
});

export const SCENARIOS = [
  stationary(0.05),
  stationary(0.13),
  stationary(0.2),
  stationary(0.3),
  stationary(0.4, SAD_HEAVY, { label: ', sad-heavy' }),
  stationary(0.6),
  stationary(0.3, { sad: 1 / 7, joyful: 1 / 7, motivational: 1 / 7, romantic: 1 / 7, breakup: 1 / 7, anxious: 1 / 7, angry: 1 / 7 }, { label: ', uniform mix' }),
  stationary(0.3, CHARGED_MIX, { label: ', sticky ρ=0.3', stick: 0.3 }),
  stationary(0.13, CHARGED_MIX, { label: ', sticky ρ=0.3', stick: 0.3 }),
  stationary(0.3, CHARGED_MIX, { label: ', sticky ρ=0.5', stick: 0.5 }),
  stationary(0.3, CHARGED_MIX, { label: ', 10% label noise', noise: 0.1 }),
  stationary(0.3, CHARGED_MIX, { label: ', 30-reel sessions', length: 30 }),
  stationary(0.3, CHARGED_MIX, { label: ', sparse baseline (7d×20)', days: 7, perDay: 20 }),
  shift('sudden shift 13%→33% charged, sad 30%→75%', 0.13, (i) =>
    i < 30 ? distribution(0.13, CHARGED_MIX) : shifted(0.13, CHARGED_MIX, 0.75, 0.2)),
  shift('sudden shift 30%→50% charged, sad 30%→75%', 0.3, (i) =>
    i < 30 ? distribution(0.3, CHARGED_MIX) : shifted(0.3, CHARGED_MIX, 0.75, 0.2)),
  shift('gradual shift over 50 reels to sad 75%', 0.13, (i) => {
    const f = Math.min(1, Math.max(0, (i - 30) / 50));
    return shifted(0.13, CHARGED_MIX, 0.3 + 0.45 * f, 0.2 * f);
  }),
  shift('temporary spike, 15 reels', 0.13, (i) =>
    i >= 30 && i < 45 ? shifted(0.13, CHARGED_MIX, 0.8, 0.3) : distribution(0.13, CHARGED_MIX)),
  shift('mild shift sad 30%→50%', 0.13, (i) =>
    i < 30 ? distribution(0.13, CHARGED_MIX) : shifted(0.13, CHARGED_MIX, 0.5, 0.1)),
  // A real loop inside a feed whose TOPICS arrive in runs (review finding):
  // clustering of food/comedy must not discount a breakup loop.
  ...[0, 0.3, 0.5].flatMap((stickTopics) => [6, 8].map((run) => ({
    name: `${run}-reel breakup loop, topics sticky ${stickTopics}`,
    length: 110 + run,
    shiftAt: 110,
    exactAfterShift: true,
    stickTopics,
    baselineDist: distribution(0.3, CHARGED_MIX),
    feedAt: (i) => (i < 110 ? distribution(0.3, CHARGED_MIX) : { breakup: 1 }),
  }))),
  {
    ...shift('sudden shift 13%→33%, sticky ρ=0.3', 0.13, (i) =>
      i < 30 ? distribution(0.13, CHARGED_MIX) : shifted(0.13, CHARGED_MIX, 0.75, 0.2)),
    stick: 0.3,
  },
  // Added for 2.0 (independent of everything tuned before): conditions a
  // real feed produces that the original table did not cover.
  stationary(0.3, CHARGED_MIX, { label: ', 15-reel sessions', length: 15 }),
  stationary(0.3, CHARGED_MIX, { label: ', 25% label noise', noise: 0.25 }),
  stationary(0.3, CHARGED_MIX, { label: ', cold start (6 days)', days: 6 }),
  stationary(0.2, SAD_HEAVY, { label: ', sad-heavy, sticky ρ=0.4', stick: 0.4 }),
  {
    ...shift('abrupt shift 20%→60% charged, sad 30%→60%', 0.2, (i) =>
      i < 30 ? distribution(0.2, CHARGED_MIX) : shifted(0.2, CHARGED_MIX, 0.6, 0.4)),
  },
  {
    ...shift('sudden shift 13%→33%, 25% label noise', 0.13, (i) =>
      i < 30 ? distribution(0.13, CHARGED_MIX) : shifted(0.13, CHARGED_MIX, 0.75, 0.2)),
    noise: 0.25,
  },
];

const args = process.argv.slice(2);
const argValue = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
// The shipped defaults, so the table describes what users actually run.
const base = {
  windowSize: Number(argValue('--window')) || D.DEFAULT_SETTINGS.patternWindowSize,
  dominantThreshold: D.DEFAULT_SETTINGS.patternDominantThreshold,
  baselineMultiplier: D.DEFAULT_SETTINGS.patternBaselineMultiplier,
  watchedCategories: WATCHED,
};
const only = argValue('--only') ? new RegExp(argValue('--only')) : null;
// Without an earlier session (a worst case the extension never reaches, since
// detection needs a week of history): clustering is estimated from the
// current session beyond the window only.
const noPrior = args.includes('--no-prior');

if (args.includes('--windows')) {
  const subset = SCENARIOS.filter((s) => /stationary (13|30|40)% charged($|, sad)|sudden shift 13|gradual/.test(s.name));
  for (const windowSize of [15, 20, 30]) {
    for (const alpha of [0.01, 0.005]) {
      const cells = subset.map((s) => {
        const r = run(s, { ...base, windowSize, alpha }, SEED_TUNE, 400);
        return (r.kind === 'null' ? `FA ${(100 * r.alarm.rate).toFixed(1)}%` : `DET ${(100 * r.detection.rate).toFixed(1)}% d${r.medianDelayReels}`).padEnd(18);
      });
      console.log(`window ${windowSize} alpha ${alpha}`.padEnd(24) + cells.join(''));
    }
  }
} else if (args.includes('--calibrate')) {
  const subset = SCENARIOS.filter((s) => /stationary (13|30|40)% charged($|, sad)|sudden shift 13|mild/.test(s.name));
  console.log('alpha     minCharged  ' + subset.map((s) => s.name.slice(0, 22).padEnd(24)).join(''));
  for (const minChargedSample of [5, 8, 10]) {
    for (const alpha of [1, 0.05, 0.01, 0.005, 0.002, 0.001]) {
      const cells = subset.map((s) => {
        const r = run(s, { ...base, alpha, minChargedSample }, SEED_TUNE, 600);
        return (r.kind === 'null' ? `FA ${(100 * r.alarm.rate).toFixed(1)}%` : `DET ${(100 * r.detection.rate).toFixed(1)}%`).padEnd(24);
      });
      console.log(`${String(alpha).padEnd(10)}${String(minChargedSample).padEnd(12)}${cells.join('')}`);
    }
  }
} else {
  const sessions = Number(args[args.indexOf('--sessions') + 1]) || 2000;
  const legacy = args.includes('--legacy');
  const config = legacy ? { ...base, alpha: 1, minChargedSample: 5 } : base;
  const results = SCENARIOS.filter((s) => !only || only.test(s.name)).map((s) => run(s, config, SEED_FINAL, sessions));
  const pct = (x) => `${(100 * x.rate).toFixed(1)}% [${(100 * x.ci[0]).toFixed(1)}–${(100 * x.ci[1]).toFixed(1)}]`;
  console.log(`config: ${legacy ? 'LEGACY (no significance gate)' : `alpha=${P.DETECTION_ALPHA}, minCharged=${P.MIN_CHARGED_SAMPLE}`} · window ${base.windowSize} · seed ${SEED_FINAL} · ${sessions} sessions/scenario`);
  console.log('scenario'.padEnd(46) + 'sessions alarmed'.padEnd(26) + 'reminder: run≥5 (1.3)'.padEnd(26) + 'reminder: 2.0 ladder'.padEnd(26) + 'shift detected'.padEnd(26) + 'median delay  reminder delay  µs/check');
  for (const r of results) {
    console.log(
      r.scenario.padEnd(46) + pct(r.alarm).padEnd(26) + pct(r.notify).padEnd(26) + pct(r.notifyWindow).padEnd(26) +
        (r.detection ? pct(r.detection) : '—').padEnd(26) + String(r.medianDelayReels ?? '—').padEnd(14) +
        String(r.medianReminderDelayReels ?? '—').padEnd(15) + r.usPerCheck.toFixed(1),
    );
  }
  const out = args[args.indexOf('--json') + 1];
  if (args.includes('--json') && out) writeFileSync(out, JSON.stringify({ legacy, seed: SEED_FINAL, sessions, results }, null, 2));
}
