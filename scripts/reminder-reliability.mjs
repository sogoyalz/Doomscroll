// What happens to pattern reminders when some labels are unreliable.
//
//   node scripts/reminder-reliability.mjs --split dev
//   node scripts/reminder-reliability.mjs --split validation --json out.json
//   node scripts/reminder-reliability.mjs --split dev --levels '^80%$'
//
// A full split takes about 50 minutes in one process. Levels are independent and
// seeded separately, so run one process per level to use every core.
//
// Every arm sees the SAME simulated feeds through the same detector, ladder
// and cooldowns. They differ only in how unreliable labels are treated:
//
//   all labels (1.5)       reliability ignored
//   veto (1.9.2)           one unreliable label of the category cancels it
//   filter, tones only     rejected: unreliable tones left out, but every
//                          caption read without finding a tone still counts
//   before 2026-12-23      as shipped, but judging how much a feed repeats
//                          itself from 120 Reels and all tones together
//   shipped                src/shared/reminder-evidence.ts: unreliable labels
//                          of any kind left out, in history and window alike,
//                          with categoryClustering from 600 Reels
//
// Seeds and gates were fixed before any result was seen. The dev split chose
// between the last two arms; no detector threshold was changed. The validation
// split has different feed parameters and is run after that choice. Synthetic
// feeds only: not a claim about Instagram, real labels or real people.
import { writeFileSync } from 'node:fs';
import { loadModule } from './lib/sheet.mjs';

const P = await loadModule('src/shared/patterns.ts');
const D = await loadModule('src/shared/defaults.ts');
const I = await loadModule('src/shared/intervene.ts');
const E = await loadModule('src/shared/reminder-evidence.ts');
const { LEXICON_VERSION } = await loadModule('src/shared/lexicon.ts');

const args = process.argv.slice(2);
const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const SPLIT = value('--split') ?? 'dev';
const USERS = Number(value('--users')) || 400;
const SESSIONS = Number(value('--sessions')) || 5;
// `recheck` and `final` have the validation feeds with seeds written down on 23
// December 2026 before anything was run on them. `recheck` judged a first
// version of categoryClustering; `final` judges the shipped one. Both are used.
const SEEDS = { dev: 16_180_339, validation: 14_142_135, recheck: 57_721_566, final: 66_260_701 };
if (!SEEDS[SPLIT]) throw new Error(`unknown split ${SPLIT}`);
const GATES = { noChangeMax: 0.035, suddenShiftMinAt80: 0.4 };

const WATCHED = ['sad', 'breakup', 'anxious', 'angry'];
const TOPICS = { neutral: 0.4, comedy: 0.3, music: 0.3 };
const MIX = { sad: 0.3, joyful: 0.15, motivational: 0.2, romantic: 0.2, breakup: 0.05, anxious: 0.05, angry: 0.05 };
const ALL = [...Object.keys(TOPICS), ...Object.keys(MIX)];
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
function feed(charged, sad = MIX.sad) {
  const d = {};
  for (const [c, p] of Object.entries(TOPICS)) d[c] = (1 - charged) * p;
  for (const [c, p] of Object.entries(MIX)) d[c] = charged * (c === 'sad' ? sad : ((1 - sad) * p) / (1 - MIX.sad));
  return d;
}
function length(r, median, sigma) {
  const z = Math.sqrt(-2 * Math.log(Math.max(1e-9, r()))) * Math.cos(2 * Math.PI * r());
  return Math.round(Math.min(400, Math.max(5, median * Math.exp(sigma * z))));
}

/** A stored row as the extension would save it for this label. */
function row(category, { cut, weak }) {
  const charged = category !== null && category in MIX;
  return {
    category,
    categoryConfidence: category === null ? null : category === 'neutral' ? 0.5 : weak ? 0.33 : 0.9,
    captionCompleteness: cut ? 'truncated' : 'complete',
    analysis: {
      classifierVersion: LEXICON_VERSION,
      status: category === null ? 'missing-metadata' : category === 'neutral' ? 'no-recognized-topic' : 'classified',
      toneStatus: category === null || cut ? 'unknown' : charged ? 'detected' : 'none-detected',
      sources: category === null || category === 'neutral' ? [] : ['caption'],
      inputs: { caption: cut ? 'truncated' : 'complete' },
    },
  };
}

