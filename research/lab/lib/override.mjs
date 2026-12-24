// Today a rule label always beats the model. How often is that the wrong way
// round, and which other way of settling it does better? Topics only, on the
// 22 old topics (merged.mjs). Every number a policy has is chosen on other
// captions than the ones it is judged on.
import { crossFit, decide, fit } from '../../../scripts/lib/decision.mjs';
import { clusterIntervals, WATCHED_TONES } from '../../../scripts/lib/evaluation.mjs';
import { CANDIDATES } from './candidates.mjs';
import { NO_TOPIC } from './data.mjs';
import { foldsOf } from './folds.mjs';
import { logistic, logSumExp, softmax } from './math.mjs';
import { merged } from './merged.mjs';

/** One model that needs no labels, and the learned one. */
export const MODELS = ['describe-average', 'mix'];
export const NEEDED = 0.75;
const LIMITS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

/** What rule and model say about one caption. `accept` holds every answer that counts as right; `silent` says silence is right too. */
export function row(sample, prediction, ctx) {
  const rule = ctx.rules(sample.input);
  const shares = {};
  for (const [topic, share] of Object.entries(prediction.scores)) shares[merged(topic)] = (shares[merged(topic)] ?? 0) + share;
  const order = Object.entries(shares).sort((a, b) => b[1] - a[1]);
  const [name, share] = order[0] ?? [null, 0];
  const none = sample.gold.topic === NO_TOPIC || sample.gold.topic === null;
  return {
    sample, group: sample.group, rule: rule.topic, strength: rule.score ?? 0, points: rule.points, terms: rule.terms.length, runnerUp: rule.runnerUp,
    shares, model: name === NO_TOPIC ? null : name, share, margin: share - (order[1]?.[1] ?? 0),
    accept: sample.accept ?? new Set(none ? [] : [merged(sample.gold.topic)]), silent: sample.silent ?? none,
  };
}
const sure = (r, t) => (r.model !== null && r.share >= t ? r.model : null);
const top = (scores, t) => { const [name, value] = Object.entries(scores).sort((a, b) => b[1] - a[1])[0] ?? [null, 0]; return name === NO_TOPIC || value < t ? null : name; };
const features = (r, own, answer) => [r.rule !== null && r.rule === r.model ? 1 : 0, own === 'rule' ? 1 : 0, r.rule === null ? 1 : 0, r.strength, Math.min(r.points, 6) / 3, Math.min(r.terms, 4) / 2, Math.min(r.runnerUp, 4) / 2,
  r.share, r.margin, r.shares[answer] ?? 0];
const offers = (r) => [r.rule !== null && ['rule', r.rule], r.model !== null && r.model !== r.rule && ['model', r.model]].filter(Boolean);

/** Each policy: the settings to try, and the answer for one caption (null is silence). */
export const POLICIES = {
  'rules only': { settings: [{}], answer: (r) => r.rule },
  'model only': { settings: LIMITS.map((t) => ({ t })), answer: (r, { t }) => sure(r, t) },
  'rule wins (today)': { settings: LIMITS.map((t) => ({ t })), answer: (r, { t }) => r.rule ?? sure(r, t) },
  'model wins above a margin': { settings: LIMITS.flatMap((t) => LIMITS.map((m) => ({ t, m }))), answer: (r, { t, m }) => (r.rule !== null && r.model !== null && r.model !== r.rule ? (r.margin >= m ? r.model : r.rule) : r.rule ?? sure(r, t)) },
  'weighted sum': { settings: LIMITS.flatMap((t) => [0.1, 0.25, 0.5, 1, 2].map((w) => ({ t, w }))), answer: (r, { t, w }) => top(r.rule === null ? r.shares : { ...r.shares, [r.rule]: (r.shares[r.rule] ?? 0) + w * r.strength }, t) },
  'rule as prior': {
    settings: LIMITS.flatMap((t) => [0.5, 1, 2, 3, 5].map((b) => ({ t, b }))),
    answer: (r, { t, b }) => {
      if (r.rule === null) return sure(r, t);
      const names = [...new Set([...Object.keys(r.shares), r.rule])];
      const z = names.map((n) => Math.log(Math.max(r.shares[n] ?? 0, 1e-4)) + (n === r.rule ? b * r.strength : 0));
      const all = logSumExp(z);
      return top(Object.fromEntries(names.map((n, i) => [n, Math.exp(z[i] - all)])), t);
    },
  },
  'silent when they disagree': { settings: LIMITS.map((t) => ({ t })), answer: (r, { t }) => (r.rule !== null && r.model !== null && r.rule !== r.model ? null : r.rule ?? sure(r, t)) },
  'only when they agree': { settings: [{}], answer: (r) => (r.rule === r.model ? r.rule : null) },
  'learned arbiter': {
    settings: LIMITS.map((t) => ({ t })),
    /** Learns how often an offered answer is right, from which side offers it and how strongly. */
    learn(rows) {
      const cases = rows.flatMap((r) => offers(r).map(([own, answer]) => ({ x: Float64Array.from(features(r, own, answer)), y: r.accept.has(answer) ? 1 : 0 })));
      return new Set(cases.map((c) => c.y)).size < 2 ? null : logistic(cases.map((c) => c.x), cases.map((c) => c.y), 2, cases[0].x.length, { lambda: 1e-2 });
    },
    answer: (r, { t }, arbiter) => {
      const list = offers(r).map(([own, answer]) => ({ answer, chance: arbiter ? softmax(arbiter.logits(Float64Array.from(features(r, own, answer))))[1] : 0 })).sort((a, b) => b.chance - a.chance);
      return list.length && list[0].chance >= t ? list[0].answer : null;
    },
  },
};

