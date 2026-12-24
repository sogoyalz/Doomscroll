// How often the personalized reminder fires, on what evidence, and at what cost.
//
//   node scripts/reminder-tradeoff.mjs --split dev              # development scenarios, dev seed
//   node scripts/reminder-tradeoff.mjs --split validation       # held-out scenarios, held-out seed
//   node scripts/reminder-tradeoff.mjs --split dev --json out.json
//
// Unlike simulate-detector.mjs, which asks "did detection fire in a 100-reel
// session", this follows the whole reminder path a user experiences:
//
//   detectPattern → levelFor → decideIntervention (once per level per
//   session, cooldowns that survive across sessions) → recordFired
//
// over several sessions per simulated user, with session lengths drawn from a
// distribution rather than fixed, missing and wrong classifications applied
// to the baseline as well as the feed (the baseline is built from the same
// classifier output), and a clock (seconds per reel, gaps between sessions).
//
// Every rate is printed with its denominator. Rules are compared on the SAME
// simulated feeds, so differences between them are not sampling noise in the
// feeds themselves.
//
// The dev split is the only one any rule was chosen on. The validation split
// uses different feed parameters and a different seed, and is meant to be run
// once per candidate after the choice is made. All feeds are synthetic: the
// numbers describe the reminder logic under these generative models, not real
// Instagram feeds or real people.
import { writeFileSync } from 'node:fs';
import { loadModule } from './lib/sheet.mjs';

const P = await loadModule('src/shared/patterns.ts');
const D = await loadModule('src/shared/defaults.ts');
const I = await loadModule('src/shared/intervene.ts');

const args = process.argv.slice(2);
const argValue = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const SPLIT = argValue('--split') ?? 'dev';
const USERS = Number(argValue('--users')) || 400;
const SESSIONS_PER_USER = 5;

// Seeds. DEV is used for development only. VALIDATION was fixed before any
// result on it was seen and differs from every seed used elsewhere
// (20261213 tuning, 9001 and 20270114 final checks in simulate-detector).
const SEEDS = { dev: 31_415_926, validation: 27_182_818 };

const WATCHED = ['sad', 'breakup', 'anxious', 'angry'];
const TOPICS = { neutral: 0.4, comedy: 0.3, music: 0.3 };
const CHARGED_MIX = { sad: 0.3, joyful: 0.15, motivational: 0.2, romantic: 0.2, breakup: 0.05, anxious: 0.05, angry: 0.05 };
const ALL = [...Object.keys(TOPICS), ...Object.keys(CHARGED_MIX)];
const SETTINGS = { ...D.DEFAULT_SETTINGS, interventionEnabled: true, watchedCategories: WATCHED };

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
function draw(dist, r) {
  let x = r() * Object.values(dist).reduce((a, b) => a + b, 0);
  for (const [c, p] of Object.entries(dist)) if ((x -= p) <= 0) return c;
  return Object.keys(dist).at(-1);
}
/** Readable feed: topics vs charged, before missing labels are applied. */
function feed(charged, sadShare = CHARGED_MIX.sad, focus = 'sad') {
  const others = Object.fromEntries(Object.entries(CHARGED_MIX).filter(([c]) => c !== focus));
  const rest = Object.values(others).reduce((a, b) => a + b, 0);
  const mix = { [focus]: sadShare };
  for (const [c, p] of Object.entries(others)) mix[c] = ((1 - sadShare) * p) / rest;
  const d = {};
  for (const [c, p] of Object.entries(TOPICS)) d[c] = (1 - charged) * p;
  for (const [c, p] of Object.entries(mix)) d[c] = (d[c] ?? 0) + charged * p;
  return d;
}
function lognormalLength(r, median, sigma, min = 5, max = 400) {
  const u = Math.max(1e-9, r()), v = r();
  const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return Math.round(Math.min(max, Math.max(min, median * Math.exp(sigma * z))));
}