/** Feed generator: true category → what the classifier stores. */
function observer(profile, reliability, r) {
  let burst = 0;
  return (truth) => {
    let label = r() < profile.missing ? null : truth;
    if (label && r() < profile.wrong) {
      const others = ALL.filter((c) => c !== truth);
      label = others[Math.floor(r() * others.length)];
    }
    // Correlated mistakes: a trend whose wording is misread as sad arrives as
    // several similar Reels in a row, all confidently wrong.
    if (profile.burst) {
      if (!burst && r() < profile.burst) burst = 3 + Math.floor(r() * 3);
      if (burst) {
        burst--;
        label = 'sad';
      }
    }
    return row(label, { cut: r() < reliability.cut, weak: r() < reliability.weak });
  };
}

/** Rows usable as evidence with probability q, split between the two causes. */
const reliable = (q, mostly = 'both') => {
  if (mostly === 'weak') return { cut: 0.02, weak: 1 - q / 0.98 };
  if (mostly === 'cut') return { cut: 1 - q / 0.98, weak: 0.02 };
  return { cut: 1 - Math.sqrt(q), weak: 1 - Math.sqrt(q) };
};

const tonesOnly = (e) =>
  E.evidenceCategory(e) ??
  (e.analysis.toneStatus === 'none-detected' && e.captionCompleteness === 'complete' ? e.category : null);
const relabel = (f) => (e) => ({ ...e, category: f(e) });
const ARMS = {
  'all labels (1.5)': { view: (e) => e },
  'veto (1.9.2)': {
    view: (e) => e,
    veto: (det, events) =>
      events.slice(0, SETTINGS.patternWindowSize).some((e) => e.category === det.category && E.evidenceCategory(e) === null),
  },
  'filter, tones only': { view: relabel(tonesOnly) },
  'before 2026-12-23': { view: relabel(E.evidenceCategory), cluster: (history) => P.feedClustering(history.slice(0, 120)) },
  shipped: { view: relabel(E.evidenceCategory) },
};
const wanted = value('--arms')?.split('|');
if (wanted) for (const name of Object.keys(ARMS)) if (!wanted.includes(name)) delete ARMS[name];

const base = SPLIT === 'dev'
  ? { charged: 0.15, missing: 0.24, wrong: 0.05, stick: 0, days: 14, perDay: 120, median: 40, sigma: 0.7 }
  : { charged: 0.22, missing: 0.3, wrong: 0.08, stick: 0, days: 11, perDay: 95, median: 55, sigma: 0.8 };
const flat = (name, over = {}) => ({ name, kind: 'none', profile: { ...base, ...over } });
const shift = (name, over = {}, opts = {}) => ({ name, kind: 'shift', profile: { ...base, ...over }, start: 0.3, sad: 0.75, add: 0.2, ...opts });
const topicSticky = SPLIT === 'dev' ? 0.4 : 0.5;
const SCENARIOS = [
  flat('no change, typical feed'),
  flat('no change, emotionally heavy feed', { charged: SPLIT === 'dev' ? 0.3 : 0.38 }),
  flat('no change, feed repeats itself', { stick: 0.4 }),
  flat('no change, topics arrive in runs', { topicStick: topicSticky }),
  flat('no change, many wrong labels', { wrong: SPLIT === 'dev' ? 0.15 : 0.2 }),
  flat('no change, runs of false sad labels', { burst: SPLIT === 'dev' ? 0.01 : 0.015 }),
  flat('no change, short sessions', { median: 12, sigma: 0.5 }),
  flat('no change, long sessions', { median: 130, sigma: 0.4 }),
  shift('sudden shift'),
  shift('sudden shift, feed repeats itself', { stick: 0.4 }),
  shift('sudden shift, topics arrive in runs', { topicStick: topicSticky }),
  shift('gradual shift', {}, { start: 0.2, ramp: SPLIT === 'dev' ? 40 : 60 }),
  shift('mild shift', {}, { sad: 0.5, add: 0.1 }),
  { name: '8-Reel loop at the end', kind: 'loop', run: 8, profile: base },
  { name: '6-Reel loop at the end', kind: 'loop', run: 6, profile: base },
];
const RELIABILITY = {
  '100%': { now: { cut: 0, weak: 0 } },
  '95%': { now: reliable(0.95) },
  '80%': { now: reliable(0.8) },
  '80%, mostly weak': { now: reliable(0.8, 'weak') },
  '80%, mostly cut off': { now: reliable(0.8, 'cut') },
  '56%': { now: reliable(0.56) },
  '30%': { now: reliable(0.3) },
  'history 56%, now 95%': { before: reliable(0.56), now: reliable(0.95) },
  'history 95%, now 56%': { before: reliable(0.95), now: reliable(0.56) },
  'history 56% weak, now 95%': { before: reliable(0.56, 'weak'), now: reliable(0.95) },
};