const outcome = (rows, answers) => {
  const has = rows.map((r) => r.accept.size > 0 && !r.silent);
  let right = 0; let answered = 0; let rightWithSubject = 0;
  rows.forEach((r, i) => { if (answers[i] === null) return; answered++; if (r.accept.has(answers[i])) { right++; if (has[i]) rightWithSubject++; } });
  const n = has.filter(Boolean).length;
  return { right: n ? rightWithSubject / n : null, precision: answered ? right / answered : null, answered: rows.length ? answered / rows.length : null, count: right };
};
/** Most topics right among settings that reach the needed share right; otherwise the most often right. */
function tune(policy, rows, folds = 5) {
  // An arbiter is judged on captions it did not learn from.
  let arbiters = null;
  if (policy.learn) { arbiters = new Map(); const by = foldsOf(rows.map((r) => ({ ...r.sample, r })), folds, 3); for (const f of by) { const a = policy.learn(f.train.map((s) => s.r)); for (const s of f.test) arbiters.set(s.r, a); } }
  const tried = policy.settings.map((setting) => ({ setting, ...outcome(rows, rows.map((r) => policy.answer(r, setting, arbiters?.get(r)))) }));
  const good = tried.filter((t) => t.precision >= NEEDED);
  const { setting } = good.length ? good.sort((a, b) => b.right - a.right)[0] : tried.sort((a, b) => (b.precision ?? 0) - (a.precision ?? 0))[0];
  return { setting, arbiter: policy.learn?.(rows) };
}

const pretend = (topic, score) => (topic === null ? { status: 'unknown', reason: 'not-recognized' } : { status: 'known', group: 'x', topic, secondary: [], score, calibrated: false });
const silentTone = { status: 'unknown', reason: 'not-measured' };
/** The same captions for scripts/lib/decision.mjs, which already looks up how often each kind of answer was right. */
const forDecide = (r) => ({ id: r.sample.id, rules: { topic: pretend(r.rule, r.strength), tone: silentTone }, model: { topic: pretend(r.model, Math.min(1, r.share)), tone: silentTone, format: silentTone }, gold: { topic: [...r.accept][0] ?? NO_TOPIC, tone: null } });
const topicOf = (labels) => (labels.topic.status === 'known' ? labels.topic.topic : null);

/** Every policy on `test` rows with settings from `train` rows; without `test`, across folds of `train`. */
export function policies(train, test = null) {
  const out = {};
  const judged = test ?? train;
  for (const [name, policy] of Object.entries(POLICIES)) {
    let answers;
    let settings;
    if (test) { const t = tune(policy, train); settings = [t.setting]; answers = test.map((r) => policy.answer(r, t.setting, t.arbiter)); } else {
      const by = new Map();
      settings = [];
      for (const f of foldsOf(train.map((r) => ({ ...r.sample, r })), 5, 21)) { const t = tune(policy, f.train.map((s) => s.r)); settings.push(t.setting); for (const s of f.test) by.set(s.r, policy.answer(s.r, t.setting, t.arbiter)); }
      answers = train.map((r) => by.get(r));
    }
    out[name] = { settings, answers };
  }
  const groups = [...new Set(judged.map((r) => r.group))].map((g) => judged.filter((r) => r.group === g).map((r) => r.sample.id));
  const decided = test ? (() => { const fitted = fit(train.map(forDecide), 'fused'); return new Map(test.map((r) => [r.sample.id, decide(fitted, forDecide(r), WATCHED_TONES)])); })() : crossFit(train.map(forDecide), groups, 'fused', WATCHED_TONES);
  out['scripts/decide.mjs'] = { settings: [], answers: judged.map((r) => topicOf(decided.get(r.sample.id))) };
  const report = {};
  for (const [name, { settings, answers }] of Object.entries(out)) {
    const at = judged.map((r, i) => ({ r, a: answers[i] }));
    const clusters = [...new Set(judged.map((r) => r.group))].map((g) => at.filter((x) => x.r.group === g));
    const of = (list) => outcome(list.map((x) => x.r), list.map((x) => x.a));
    const ruleRight = at.filter((x) => x.r.rule !== null && x.r.accept.has(x.r.rule));
    const ruleWrong = at.filter((x) => x.r.rule !== null && !x.r.accept.has(x.r.rule));
    const fine = (x) => x.a !== null && x.r.accept.has(x.a);
    report[name] = { ...of(at), interval: clusterIntervals(clusters, { right: (l) => of(l).right, precision: (l) => of(l).precision }, { iterations: 500 }), settings,
      flips: { harmful: ruleRight.filter((x) => x.a !== null && !fine(x)).length, silenced: ruleRight.filter((x) => x.a === null).length, repaired: ruleWrong.filter(fine).length, stopped: ruleWrong.filter((x) => x.a === null).length } };
  }
  return report;
}

