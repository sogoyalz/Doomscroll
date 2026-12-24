// One scorer for every classifier. Pure functions; scripts/evaluate.mjs does
// the file handling. Nothing here returns captions or sample IDs.
//
// Topic answers come in three kinds: a specific topic, a broad group only, or
// none. Only a specific topic counts as answered; a right group is reported
// on its own and never as a right topic.
//
// People can answer the same way: a topic, a broad group only (pilot form), no
// clear subject, or "cannot tell". Each Reel is scored only at the levels the
// person answered at, so an open question is never counted as a mistake.
import { ABSTAIN, brier, classificationReport, expectedCalibrationError, mcnemar, riskCoverage, wilson } from './metrics.mjs';
import { answered as humanAnswer, NO_TOPIC } from './annotation.mjs';

export const PREDICTION_SCHEMA = 1;
/** Fewer samples than this are shown, but marked as too few to conclude anything. */
export const SMALL = 30;
/** Fewer scored answers than this say nothing about whether scores can be read as chances. */
export const MIN_CALIBRATION = 100;
/** Watched tones: a wrong one can lead to a wrong reminder. */
export const WATCHED_TONES = ['sad', 'breakup', 'anxious', 'angry'];

/**
 * Release thresholds from the roadmap (section 4.2), fixed before any real
 * result existed. Change them only before a test set is opened, never after.
 */
export const GATES = { topicPrecision: 0.75, watchedTonePrecision: 0.9, languageDrop: 0.1 };

const rate = (k, n) => ({ k, n, value: n ? k / n : null, ci: wilson(k, n) });
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const count = (values) => {
  const out = {};
  for (const v of [...values].sort()) out[v] = (out[v] ?? 0) + 1;
  return out;
};

/** Reads a prediction file: a header line describing the run, then one line per sample. */
export function parsePredictions(text) {
  const lines = text.split('\n').filter((line) => line.trim());
  const parsed = lines.map((line, i) => {
    try { return JSON.parse(line); } catch { throw new Error(`line ${i + 1} is not JSON`); }
  });
  const [header, ...rows] = parsed;
  if (header?.schema !== PREDICTION_SCHEMA || !header.run) throw new Error('the first line must describe the run (schema 1)');
  for (const field of ['engine', 'version', 'config', 'dataset', 'split'])
    if (typeof header.run[field] !== 'string' || !header.run[field]) throw new Error(`the run must state its ${field}`);
  return { run: header.run, rows };
}

/** Why these predictions cannot be scored against these samples. Empty means they can. */
export function predictionProblems({ run, rows }, { ids, dataset, split }, labelProblems) {
  const problems = [];
  if (run.dataset !== dataset) problems.push('made from a different version of the dataset');
  if (run.split !== split) problems.push(`made for the ${run.split} split, not ${split}`);
  const wanted = new Set(ids);
  const seen = new Set();
  let twice = 0;
  let strangers = 0;
  for (const row of rows) {
    if (seen.has(row.id)) twice++;
    else if (!wanted.has(row.id)) strangers++;
    seen.add(row.id);
    for (const problem of labelProblems(row.labels)) problems.push(`${row.id}: ${problem}`);
    if (row.ms !== undefined && !(typeof row.ms === 'number' && row.ms >= 0)) problems.push(`${row.id}: ms must be a time`);
  }
  const missing = ids.filter((id) => !seen.has(id)).length;
  if (twice) problems.push(`${twice} samples predicted twice`);
  if (strangers) problems.push(`${strangers} samples are not in this split`);
  if (missing) problems.push(`${missing} samples have no prediction. Abstaining must be written down as unknown.`);
  return problems;
}

/** Reasons that mean there was nothing usable to read, as opposed to not understanding it. */
const NO_EVIDENCE = new Set(['no-text', 'incomplete-text', 'unsupported-language', 'not-measured', 'not-analyzed']);

/** One sample with everything the metrics need. */
function judge(gold, labels, groupOf) {
  const { topic } = labels;
  const said = humanAnswer(gold, 'topic');
  const hasSubject = said !== null && said !== NO_TOPIC;
  const goldGroup = hasSubject ? groupOf(said) : gold.group ?? null;
  const specific = topic.status === 'known' && topic.topic !== null;
  const group = topic.status === 'known' ? topic.group : null;
  return {
    gold, labels, hasSubject, specific, group, goldGroup,
    /** Whether the person's answer can settle each level. */
    judged: { topic: said !== null, group: goldGroup !== null || said === NO_TOPIC },
    correct: hasSubject && specific && topic.topic === said,
    groupCorrect: goldGroup !== null && group !== null && group === goldGroup,
  };
}