/**
 * What the classifier reports for a reel whose true category is `truth`:
 * missing (null) with probability `missing`, a uniformly wrong category with
 * probability `wrong`, otherwise correct.
 */
function observe(truth, profile, r) {
  if (r() < profile.missing) return null;
  if (r() < profile.wrong) {
    const others = ALL.filter((c) => c !== truth);
    return others[Math.floor(r() * others.length)];
  }
  return truth;
}

function baselineDays(profile, r, now) {
  const out = [];
  for (let d = 1; d <= profile.days; d++) {
    const breakdown = {};
    let prev = null;
    for (let i = 0; i < profile.perDay; i++) {
      const truth = prev && r() < profile.stick ? prev : draw(feed(profile.charged), r);
      prev = truth;
      const seen = observe(truth, profile, r) ?? 'unclassified';
      breakdown[seen] = (breakdown[seen] ?? 0) + 1;
    }
    out.push({
      date: new Date(now - d * 86_400_000).toISOString().slice(0, 10),
      totalReels: profile.perDay, totalMinutes: 30, avgReelsPerSec: 0, longestBingeMs: 0,
      categoryBreakdown: breakdown,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Rules compared. All share the detector; they differ in what earns a reminder.

/** Classified reels among the last `n`, and how many are `category`. */
function recentSupport(events, category, n) {
  let seen = 0, hits = 0;
  for (const e of events) {
    if (e.category === null) continue;
    if (++seen > n) break;
    if (e.category === category) hits++;
  }
  return hits;
}

export const RULES = {
  /** 1.3: an unbroken run of 5 (unclassified reels neither extend nor break it). */
  'run-only (1.3)': (det) => I.levelForStreak(det.streak, SETTINGS.interventionLevels),
  /** 1.4: run, or 5 of the category anywhere in the 30-reel window. */
  'window count (1.4)': (det) => I.levelFor(det.streak, det.windowCount, SETTINGS.interventionLevels),
  /**
   * Candidate: the window-count rung also needs the pattern to be current —
   * at least 2 of the last 5 classified reels in the category.
   */
  'window count + recent 2/5': (det, events) => {
    const byRun = I.levelForStreak(det.streak, SETTINGS.interventionLevels);
    if (byRun) return byRun;
    return det.windowCount >= SETTINGS.interventionLevels.notifyAfterStreak &&
      recentSupport(events, det.category, 5) >= 2 ? 'notify' : null;
  },
  /**
   * The production rule as shipped in 1.5: levelFor with the detector's own
   * recentCount. Must reproduce the candidate above exactly; a difference
   * means the shipped code is not the rule that was evaluated.
   */
  'shipped 1.5 (levelFor + recentCount)': (det) =>
    I.levelFor(det.streak, det.windowCount, SETTINGS.interventionLevels, det.recentCount),
};

// ---------------------------------------------------------------------------
// Scenarios. `phase(i, len, r)` returns the true-feed distribution for reel i
// and whether that reel is inside a genuine shift (`inShift`).

const stationary = (name, profile) => ({ name, kind: 'null', profile, phase: () => ({ dist: feed(profile.charged) }) });
const shiftAt = (name, profile, startFrac, toCharged, toSad, opts = {}) => ({
  name, kind: 'shift', profile, ...opts,
  phase: (i, len) => {
    const start = Math.floor(len * startFrac);
    const end = opts.lastsReels !== undefined ? start + opts.lastsReels : Infinity;
    if (i < start || i >= end) return { dist: feed(profile.charged), start, end };
    if (opts.rampReels) {
      const f = Math.min(1, (i - start + 1) / opts.rampReels);
      return { dist: feed(profile.charged + (toCharged - profile.charged) * f, CHARGED_MIX.sad + (toSad - CHARGED_MIX.sad) * f), inShift: true, start, end };
    }
    return { dist: feed(toCharged, toSad), inShift: true, start, end };
  },
});
const loop = (name, profile, runLength, category = 'breakup') => ({
  name, kind: 'shift', profile, exact: true,
  phase: (i, len) => {
    const start = Math.max(0, len - runLength);
    return i >= start ? { dist: { [category]: 1 }, inShift: true, start, end: Infinity } : { dist: feed(profile.charged), start, end: Infinity };
  },
});

function scenarios(split) {
  // Profiles differ between the splits on purpose: the validation profiles
  // were never seen while choosing a rule.
  const P0 = split === 'dev'
    ? { charged: 0.15, missing: 0.24, wrong: 0.05, stick: 0, days: 14, perDay: 120, median: 40, sigma: 0.7 }
    : { charged: 0.22, missing: 0.32, wrong: 0.08, stick: 0, days: 10, perDay: 90, median: 55, sigma: 0.8 };
  const with_ = (over) => ({ ...P0, ...over });
  const heavy = split === 'dev' ? 0.3 : 0.35;
  return [
    stationary('stationary, typical feed', P0),
    stationary('stationary, emotionally heavy feed', with_({ charged: heavy })),
    stationary('stationary, recommender repeats itself (ρ=0.4)', with_({ stick: 0.4 })),
    stationary(`stationary, many missing labels (${split === 'dev' ? 45 : 50}%)`, with_({ missing: split === 'dev' ? 0.45 : 0.5 })),
    stationary(`stationary, ${split === 'dev' ? 15 : 20}% wrong labels`, with_({ wrong: split === 'dev' ? 0.15 : 0.2 })),
    stationary('stationary, short sessions (median 12)', with_({ median: 12, sigma: 0.5 })),
    shiftAt('sudden shift to sad-heavy', P0, 0.3, P0.charged + 0.2, 0.75),
    shiftAt('sudden shift, repeating recommender (ρ=0.4)', with_({ stick: 0.4 }), 0.3, P0.charged + 0.2, 0.75),
    shiftAt(`gradual shift over ${split === 'dev' ? 40 : 60} reels`, P0, 0.2, P0.charged + 0.2, 0.75, { rampReels: split === 'dev' ? 40 : 60 }),
    shiftAt('mild shift (sad 30%→50%)', P0, 0.3, P0.charged + 0.1, 0.5),
    // The pattern ends and the session goes on: reminders after the end are
    // late, and the question is how late.
    shiftAt(`pattern for ${split === 'dev' ? 12 : 15} reels, then back to normal`, with_({ median: 80 }), 0.2, P0.charged + 0.3, 0.8, { lastsReels: split === 'dev' ? 12 : 15, endedPattern: true }),
    loop('true repetition: 8-reel breakup loop at the end', P0, 8),
    loop('true repetition: 6-reel breakup loop at the end', with_({ stick: 0.3 }), 6),
  ];
}

// ---------------------------------------------------------------------------

function simulate(scenario, seed) {
  const r = rng(seed);
  const names = Object.keys(RULES);
  const acc = Object.fromEntries(names.map((n) => [n, {
    sessionsWithReminder: 0, remindersTotal: 0, preShiftSessions: 0, postShiftSessions: 0,
    delays: [], staleGap: [], staleNoneInLast10: 0, afterEnd: 0, afterEndGaps: [],
    viaWindow: 0, suppressed: { 'already-fired-this-session': 0, 'cooling-down': 0 },
    byPostShift: { '<20': [0, 0], '20-49': [0, 0], '50+': [0, 0] },
  }]));
  let sessions = 0, reels = 0, checks = 0, detectedChecks = 0, eligibleShiftSessions = 0, endedSessions = 0;
  const lastLoopCheck = {};
  const now0 = Date.UTC(2026, 11, 14, 9);

  for (let u = 0; u < USERS; u++) {
    const days = baselineDays(scenario.profile, r, now0);
    const state = Object.fromEntries(names.map((n) => [n, { lastFiredAt: {}, sessionId: null, firedInSession: [] }]));
    let clock = now0;
    const history = []; // newest first, earlier sessions of this user
    for (let s = 0; s < SESSIONS_PER_USER; s++) {
      const len = scenario.exact
        ? Math.max(scenario.profile.median, 30)
        : lognormalLength(r, scenario.profile.median, scenario.profile.sigma);
      const sessionId = `u${u}s${s}`;
      sessions++;
      const events = [];
      let prev = null, start = null, end = Infinity;
      const fired = Object.fromEntries(names.map((n) => [n, { pre: false, post: false, any: false, firstDelay: null }]));
      let lastCategoryIndex = {};
      for (let i = 0; i < len; i++) {
        const ph = scenario.phase(i, len, r);
        start = ph.start ?? null; end = ph.end ?? Infinity;
        const truth = !ph.inShift || !scenario.exact
          ? (prev && r() < scenario.profile.stick ? prev : draw(ph.dist, r))
          : draw(ph.dist, r);
        prev = truth;
        const category = scenario.exact && ph.inShift ? truth : observe(truth, scenario.profile, r);
        clock += 4_000 + Math.floor(r() * 8_000);
        events.unshift({ id: `${sessionId}-${i}`, category, startedAt: clock });
        if (category) lastCategoryIndex[category] = i;
        reels++;
        const det = P.detectPattern(events, days, {
          windowSize: SETTINGS.patternWindowSize,
          dominantThreshold: SETTINGS.patternDominantThreshold,
          baselineMultiplier: SETTINGS.patternBaselineMultiplier,
          watchedCategories: WATCHED,
          clusteringHistory: [...events.slice(SETTINGS.patternWindowSize), ...history].slice(0, P.CLUSTERING_HISTORY),
        }, clock);
        det.streak = det.category ? P.currentStreak(events, det.category) : 0;
        if (scenario.exact && i === len - 1) {
          const key = det.reason ?? 'detected';
          lastLoopCheck[key] = (lastLoopCheck[key] ?? 0) + 1;
        }
        checks++;
        if (det.detected) detectedChecks++;
        if (!det.detected) continue;
        for (const n of names) {
          const level = RULES[n](det, events);
          if (!level) continue;
          const st = state[n];
          const same = st.sessionId === sessionId;
          if (same && st.firedInSession.includes(level)) { acc[n].suppressed['already-fired-this-session']++; continue; }
          const last = st.lastFiredAt[level];
          if (last !== undefined && clock - last < I.cooldownFor(level, SETTINGS)) { acc[n].suppressed['cooling-down']++; continue; }
          state[n] = I.recordFired(st, level, sessionId, clock);
          const a = acc[n], f = fired[n];
          a.remindersTotal++;
          f.any = true;
          if (level === 'notify' && det.streak < SETTINGS.interventionLevels.notifyAfterStreak) a.viaWindow++;
          // Staleness: reels since the last reel of the reminded category
          // (0 = the reel that triggered it), and whether the last 10
          // classified reels contain none of it.
          a.staleGap.push(i - (lastCategoryIndex[det.category] ?? i));
          if (recentSupport(events, det.category, 10) === 0) a.staleNoneInLast10++;
          // A reminder after the pattern ended is late, not a detection of
          // it: counted in afterEnd only.
          if (scenario.kind === 'shift' && start !== null && i >= start && i < end) {
            f.post = true;
            if (f.firstDelay === null) f.firstDelay = i - start;
          } else if (start === null || i < start) f.pre = true;
          if (scenario.endedPattern && i >= end) { a.afterEnd++; a.afterEndGaps.push(i - end); }
        }
      }
      if (scenario.kind === 'shift' && start !== null && start < len) eligibleShiftSessions++;
      if (scenario.endedPattern && end < len) endedSessions++;
      const postShift = scenario.kind === 'shift' && start !== null ? len - start : null;
      const bucket = postShift === null ? null : postShift < 20 ? '<20' : postShift < 50 ? '20-49' : '50+';
      for (const n of names) {
        const a = acc[n], f = fired[n];
        if (bucket) { a.byPostShift[bucket][1]++; if (f.post) a.byPostShift[bucket][0]++; }
        if (f.any) a.sessionsWithReminder++;
        if (f.pre) a.preShiftSessions++;
        if (f.post) { a.postShiftSessions++; a.delays.push(f.firstDelay); }
      }
      history.unshift(...events);
      history.length = Math.min(history.length, P.CLUSTERING_HISTORY);
      clock += (3 + Math.floor(r() * 240)) * 60_000; // a gap of 3 min – 4 h
    }
  }
  const median = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);
  const q = (xs, p) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))] : null);
  return {
    lastLoopCheck, scenario: scenario.name, kind: scenario.kind, sessions, reels, checks, detectedChecks,
    eligibleShiftSessions, endedSessions,
    rules: Object.fromEntries(names.map((n) => {
      const a = acc[n];
      return [n, {
        sessionsWithReminder: a.sessionsWithReminder,
        remindersTotal: a.remindersTotal,
        remindersPer1000Reels: (1000 * a.remindersTotal) / reels,
        preShiftSessions: a.preShiftSessions,
        postShiftSessions: a.postShiftSessions,
        medianDelayReels: median(a.delays),
        viaWindowRung: a.viaWindow,
        medianStaleGap: median(a.staleGap),
        p90StaleGap: q(a.staleGap, 0.9),
        noneInLast10: a.staleNoneInLast10,
        afterPatternEnded: a.afterEnd,
        medianReelsAfterEnd: median(a.afterEndGaps),
        suppressed: a.suppressed,
        reminderByReelsAfterShift: a.byPostShift,
      }];
    })),
  };
}