function simulate(scenario, level, seed) {
  const r = rng(seed);
  const { profile } = scenario;
  const names = Object.keys(ARMS);
  const tally = Object.fromEntries(names.map((n) => [n, { any: 0, after: 0 }]));
  const now0 = Date.UTC(2026, 11, 14, 9);
  let sessions = 0;
  let eligible = 0;
  const next = (prev, dist) => {
    const stick = profile.stick || (prev in TOPICS ? (profile.topicStick ?? 0) : 0);
    return prev && r() < stick ? prev : draw(dist, r);
  };
  for (let u = 0; u < USERS; u++) {
    const seeBefore = observer(profile, level.before ?? level.now, r);
    const days = Object.fromEntries(names.map((n) => [n, []]));
    // The Reels of the days before, newest first. The extension has them; until
    // 23 December 2026 this simulator kept only their totals, so the first
    // sessions were judged with no idea how much the feed repeats itself.
    const earlier = [];
    for (let d = 1; d <= profile.days; d++) {
      const day = [];
      const counts = Object.fromEntries(names.map((n) => [n, {}]));
      let prev = null;
      for (let i = 0; i < profile.perDay; i++) {
        prev = next(prev, feed(profile.charged));
        const seen = seeBefore(prev);
        if (d * profile.perDay <= P.CLUSTERING_HISTORY + profile.perDay) day.unshift(seen);
        for (const n of names) {
          const c = ARMS[n].view(seen).category ?? 'unclassified';
          counts[n][c] = (counts[n][c] ?? 0) + 1;
        }
      }
      earlier.push(...day);
      for (const n of names) {
        days[n].push({ date: new Date(now0 - d * 86_400_000).toISOString().slice(0, 10), totalReels: profile.perDay,
          totalMinutes: 30, avgReelsPerSec: 0, longestBingeMs: 0, categoryBreakdown: counts[n] });
      }
    }
    const see = observer(profile, level.now, r);
    const state = Object.fromEntries(names.map((n) => [n, I.EMPTY_STATE]));
    const history = Object.fromEntries(names.map((n) => [n, earlier.map(ARMS[n].view)]));
    let clock = now0;
    for (let s = 0; s < SESSIONS; s++) {
      const len = scenario.kind === 'loop' ? Math.max(30, profile.median) : length(r, profile.median, profile.sigma);
      const start = scenario.kind === 'shift' ? Math.floor(len * scenario.start) : scenario.kind === 'loop' ? len - scenario.run : Infinity;
      const events = Object.fromEntries(names.map((n) => [n, []]));
      const hit = Object.fromEntries(names.map((n) => [n, { any: false, after: false }]));
      let prev = null;
      sessions++;
      if (start < len) eligible++;
      for (let i = 0; i < len; i++) {
        let dist = feed(profile.charged);
        if (i >= start) {
          const f = scenario.ramp ? Math.min(1, (i - start + 1) / scenario.ramp) : 1;
          dist = scenario.kind === 'loop' ? { breakup: 1 }
            : feed(profile.charged + scenario.add * f, MIX.sad + (scenario.sad - MIX.sad) * f);
        }
        prev = scenario.kind === 'loop' && i >= start ? 'breakup' : next(prev, dist);
        const seen = scenario.kind === 'loop' && i >= start
          ? row('breakup', { cut: r() < level.now.cut, weak: r() < level.now.weak })
          : see(prev);
        clock += 4_000 + Math.floor(r() * 8_000);
        for (const n of names) {
          const arm = ARMS[n];
          events[n].unshift(arm.view({ ...seen, id: `${u}-${s}-${i}`, startedAt: clock }));
          const older = [...events[n].slice(SETTINGS.patternWindowSize), ...history[n]].slice(0, P.CLUSTERING_HISTORY);
          const det = P.detectPattern(events[n], days[n], {
            windowSize: SETTINGS.patternWindowSize,
            dominantThreshold: SETTINGS.patternDominantThreshold,
            baselineMultiplier: SETTINGS.patternBaselineMultiplier,
            watchedCategories: WATCHED,
            clusteringHistory: older,
            clustering: arm.cluster?.(older),
          }, clock);
          if (!det.detected || arm.veto?.(det, events[n])) continue;
          const decision = I.decideIntervention({ detected: true, streak: det.streak, windowCount: det.windowCount,
            recentCount: det.recentCount, settings: SETTINGS, state: state[n], sessionId: `${u}-${s}`, now: clock, onBreak: false });
          if (!decision.act) continue;
          state[n] = I.recordFired(state[n], decision.level, `${u}-${s}`, clock);
          hit[n].any = true;
          if (i >= start) hit[n].after = true;
        }
      }
      for (const n of names) {
        if (hit[n].any) tally[n].any++;
        if (hit[n].after) tally[n].after++;
        history[n] = [...events[n], ...history[n]].slice(0, P.CLUSTERING_HISTORY);
      }
      clock += (3 + Math.floor(r() * 240)) * 60_000;
    }
  }
  return Object.fromEntries(names.map((n) => {
    const [k, total] = scenario.kind === 'none' ? [tally[n].any, sessions] : [tally[n].after, eligible];
    return [n, { k, n: total, rate: k / total, ci: wilson(k, total) }];
  }));
}
function wilson(k, n, z = 1.96) {
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n);
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
}