function headline(all) {
  const rows = all.filter((r) => r.judged.topic);
  const withSubject = rows.filter((r) => r.hasSubject);
  const without = rows.filter((r) => !r.hasSubject);
  const answered = rows.filter((r) => r.specific);
  const inGroup = all.filter((r) => r.goldGroup !== null);
  const groupAnswered = all.filter((r) => r.judged.group && r.group !== null);
  const groupRight = inGroup.filter((r) => r.groupCorrect).length;
  const correct = answered.filter((r) => r.correct).length;
  return {
    n: rows.length,
    /** Right topic, out of Reels that have one. Abstaining counts as a miss. */
    exact: rate(correct, withSubject.length),
    /** Right topic, out of Reels given one. A topic for a Reel without a subject is wrong. */
    precision: rate(correct, answered.length),
    coverage: rate(answered.length, rows.length),
    /** Right broad group, from a specific or a group-only answer. */
    group: rate(groupRight, inGroup.length),
    groupPrecision: rate(groupRight, groupAnswered.length),
    groupCoverage: rate(groupAnswered.length, all.filter((r) => r.judged.group).length),
    /** Reels without a subject that were left unlabelled. */
    rightlySilent: rate(without.filter((r) => r.group === null).length, without.length),
  };
}

/** What the person and the classifier said at one level, as labels. Null when there was no subject or no answer. */
const LEVELS = {
  topic: (r) => ({ wanted: r.hasSubject ? r.gold.topic : null, given: r.specific ? r.labels.topic.topic : null }),
  group: (r) => ({ wanted: r.goldGroup, given: r.group }),
};

/** Macro F1 over labels people used. Counts wrong answers on Reels without a subject. */
const macroF1 = (level) => (rows) => {
  const t = {};
  const at = (label) => (t[label] ??= { tp: 0, fp: 0, fn: 0 });
  for (const r of rows) {
    if (!r.judged[level]) continue;
    const { wanted, given } = LEVELS[level](r);
    if (wanted !== null && wanted === given) { at(wanted).tp++; continue; }
    if (wanted !== null) at(wanted).fn++;
    if (given !== null) at(given).fp++;
  }
  const used = Object.values(t).filter((c) => c.tp + c.fn);
  return used.length ? sum(used.map((c) => (2 * c.tp) / (2 * c.tp + c.fp + c.fn))) / used.length : null;
};

/** Precision, recall and F1 per label and on average, and the confusion counts, at one level. */
function perLabel(rows, level) {
  const pairs = rows.filter((r) => r.judged[level]).map(LEVELS[level])
    .map(({ wanted, given }) => ({ gold: wanted ?? NO_TOPIC, predicted: given ?? ABSTAIN }));
  const { perClass, confusion } = classificationReport(pairs);
  // Silence on a Reel without a subject is right, so it is not a label with a recall of zero.
  delete perClass[NO_TOPIC];
  const used = Object.values(perClass).filter((c) => c.support);
  const average = (field) => (used.length ? sum(used.map((c) => c[field] ?? 0)) / used.length : null);
  return { perClass, confusion, macroPrecision: average('precision'), macroRecall: average('recall') };
}

/** Right overall: the right label, or silence where the person saw no subject. */
const rightAt = (level) => (r) => {
  const { wanted, given } = LEVELS[level](r);
  return wanted === given;
};

/**
 * How far scores can be trusted at one level. Uses `best`, the answer a
 * classifier would give if it never stayed silent, when the run records it.
 */
function trust(rows, level, groupOf) {
  const judged = rows.filter((r) => r.judged[level]);
  const items = judged.flatMap((r) => {
    const { wanted, given } = LEVELS[level](r);
    if (r.best) {
      const answer = level === 'topic' ? r.best.topic : r.best.group ?? (r.best.topic && groupOf(r.best.topic));
      return answer ? [{ confidence: r.best.score, correct: answer === wanted }] : [];
    }
    const { score } = r.labels.topic;
    return given !== null && typeof score === 'number' ? [{ confidence: score, correct: given === wanted }] : [];
  });
  if (!items.length) return null;
  const { ece, bins } = expectedCalibrationError(items);
  return { n: items.length, of: judged.length, usable: items.length >= MIN_CALIBRATION, ece, brier: brier(items), bins, selective: riskCoverage(items, judged.length) };
}