function wilson(k, n, z = 1.96) {
  if (!n) return [0, 0];
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n);
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
}
const frac = (k, n) => `${k}/${n} = ${n ? ((100 * k) / n).toFixed(1) : '—'}% [${(100 * wilson(k, n)[0]).toFixed(1)}–${(100 * wilson(k, n)[1]).toFixed(1)}]`;

const seed = SEEDS[SPLIT];
if (seed === undefined) throw new Error(`unknown split ${SPLIT}`);
// A separate denominator: text evidence on a cold install. No category,
// baseline, or operating-system delivery is simulated here.
async function simulateWording(split) {
  const { RepetitionWindow } = await loadModule('src/shared/repetition.ts');
  const { decideIntervention, recordFired, EMPTY_STATE } = I;
  const settings = { ...D.DEFAULT_SETTINGS, repetitionEnabled: true };
  const dev = split === 'dev';
  const anchors = dev
    ? ['climbing glacier mountain', 'river flood rescue', 'film award nominations']
    : ['volcano eruption evacuation', 'गांव बारिश बाढ़', 'dil toot gaya', 'yaar exam stress'];
  const tails = dev ? ['summit', 'update', 'safety'] : ['footage', 'report', 'story', 'details'];
  const topics = ['pasta tomato basil', 'football penalty corner', 'rocket engine landing', 'garden soil seedlings',
    'cricket batting catch', 'guitar jazz solo', 'dance ballet class', 'skincare night routine'];
  const seeds = dev ? [17, 89] : [1009, 3571, 5039, 7001];
  const scenarios = ['3','5','6','10','20','same prose','one missing','two missing','replay','generic','tags',
    'diverse','alternating','ordinary interest','stationary','stationary templates'];
  for (const name of scenarios) {
    let hits = 0, delivered = 0, late = 0, duplicates = 0, eligible = 0;
    const delays = [];
    for (const seed of seeds) {
      const r = rng(seed);
      const pick = a => a[Math.floor(r() * a.length)];
      for (let s = 0; s < 100; s++) {
        const detector = new RepetitionWindow();
        const anchor = anchors[s % anchors.length];
        const length = Number(name) || (name.startsWith('stationary') ? 60 : 6);
        let topic = pick(topics), count = 0, first = 0, state = EMPTY_STATE;
        for (let i = 0; i < length + 3; i++) {
          let text = anchor + ' ' + pick(tails);
          if (name === 'same prose') text = anchor;
          if (name === 'one missing' && i === 2 || name === 'two missing' && (i === 1 || i === 3)) text = null;
          if (name === 'generic') text = 'Watch until the end! What do you think? Follow for more';
          if (name === 'tags') text = '#training #healthy #exercise';
          if (name === 'alternating') text = topics[i % 2];
          if (name === 'diverse') text = topics[i];
          if (name === 'ordinary interest') text = 'cooking ' + ['pasta basil','seafood curry','rye bread','pork chops','lemon cake','fried rice'][i];
          if (name.startsWith('stationary')) {
            if (r() >= 0.4) topic = pick(topics);
            // Compare recurring categories with and without a repeated three-word template.
            text = name === 'stationary templates' ? topic + ' ' + pick(tails) :
              topic.split(' ')[0] + ' subject' + i + ' example' + i + ' detail' + i;
          }
          if (i >= length) text = 'unrelated museum history exhibition';
          const now = 10000000 + i * 2000;
          const evidence = detector.observe({ sessionId: 's', startedAt: now - 1500, endedAt: now,
            reelShortcode: name === 'replay' ? 'sameid' : 'source' + i, captionText: text }, 'doc', 120000);
          if (!evidence.eligible) continue;
          if (i >= length) { late++; continue; }
          first ||= i + 1;
          eligible++;
          const decision = decideIntervention({ repetition: true, settings, state, sessionId: 's', now, onBreak: false });
          if (!decision.act) continue;
          state = recordFired(state, decision.level, 's', now);
          count++;
        }
        if (first) { hits++; delays.push(first); }
        if (count) delivered++;
        duplicates += Math.max(0, count - 1);
      }
    }
    console.log(name, frac(hits, seeds.length * 100), {eligible, admittedSessions: delivered,
      medianFirst: delays.sort((a,b) => a-b)[Math.floor(delays.length / 2)] ?? null, late, duplicates});
  }
}

