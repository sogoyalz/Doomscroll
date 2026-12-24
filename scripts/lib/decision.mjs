// Turning rule and model answers into one decision, or silence (roadmap B13).
// Pure functions; scripts/decide.mjs does the file handling.
//
// A rule strength and a model share are different numbers, and neither is a
// probability. Here each is only used to look up how often such an answer was
// right on human-labelled development Reels.

import { answered } from './annotation.mjs';

/** Answer only when at least this likely to be right. Same numbers as the release gates, fixed in advance. */
export const NEEDED = { topic: 0.75, tone: 0.75, watchedTone: 0.9 };
/** Fewer labelled cases than this say nothing about how often an answer is right. */
export const MIN_CASES = 30;
export const POLICIES = ['fused', 'rules-first', 'model-only', 'agreement'];

const sigmoid = (x) => 1 / (1 + Math.exp(-x));

/**
 * How often an answer with this score is right: a two-number logistic curve
 * (Platt scaling with his smoothed targets). Null when there are too few
 * cases. A curve that falls with the score is replaced by the plain average.
 */
export function calibrate(cases) {
  if (cases.length < MIN_CASES) return null;
  const right = cases.filter((c) => c.right).length;
  const yes = (right + 1) / (right + 2);
  const no = 1 / (cases.length - right + 2);
  const fit = (withSlope) => {
    let a = 0;
    let b = Math.log((right + 1) / (cases.length - right + 1));
    for (let step = 0; step < 100; step++) {
      let ga = 0, gb = 0, haa = 1e-6, hab = 0, hbb = 1e-6;
      for (const { score, right: ok } of cases) {
        const p = sigmoid(a * score + b);
        const d = p - (ok ? yes : no);
        const w = Math.max(p * (1 - p), 1e-6);
        ga += d * score; gb += d; haa += w * score * score; hab += w * score; hbb += w;
      }
      const det = haa * hbb - hab * hab;
      const da = withSlope && det > 1e-9 ? (hbb * ga - hab * gb) / det : 0;
      const db = withSlope && det > 1e-9 ? (haa * gb - hab * ga) / det : gb / hbb;
      a -= da; b -= db;
      if (Math.abs(da) + Math.abs(db) < 1e-9) break;
    }
    return { a, b, cases: cases.length, right };
  };
  const curve = fit(true);
  return curve.a >= 0 && Number.isFinite(curve.a + curve.b) ? curve : fit(false);
}
export const chance = (curve, score) => sigmoid(curve.a * score + curve.b);

const given = (decision, axis) => (decision.status === 'known' && decision[axis] !== null ? decision[axis] : null);

/** The answers on the table for one axis, and which situation this is. */
export function options(axis, rules, model, policy) {
  const r = policy === 'model-only' ? null : given(rules[axis], axis);
  const m = given(model[axis], axis);
  const of = (kind, source, decision) => ({ kind, source, decision, answer: decision[axis], score: decision.score ?? 0 });
  if (r !== null && r === m) return [of('agree', 'both', model[axis])];
  if (policy === 'agreement') return [];
  const kind = r !== null && m !== null ? 'conflict' : 'alone';
  const list = [r !== null && of(`${kind}-rules`, 'rules', rules[axis]), m !== null && of(`${kind}-model`, 'model', model[axis])].filter(Boolean);
  return policy === 'rules-first' && r !== null ? list.slice(0, 1) : list;
}

const AXES = ['topic', 'tone'];

/** `samples`: { rules, model, gold } with contract labels and human labels. */
export function fit(samples, policy) {
  const curves = {};
  for (const axis of AXES) {
    const cases = {};
    // Where the person left this open, no answer can be called right or wrong.
    for (const { rules, model, gold } of samples.filter((s) => answered(s.gold, axis) !== null))
      for (const o of options(axis, rules, model, policy)) (cases[o.kind] ??= []).push({ score: o.score, right: o.answer === gold[axis] });
    curves[axis] = Object.fromEntries(Object.entries(cases).sort(([a], [b]) => (a < b ? -1 : 1)).map(([kind, list]) => [kind, calibrate(list)]));
  }
  return { policy, curves };
}

/**
 * One sample's labels. Where there is too little evidence to judge a
 * situation, a rule answer stands as it is today, marked uncalibrated, and a
 * model answer alone is not used.
 */
export function decide({ policy, curves }, { rules, model }, watched) {
  const labels = { ...rules, format: model.format };
  for (const axis of AXES) {
    const list = options(axis, rules, model, policy).map((o) => {
      const curve = curves[axis][o.kind];
      return { ...o, chance: curve ? chance(curve, o.score) : null };
    });
    const needed = (o) => (axis === 'topic' ? NEEDED.topic : watched.includes(o.answer) ? NEEDED.watchedTone : NEEDED.tone);
    const good = list.filter((o) => o.chance !== null && o.chance >= needed(o)).sort((x, y) => y.chance - x.chance)[0];
    const untested = list.find((o) => o.chance === null && o.source !== 'model');
    if (good) labels[axis] = { ...good.decision, score: good.chance, calibrated: true };
    else if (untested) labels[axis] = { ...(untested.source === 'both' ? rules[axis] : untested.decision), calibrated: false };
    // No specific answer from the rules: keep their stated reason, or the broad group they gave.
    else if (policy !== 'model-only' && given(rules[axis], axis) === null && (!list.length || rules[axis].status === 'known')) labels[axis] = rules[axis];
    else if (axis === 'topic' && new Set(list.map((o) => o.decision.group)).size === 1 && list.length === 2)
      // Two topics from one group: the group is agreed, the topic is not.
      labels.topic = { status: 'known', group: list[0].decision.group, topic: null, secondary: [], score: null, calibrated: false };
    else labels[axis] = { status: 'unknown', reason: !list.length && model[axis].status === 'unknown' && policy === 'model-only' ? model[axis].reason : list.length === 2 ? 'conflicting-evidence' : 'weak-evidence' };
  }
  return labels;
}

/**
 * Decisions for the same Reels the curves come from, without marking its own
 * homework: whole groups (one creator, near-copies) are left out in turn.
 */
export function crossFit(samples, groups, policy, watched, folds = 5) {
  const fold = new Map(groups.flatMap((ids, i) => ids.map((id) => [id, i % folds])));
  const out = new Map();
  for (let k = 0; k < folds; k++) {
    const held = samples.filter((s) => fold.get(s.id) === k);
    if (!held.length) continue;
    const fitted = fit(samples.filter((s) => fold.get(s.id) !== k), policy);
    for (const s of held) out.set(s.id, decide(fitted, s, watched));
  }
  return out;
}