const STATISTICS = {
  exact: (rows) => headline(rows).exact.value,
  precision: (rows) => headline(rows).precision.value,
  coverage: (rows) => headline(rows).coverage.value,
  macroF1: macroF1('topic'),
  group: (rows) => headline(rows).group.value,
  groupPrecision: (rows) => headline(rows).groupPrecision.value,
  groupMacroF1: macroF1('group'),
};

/** Seeded generator, so the same inputs always give the same interval. */
function generator(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 95% bootstrap intervals that redraw whole groups (one creator, or
 * near-copies). Redrawing single Reels would treat ten Reels from one creator
 * as ten independent facts and give intervals that are too narrow.
 */
export function clusterIntervals(clusters, statistics, { iterations = 2000, seed = 1 } = {}) {
  const random = generator(seed);
  const names = Object.keys(statistics);
  const draws = Object.fromEntries(names.map((name) => [name, []]));
  for (let i = 0; i < iterations; i++) {
    const rows = clusters.flatMap(() => clusters[Math.floor(random() * clusters.length)]);
    for (const name of names) {
      const value = statistics[name](rows);
      if (value !== null) draws[name].push(value);
    }
  }
  return Object.fromEntries(names.map((name) => {
    const v = draws[name].sort((a, b) => a - b);
    return [name, v.length ? [v[Math.floor(v.length * 0.025)], v[Math.min(v.length - 1, Math.floor(v.length * 0.975))]] : null];
  }));
}

/** Splits rows by the groups that must stay together. */
function clustersOf(rows, groups) {
  const byId = new Map(rows.map((r) => [r.gold.id, r]));
  return groups.map((ids) => ids.flatMap((id) => (byId.has(id) ? [byId.get(id)] : []))).filter((c) => c.length);
}

/** Tone, format or language: one closed list, abstentions kept apart. */
function axisReport(rows, axis) {
  // A person may leave this open or answer "unknown"; there is nothing to compare with then.
  const judged = rows.filter((r) => humanAnswer(r.gold, axis) !== null);
  const pairs = judged.map((r) => ({
    gold: r.gold[axis],
    predicted: r.labels[axis].status === 'known' ? r.labels[axis][axis] : ABSTAIN,
  }));
  const answered = pairs.filter((p) => p.predicted !== ABSTAIN);
  const correct = answered.filter((p) => p.gold === p.predicted).length;
  const { macroF1: macro, perClass, confusion } = classificationReport(pairs);
  return {
    n: pairs.length,
    exact: rate(correct, pairs.length),
    precision: rate(correct, answered.length),
    coverage: rate(answered.length, pairs.length),
    macroF1: macro, perClass, confusion,
  };
}

const slice = (rows) => ({ ...headline(rows), n: rows.length, small: rows.length < SMALL });

/**
 * The full report for one run.
 *
 * gold: final labels of the split. tasks: what annotators saw (for caption
 * state). groups: arrays of IDs that belong together (annotation.linkedGroups).
 */
export function evaluate({ gold, predictions, tasks, groups, groupOf, iterations, seed }) {
  const predicted = new Map(predictions.rows.map((row) => [row.id, row]));
  const captionState = new Map(tasks.samples.map((s) => [s.id, s.captionState]));
  // A fixed order, so the order of lines in a file cannot change any number.
  const rows = [...gold].sort((a, b) => (a.id < b.id ? -1 : 1)).map((g) => ({ ...judge(g, predicted.get(g.id).labels, groupOf), best: predicted.get(g.id).best }));
  const topicRows = rows.filter((r) => r.judged.topic);
  const clusters = clustersOf(rows, groups);
  const by = (values) => {
    const buckets = {};
    for (const r of rows) for (const v of values(r)) (buckets[v] ??= []).push(r);
    return Object.fromEntries(Object.keys(buckets).sort().map((k) => [k, slice(buckets[k])]));
  };

  const { perClass, confusion, macroPrecision, macroRecall } = perLabel(rows, 'topic');
  const classes = Object.values(perClass);
  const [tp, fp, fn] = ['tp', 'fp', 'fn'].map((k) => sum(classes.map((c) => c[k])));
  const recalls = classes.filter((c) => c.support).map((c) => c.recall);

  // Every topic a Reel has, not only the main one.
  let shared = 0; let given = 0; let wanted = 0;
  for (const r of topicRows) {
    // A person who left "second topic" open did not say there is none, so extra topics are not marked wrong.
    if (r.gold.secondary === null) continue;
    const g = new Set(r.hasSubject ? [r.gold.topic, ...r.gold.secondary] : []);
    const p = new Set(r.labels.topic.status === 'known' ? [r.labels.topic.topic, ...r.labels.topic.secondary].filter(Boolean) : []);
    shared += [...p].filter((t) => g.has(t)).length; given += p.size; wanted += g.size;
  }

  const misses = rows.filter((r) => r.hasSubject && !r.correct).map((r) => {
    if (r.specific) return 'wrong-topic';
    if (r.group) return r.groupCorrect ? 'right-group-only' : 'wrong-group';
    return NO_EVIDENCE.has(r.labels.topic.reason) ? 'nothing-usable-to-read' : 'read-but-not-recognized';
  });

  const watched = rows.filter((r) => r.labels.tone.status === 'known' && WATCHED_TONES.includes(r.labels.tone.tone));
  const scored = topicRows.filter((r) => r.specific && r.labels.topic.score !== null)
    .map((r) => ({ confidence: r.labels.topic.score, correct: r.correct }));
  const times = predictions.rows.map((r) => r.ms).filter((ms) => ms !== undefined).sort((a, b) => a - b);
  const at = (q) => times[Math.min(times.length - 1, Math.floor(times.length * q))];

  return {
    run: predictions.run,
    synthetic: tasks.synthetic,
    basis: tasks.basis,
    independentGroups: clusters.length,
    singleAnnotator: rows.filter((r) => r.gold.status === 'single-annotator').length,
    topic: {
      ...headline(rows),
      /** Reels left out at topic level, because the person gave only a group, or could not tell. */
      notJudged: { groupOnly: rows.filter((r) => !r.judged.topic && r.judged.group).length, cannotTell: rows.filter((r) => !r.judged.group).length },
      macroF1: STATISTICS.macroF1(rows), macroPrecision, macroRecall,
      microF1: 2 * tp + fp + fn ? (2 * tp) / (2 * tp + fp + fn) : null,
      balancedAccuracy: recalls.length ? sum(recalls) / recalls.length : null,
      allTopics: { precision: rate(shared, given), recall: rate(shared, wanted) },
      intervals: clusterIntervals(clusters, STATISTICS, { iterations, seed }),
      misses: count(misses),
      trust: trust(rows, 'topic', groupOf),
      unknownReasons: count(rows.filter((r) => r.group === null).map((r) => r.labels.topic.reason)),
      perClass, confusion,
    },
    /** The same questions one step coarser. Uses topic answers and group-only answers alike. */
    group: { macroF1: STATISTICS.groupMacroF1(rows), trust: trust(rows, 'group', groupOf), ...perLabel(rows, 'group') },
    tone: {
      ...axisReport(rows, 'tone'),
      /** Of Reels labelled sad, breakup, anxious or angry: how many were that. */
      watched: rate(watched.filter((r) => r.labels.tone.tone === r.gold.tone).length, watched.length),
    },
    format: axisReport(rows, 'format'),
    language: axisReport(rows, 'language'),
    slices: {
      language: by((r) => [r.gold.language]),
      caption: by((r) => [captionState.get(r.gold.id) ?? 'unknown']),
      neededSignal: by((r) => (r.gold.neededSignal === null ? ['not-answered'] : r.gold.neededSignal.length ? r.gold.neededSignal : ['none'])),
      ambiguous: by((r) => [r.gold.ambiguous ? 'yes' : 'no']),
    },
    scores: scored.length
      ? { n: scored.length, ece: expectedCalibrationError(scored).ece, selective: riskCoverage(scored, topicRows.length) }
      : null,
    time: times.length ? { n: times.length, medianMs: at(0.5), p95Ms: at(0.95), where: predictions.run.where ?? 'not stated' } : null,
    /** These need other evidence than labels, and are not zero or fine because they are absent here. */
    notMeasured: ['capture', 'caption extraction', 'on-screen text errors', 'speech errors', 'reminders', 'memory and processor use'],
  };
}

/** Is a candidate better than a baseline on exactly the same Reels? */
export function compare({ gold, baseline, candidate, groups, groupOf, iterations, seed }) {
  const of = (predictions) => new Map(predictions.rows.map((row) => [row.id, row.labels]));
  const [a, b] = [of(baseline), of(candidate)];
  const pairs = [...gold].sort((x, y) => (x.id < y.id ? -1 : 1))
    .map((g) => ({ gold: g, a: judge(g, a.get(g.id), groupOf), b: judge(g, b.get(g.id), groupOf) }));
  const side = (name, rows) => rows.map((p) => p[name]);
  const difference = (statistic) => (rows) => {
    const [x, y] = [statistic(side('a', rows)), statistic(side('b', rows))];
    return x === null || y === null ? null : y - x;
  };
  const differences = Object.fromEntries(Object.entries(STATISTICS).map(([name, f]) => [name, difference(f)]));
  const intervals = clusterIntervals(clustersOf(pairs, groups), differences, { iterations, seed });
  const languages = {};
  for (const language of [...new Set(gold.map((g) => g.language))].sort()) {
    const rows = pairs.filter((p) => p.gold.language === language);
    languages[language] = { n: rows.length, difference: differences.exact(rows), small: rows.length < SMALL };
  }
  const after = headline(side('b', pairs));
  const watched = pairs.map((p) => p.b).filter((r) => r.labels.tone.status === 'known' && WATCHED_TONES.includes(r.labels.tone.tone));
  const tone = rate(watched.filter((r) => r.labels.tone.tone === r.gold.tone).length, watched.length);

  /** Paired test on Reels where only one of the two was right, silence on a Reel without a subject included. */
  const paired = (level) => {
    const judged = pairs.filter((p) => p.a.judged[level]);
    const right = rightAt(level);
    const [onlyBaseline, onlyCandidate] = [judged.filter((p) => right(p.a) && !right(p.b)).length, judged.filter((p) => right(p.b) && !right(p.a)).length];
    return { n: judged.length, onlyBaseline, onlyCandidate, p: mcnemar(onlyBaseline, onlyCandidate) };
  };

  // Too little data is its own result. It is neither a pass nor a failure.
  const verdict = (n, passed) => (n < SMALL ? 'not enough data' : passed ? 'pass' : 'fail');
  const dropped = Object.values(languages).filter((l) => l.difference !== null && l.difference < -GATES.languageDrop - 1e-9);
  return {
    baseline: baseline.run, candidate: candidate.run, n: pairs.length,
    onlyBaselineRight: pairs.filter((p) => p.a.correct && !p.b.correct).length,
    onlyCandidateRight: pairs.filter((p) => p.b.correct && !p.a.correct).length,
    difference: Object.fromEntries(Object.entries(differences).map(([name, f]) => [name, { value: f(pairs), ci: intervals[name] }])),
    languages,
    mcnemar: { topic: paired('topic'), group: paired('group') },
    gates: {
      'more topics right, interval above zero': verdict(pairs.length, intervals.exact !== null && intervals.exact[0] > 0),
      [`topic precision at least ${GATES.topicPrecision * 100}%`]: verdict(after.precision.n, after.precision.value >= GATES.topicPrecision),
      'topic precision not below the baseline': verdict(after.precision.n, (differences.precision(pairs) ?? 0) >= 0),
      [`watched tone precision at least ${GATES.watchedTonePrecision * 100}%`]: verdict(tone.n, tone.value >= GATES.watchedTonePrecision),
      // One language with too few Reels leaves this open, unless another already failed.
      [`no language more than ${GATES.languageDrop * 100} points worse`]:
        dropped.some((l) => !l.small) ? 'fail' : Object.values(languages).some((l) => l.small) ? 'not enough data' : 'pass',
    },
  };
}

/** Word or character error rate against a human transcript. Can exceed 1: extra words count too. */
export function errorRate(reference, hypothesis, unit = 'word') {
  const parts = (text) => {
    const clean = text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').trim().replace(/\s+/gu, ' ');
    return clean ? (unit === 'word' ? clean.split(' ') : [...clean]) : [];
  };
  const [r, h] = [parts(reference), parts(hypothesis)];
  let row = h.map((_, j) => j + 1);
  row.unshift(0);
  for (let i = 1; i <= r.length; i++) {
    const next = [i];
    for (let j = 1; j <= h.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
    row = next;
  }
  return { errors: row[h.length], length: r.length, rate: r.length ? row[h.length] / r.length : null };
}