if (args.includes('--wording')) {
  await simulateWording(SPLIT);
  process.exit(0);
}
const results = scenarios(SPLIT).map((s, i) => simulate(s, seed + i * 7919));
console.log(`split ${SPLIT} · seed ${seed} · ${USERS} users × ${SESSIONS_PER_USER} sessions per scenario`);
for (const res of results) {
  console.log(`\n${res.scenario}  (${res.kind}; ${res.sessions} sessions, ${res.reels} reels, ${res.checks} evaluations, ${res.detectedChecks} detected)`);
  for (const [n, x] of Object.entries(res.rules)) {
    const parts = [`sessions with a reminder ${frac(x.sessionsWithReminder, res.sessions)}`];
    if (res.kind === 'shift') {
      parts.push(`after shift ${frac(x.postShiftSessions, res.eligibleShiftSessions)}`);
      parts.push(`before shift ${frac(x.preShiftSessions, res.sessions)}`);
      parts.push(`median delay ${x.medianDelayReels ?? '—'}`);
      parts.push('by reels after shift ' + Object.entries(x.reminderByReelsAfterShift).map(([b, [k, d]]) => `${b}: ${d ? ((100 * k) / d).toFixed(0) : '—'}% of ${d}`).join(', '));
    }
    parts.push(`reminders ${x.remindersTotal} (${x.remindersPer1000Reels.toFixed(2)}/1000 reels, ${x.viaWindowRung} via window rung)`);
    parts.push(`stale gap median ${x.medianStaleGap ?? '—'} p90 ${x.p90StaleGap ?? '—'}, none in last 10: ${x.noneInLast10}`);
    if (res.endedSessions) parts.push(`fired after pattern ended ${x.afterPatternEnded} (median ${x.medianReelsAfterEnd ?? '—'} reels late)`);
    console.log(`  ${n.padEnd(28)} ${parts.join(' · ')}`);
  }
}
const out = argValue('--json');
if (out) writeFileSync(out, JSON.stringify({ split: SPLIT, seed, users: USERS, sessionsPerUser: SESSIONS_PER_USER, results }, null, 2));