const EVIDENCE = {
  'one word (1 point)': (r) => r.points <= 1, 'phrase or two words (2 points)': (r) => r.points > 1 && r.points <= 2, 'hashtag or more (3+ points)': (r) => r.points > 2,
  'nothing else matched': (r) => r.runnerUp === 0, 'another label matched too': (r) => r.runnerUp > 0,
};
/** Who is right when a rule names a topic. Conflicts left over after the three counts had two right answers. */
export function whoIsRight(rows) {
  const named = rows.filter((r) => r.rule !== null);
  const count = (list) => {
    const right = (r, who) => r[who] !== null && r.accept.has(r[who]);
    const conflict = list.filter((r) => r.model !== null && r.model !== r.rule);
    return { named: list.length, ruleRight: list.filter((r) => right(r, 'rule')).length, modelRight: list.filter((r) => right(r, 'model')).length,
      conflicts: conflict.length, onlyRule: conflict.filter((r) => right(r, 'rule') && !right(r, 'model')).length, onlyModel: conflict.filter((r) => right(r, 'model') && !right(r, 'rule')).length, neither: conflict.filter((r) => !right(r, 'rule') && !right(r, 'model')).length };
  };
  return { captions: rows.length, all: count(named), byEvidence: Object.fromEntries(Object.entries(EVIDENCE).map(([k, f]) => [k, count(named.filter(f))])),
    // Humour is a tone in the new contract, so these are arguable rather than plainly wrong.
    comedyOnAJoke: named.filter((r) => r.rule === 'comedy' && !r.accept.has('comedy') && r.sample.gold.tone === 'humorous').length };
}

/** Rows for `test` from a model trained on `train`, or out of fold when there is no test. */
export function rowsOf(id, train, test, ctx) {
  const candidate = CANDIDATES.get(id);
  const run = (a, b) => { const found = candidate.make(ctx).fit(a).predict(b); return b.map((s, i) => row(s, found[i], ctx)); };
  return test ? run(train, test) : foldsOf(train, 5, 100).flatMap((f) => run(f.train, f.test));
}

export function override(train, test, ctx) {
  const out = {};
  for (const id of MODELS) {
    const seen = rowsOf(id, train, null, ctx);
    const rows = test ? rowsOf(id, train, test, ctx) : null;
    out[id] = { whoIsRight: whoIsRight(rows ?? seen), policies: policies(seen, rows) };
  }
  return out;
}
const p = (x) => (x === null ? 'n/a' : (100 * x).toFixed(1));
override.table = (r) => Object.entries(r).map(([id, { whoIsRight: w, policies: all }]) => [`\n### ${id}`,
  '| Rule evidence | Named | Rule right | Model right | Conflicts | Only rule right | Only model right | Neither |', '|---|---|---|---|---|---|---|---|',
  ...Object.entries({ all: w.all, ...w.byEvidence }).map(([k, c]) => `| ${k} | ${c.named} | ${c.ruleRight} | ${c.modelRight} | ${c.conflicts} | ${c.onlyRule} | ${c.onlyModel} | ${c.neither} |`), `comedy on another subject's joke: ${w.comedyOnAJoke}`, '',
  '| Policy | Topic right | Right when answered | Answered | Rule right, changed | Rule right, silenced | Rule wrong, repaired | Rule wrong, silenced |', '|---|---|---|---|---|---|---|---|',
  ...Object.entries(all).map(([k, v]) => `| ${k} | ${p(v.right)} [${v.interval.right?.map(p).join(', ')}] | ${p(v.precision)} [${v.interval.precision?.map(p).join(', ')}] | ${p(v.answered)} | ${v.flips.harmful} | ${v.flips.silenced} | ${v.flips.repaired} | ${v.flips.stopped} |`)].join('\n')).join('\n');