const only = value('--only') ? new RegExp(value('--only')) : null;
const levels = value('--levels') ? new RegExp(value('--levels')) : null;
const pct = (x) => `${(100 * x.rate).toFixed(1)} [${(100 * x.ci[0]).toFixed(1)}–${(100 * x.ci[1]).toFixed(1)}]`;
const results = [];
console.log(`split ${SPLIT} · seed ${SEEDS[SPLIT]} · ${USERS} users × ${SESSIONS} sessions · % of sessions with a reminder [95% CI]`);
console.log('(no change: every reminder is false; shift and loop: reminders after it began)');
Object.entries(RELIABILITY).forEach(([label, level], li) => {
  if (levels && !levels.test(label)) return;
  console.log(`\nreliable labels: ${label}`);
  console.log('  ' + 'scenario'.padEnd(40) + Object.keys(ARMS).map((n) => n.padEnd(20)).join(''));
  SCENARIOS.forEach((scenario, si) => {
    if (only && !only.test(scenario.name)) return;
    const arms = simulate(scenario, level, SEEDS[SPLIT] + si * 7919 + li * 104_729);
    results.push({ reliability: label, scenario: scenario.name, kind: scenario.kind, arms });
    console.log('  ' + scenario.name.padEnd(40) + Object.values(arms).map((x) => pct(x).padEnd(20)).join(''));
  });
});
const noChange = results.filter((x) => x.kind === 'none').sort((a, b) => b.arms.shipped.rate - a.arms.shipped.rate);
const sudden = results.filter((x) => x.scenario === 'sudden shift' && x.reliability.startsWith('80%'));
console.log('\ngates (shipped arm)');
const over = noChange.filter((x) => x.arms.shipped.rate > GATES.noChangeMax);
console.log(`  no change ≤ 3.5%: ${over.length ? 'FAIL' : 'pass'}, worst ${noChange.slice(0, 3).map((x) => `${pct(x.arms.shipped)} (${x.scenario}; ${x.reliability})`).join(', ')}`);
if (over.length) console.log(`    ${over.length} of ${noChange.length} cells over: ` + over.map((x) => `${x.scenario}; ${x.reliability} ${pct(x.arms.shipped)}`).join(' | '));
for (const x of sudden) console.log(`  sudden shift ≥ 40% at ${x.reliability}: ${x.arms.shipped.rate >= GATES.suddenShiftMinAt80 ? 'pass' : 'FAIL'} ${pct(x.arms.shipped)}`);
const out = value('--json');
if (out) writeFileSync(out, JSON.stringify({ split: SPLIT, seed: SEEDS[SPLIT], users: USERS, sessions: SESSIONS, gates: GATES, results }, null, 2));
