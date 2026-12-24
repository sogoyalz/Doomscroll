// Scoring a small labelled folder: plain-word checks, creator-separated folds,
// classifiers that learn from the labels themselves, and the report text.
// Pure functions; scripts/evaluate-pilot.mjs does the file handling.
// Nothing here returns captions or sample IDs: samples are named by their number.
import { answered, CANNOT_TELL, NO_TOPIC, validate } from './annotation.mjs';
import { MIN_CALIBRATION, SMALL } from './evaluation.mjs';
import { unknown } from './prediction-run.mjs';
import { ABSTAIN } from './metrics.mjs';

/** Learning needs this many labelled Reels, and this many per label for at least two labels. */
export const MIN_TRAIN = 30;
export const MIN_PER_LABEL = 5;
export const FOLDS = 5;

// ── labels ─────────────────────────────────────────────────────────────────

/** Splits one label file into usable records and problems in plain words. `fatal` means nothing can be used. */
export function checkFile(file, tasks, groupOf) {
  const number = new Map(tasks.samples.map((s, i) => [s.id, i + 1]));
  const fatal = validate({ ...file, annotations: [] }, tasks, groupOf);
  if (!Array.isArray(file.annotations)) fatal.push('it holds no list of answers');
  if (fatal.length) return { usable: [], problems: [], fatal };
  const problems = [];
  const seen = new Set();
  const usable = file.annotations.filter((a) => {
    const found = validate({ ...file, annotations: [a] }, tasks, groupOf).map((text) => text.replace(/^[^:]*: /, ''));
    if (seen.has(a.id)) found.push('answered twice; the first answer is used');
    seen.add(a.id);
    if (found.length) problems.push(`${number.has(a.id) ? `Sample ${number.get(a.id)}` : 'A sample that is not in this folder'}: ${found.join('; ')}`);
    return !found.length;
  });
  return { usable, problems, fatal };
}

/** Linked samples, and near-copies that were given different topics, by number. */
export function linkedSummary(tasks, groups, gold) {
  const number = new Map(tasks.samples.map((s, i) => [s.id, i + 1]));
  const label = new Map(gold.map((g) => [g.id, g.topic ?? g.group]));
  const linked = groups.filter((g) => g.length > 1);
  return {
    groups: groups.length,
    linked: linked.map((g) => g.map((id) => number.get(id)).sort((a, b) => a - b)),
    differ: linked.filter((g) => new Set(g.map((id) => label.get(id)).filter(Boolean)).size > 1).map((g) => g.map((id) => number.get(id)).sort((a, b) => a - b)),
  };
}

// ── learning from the pilot itself ─────────────────────────────────────────

/** Whole groups (one creator, near-copies) into folds of about equal size. Always the same for the same data. */
export function foldsOf(groups, k = FOLDS) {
  const folds = Array.from({ length: Math.min(k, groups.length) }, () => []);
  const sorted = groups.map((g) => [...g].sort()).sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1));
  for (const group of sorted) folds.reduce((least, f) => (f.length < least.length ? f : least)).push(...group);
  return folds;
}

/** The person's label at one level, NO_TOPIC included, or null when they gave none. */
const wanted = (gold, level) => {
  const topic = answered(gold, 'topic');
  if (level === 'topic') return topic;
  return topic === NO_TOPIC ? NO_TOPIC : gold.group ?? null;
};
const answer = (label, score, level, groupOf) => ({
  status: 'known', group: level === 'topic' ? groupOf(label) : label, topic: level === 'topic' ? label : null, secondary: [], score, calibrated: false,
});

/** Why nothing can be learned yet, with the numbers needed. Empty when it can. */
export function notEnough(gold, groups, level) {
  const labels = gold.map((g) => wanted(g, level)).filter(Boolean);
  const count = new Map();
  for (const l of labels) if (l !== NO_TOPIC) count.set(l, (count.get(l) ?? 0) + 1);
  const enough = [...count.values()].filter((n) => n >= MIN_PER_LABEL).length;
  const largest = Math.max(0, ...groups.map((g) => g.filter((id) => gold.some((x) => x.id === id)).length));
  const what = level === 'topic' ? 'topics' : 'topic groups';
  const problems = [];
  if (labels.length < MIN_TRAIN) problems.push(`${MIN_TRAIN} Reels labelled at this level are needed, there are ${labels.length}`);
  if (enough < 2) problems.push(`at least 2 ${what} with ${MIN_PER_LABEL} Reels each are needed, there ${enough === 1 ? 'is 1' : 'are 0'}`);
  if (gold.length && largest > gold.length / 2) problems.push(`more than half of the Reels are linked to one creator, so creators cannot be kept apart`);
  return problems.length ? `not enough labels: ${problems.join('; ')}` : '';
}

/**
 * Predictions for every sample from models that never saw its creator or a
 * near-copy of it. `fit(rows)` gets `{ id, label }` rows and returns
 * `(id) → { label, score }` or null when there is nothing to read.
 */
export function crossValidate({ tasks, gold, groups, level, groupOf, fit }) {
  const human = new Map(gold.map((g) => [g.id, wanted(g, level)]));
  const out = new Map();
  for (const held of foldsOf(groups)) {
    const away = new Set(held);
    const rows = tasks.samples.filter((s) => human.get(s.id) && !away.has(s.id)).map((s) => ({ id: s.id, label: human.get(s.id) }));
    const predict = rows.length ? fit(rows) : () => null;
    for (const id of held) {
      const guess = predict(id);
      out.set(id, !guess ? unknown('no-text') : guess.label === NO_TOPIC ? unknown(NO_TOPIC) : answer(guess.label, guess.score, level, groupOf));
    }
  }
  return tasks.samples.map(({ id }) => ({ id, labels: { topic: out.get(id), tone: unknown('not-measured'), format: unknown('not-measured'), language: unknown('not-measured') } }));
}

/** The floor every classifier has to clear: always the most common label. */
export const mostCommon = (rows) => {
  const count = {};
  for (const { label } of rows) count[label] = (count[label] ?? 0) + 1;
  const [[label, n]] = Object.entries(count).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return () => ({ label, score: n / rows.length });
};

/** TF-IDF with logistic regression, always answering. L is linear-model.ts, T is text-baseline.mjs. */
export const tfidf = (L, T, inputs) => (all) => {
  const count = {};
  for (const { label } of all) count[label] = (count[label] ?? 0) + 1;
  // The held-out part may contain some of a label's examples, so a few less are enough here.
  const rows = all.filter((r) => count[r.label] >= MIN_PER_LABEL - 2);
  const labels = [...new Set(rows.map((r) => r.label))].sort();
  if (!rows.length) return () => null;
  const counts = rows.map((r) => L.featureCounts(inputs.get(r.id)));
  const { vocabulary, idf } = T.buildVocabulary(counts);
  const X = counts.map((c) => L.vectorize(c, vocabulary, idf));
  const model = L.validateModel({
    format: L.LINEAR_MODEL_FORMAT, labels, features: L.DEFAULT_FEATURES, vocabulary, idf,
    ...T.trainLogReg(X, rows.map((r) => labels.indexOf(r.label)), labels.length, idf.length, L.softmax), temperature: 1,
  });
  return (id) => {
    const input = inputs.get(id);
    if (!input.captionText && !input.hashtags.length) return null;
    const { label, probability } = L.predict(model, input, 0);
    return { label, score: probability };
  };
};

// ── the report ─────────────────────────────────────────────────────────────

const pc = (v) => (v === null || v === undefined ? 'n/a' : `${Math.round(100 * v)}%`);
const range = (ci) => (ci ? ` (${Math.round(100 * ci[0])}–${Math.round(100 * ci[1])})` : '');
const rated = (r) => (r.n ? `${pc(r.value)}${range(r.ci)}, ${r.k}/${r.n}` : 'n/a');
const f1 = (v, ci) => (v === null ? 'n/a' : `${v.toFixed(2)}${ci ? ` (${ci.map((x) => x.toFixed(2)).join('–')})` : ''}`);
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const LEVEL_WORDS = { group: 'Broad groups (6)', topic: 'Exact topics (28)' };
const said = (label) => (label === ABSTAIN ? '(silent)' : label);

/** A classifier that only learned broad groups has nothing to say about exact topics. */
const speaks = (run, level) => level === 'group' || run.level !== 'group';
const summaryRows = (runs, level) => runs.filter((r) => speaks(r, level)).map(({ name, report: { topic: t, group: g, tone, time } }) => (level === 'group'
  ? [name, rated(t.group), rated(t.groupPrecision), pc(t.groupCoverage.value), f1(g.macroF1, t.intervals.groupMacroF1)]
  : [name, rated(t.exact), rated(t.precision), pc(t.coverage.value), f1(t.macroF1, t.intervals.macroF1), rated(tone.watched), time ? `${time.medianMs.toFixed(time.medianMs < 10 ? 1 : 0)} ms` : 'n/a']));

function calibrationText(trust) {
  if (!trust) return 'No scores to check.';
  const bins = trust.bins.filter((b) => b.n);
  return [
    trust.usable ? '' : `**Not usable:** ${trust.n} scored answers, and at least ${MIN_CALIBRATION} are needed. Shown only so that the calculation can be checked.\n`,
    table(['Score', 'Answers', 'Average score', 'Really right'], bins.map((b) => [`${b.range[0].toFixed(1)}–${b.range[1].toFixed(1)}`, b.n, pc(b.meanConfidence), pc(b.accuracy)])),
    `\nAverage gap between score and truth (ECE) ${trust.ece.toFixed(2)}, Brier score ${trust.brier.toFixed(2)}. Scores are not probabilities.`,
  ].filter(Boolean).join('\n');
}

function details({ name, report: r }) {
  const parts = [`### ${name}`, `Engine ${r.run.engine}, version ${r.run.version}, settings ${r.run.config}.`];
  for (const level of ['group', 'topic']) {
    const part = level === 'topic' ? r.topic : r.group;
    const { perClass, confusion, trust } = part;
    const labels = Object.entries(perClass).filter(([, c]) => c.support || c.fp);
    if (!labels.some(([, c]) => c.tp + c.fp)) { parts.push(`**${LEVEL_WORDS[level]}:** gave no answer at this level.`); continue; }
    parts.push(`**${LEVEL_WORDS[level]}**, average precision ${pc(part.macroPrecision)}, recall ${pc(part.macroRecall)}`, table(['Label', 'Reels', 'Precision', 'Recall', 'F1'], labels.map(([label, c]) => [
      label, c.support, c.tp + c.fp ? `${pc(c.precision)}${range(c.precisionCI)}` : 'n/a', c.support ? `${pc(c.recall)}${range(c.recallCI)}` : 'n/a', c.support ? f1(c.f1 ?? 0) : 'n/a'])));
    if (level === 'group') {
      const columns = [...new Set(Object.values(confusion).flatMap((row) => Object.keys(row)))].sort();
      parts.push('Your answer (rows) against its answer (columns):', table(['', ...columns.map(said)], Object.entries(confusion).sort().map(([gold, row]) => [gold, ...columns.map((c) => row[c] ?? '·')])));
    } else {
      const wrong = Object.entries(confusion).flatMap(([gold, row]) => Object.entries(row).filter(([p]) => p !== gold && p !== ABSTAIN).map(([p, n]) => [gold, p, n])).sort((a, b) => b[2] - a[2]);
      parts.push(`Mixed up (your answer → its answer): ${wrong.map(([g, p, n]) => `${g} → ${p}${n > 1 ? ` ×${n}` : ''}`).join(', ') || 'nothing'}. The full table is in the JSON file.`);
    }
    if (trust) parts.push('Answering less often, keeping only its highest scores:',
      table(['Share of Reels answered', ...trust.selective.map((s) => pc(s.coverage))], [['Right when answered', ...trust.selective.map((s) => (s.reachable ? `${pc(s.accuracy)} of ${s.answered}` : 'not reached'))]]),
      'Can its score be read as a chance?', calibrationText(trust));
  }
  const rows = (slices) => Object.entries(slices).map(([k, s]) => [k, s.n, rated(s.group), rated(s.exact), s.small ? `under ${SMALL}, too few` : '']);
  const head = (what) => [what, 'Reels', 'Group right', 'Topic right', ''];
  if (r.tone.coverage.k) parts.push(`**Tone:** right when answered ${rated(r.tone.precision)}, answered ${pc(r.tone.coverage.value)}. Sad, breakup, anxious or angry: right when said ${rated(r.tone.watched)}.`);
  parts.push(table(head('Language'), rows(r.slices.language)), table(head('What told you the topic'), rows(r.slices.neededSignal)));
  return parts.join('\n\n');
}

export function markdown(r) {
  const { labels: l, runs } = r;
  const synthetic = r.synthetic ? '> **SYNTHETIC: these labels or Reels are made up. No number here says anything about real Reels.**\n\n' : '';
  const out = [`# Pilot report`, `${synthetic}> **PILOT, a development set. This is NOT an independent test.** These Reels shape the label list and the choice of classifier, so results on them are too kind. They are registered as development only and can never be in a test set.`,
    `Made ${new Date(r.madeAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}. ${l.usable} of ${l.samples} Reels have a usable label.`];
  out.push('## Your labels');
  if (l.problems.length) out.push(`**${l.problems.length} records were left out.** Open the page, correct them and download again:\n\n${l.problems.map((p) => `- ${p}`).join('\n')}`);
  const count = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
  out.push([`- Exact topic: ${l.levels.topic}. Broad group only: ${l.levels.group}. No clear subject: ${l.levels.none}. Could not tell: ${l.levels.cannotTell}, left out of every score. Marked ambiguous: ${l.ambiguous}.`,
    `- Groups: ${count(l.counts.group)}`, `- Topics: ${count(l.counts.topic)}`, `- Language: ${count(l.counts.language)}`, `- Tone: ${count(l.counts.tone)}`,
    `- What told you: ${count(l.counts.evidence)}`, `- Not answered: format ${l.open.format}, second topic ${l.open.secondary}, how sure ${l.open.confidence}.`,
    `- Independent groups: ${l.linked.groups} for ${l.samples} Reels. ${l.linked.linked.length ? `Linked by creator or by nearly the same words: samples ${l.linked.linked.map((g) => g.join(' and ')).join('; ')}.` : 'No two Reels share a creator or nearly the same words.'}`,
    ...(l.linked.differ.length ? [`- Look again: linked samples with different topics: ${l.linked.differ.map((g) => g.join(' and ')).join('; ')}. That can be right.`] : []),
    ...(l.agreement ? [`- Two readers, ${l.agreement.shared} shared Reels: ${Object.entries(l.agreement.axes).map(([axis, k]) => `${axis} kappa ${k.all.kappa === null ? 'n/a' : k.all.kappa.toFixed(2)}`).join(', ')}. ${l.undecided} disagreements are not settled and left out.`] : [])].join('\n'));
  if (!runs.length) return out.join('\n\n') + '\n';

  if (l.usable < SMALL) out.push(`**Under ${SMALL} labelled Reels: too few to conclude anything.** The tables show that the tools work.`);
  out.push('## Results', 'Ranges in brackets are 95% intervals. When two ranges overlap a lot, this pilot cannot tell the two apart.',
    `### ${LEVEL_WORDS.group}`, table(['Classifier', 'Right of all', 'Right when answered', 'Answered', 'Macro F1'], summaryRows(runs, 'group')),
    `### ${LEVEL_WORDS.topic}`, table(['Classifier', 'Right of all', 'Right when answered', 'Answered', 'Macro F1', 'Sad, breakup, anxious, angry: right when said', 'Time per Reel'], summaryRows(runs, 'topic')),
    ['- Staying silent counts as a miss in "right of all". Reels where you gave only a group count only in the first table.',
      '- `most-common` always says the most common label. A classifier below it has learned nothing useful.',
      `- \`most-common\` and \`tfidf\` learned from your labels, in ${r.folds.length} parts; linked Reels were always kept in the same part. The others never saw a label.`,
      '- Files from the `predictions` folder are scored as they are. This tool cannot know whether they saw these labels.',
      '- Time is measured in Node, not in Chrome.'].join('\n'));
  if (r.failed.length) out.push('## Could not run', r.failed.map((f) => `- **${f.name}** could not run: ${f.reason}`).join('\n'));
  if (r.comparisons.length) out.push('## Against today\'s rules, on the same Reels', table(['Classifier', 'Level', 'Only rules right', 'Only this one right', 'p (exact McNemar)', 'Difference in "right of all"'],
    r.comparisons.flatMap(({ name, level: only, result }) => [['group', 'group'], ['topic', 'exact']].filter(([level]) => speaks({ level: only }, level)).map(([level, stat]) => {
      const m = result.mcnemar[level];
      const d = result.difference[stat];
      return [name, level, m.onlyBaseline, m.onlyCandidate, m.p === null ? 'no difference' : m.p < 0.001 ? '<0.001' : m.p.toFixed(3), d.value === null ? 'n/a' : `${d.value >= 0 ? '+' : ''}${Math.round(100 * d.value)} points${d.ci ? ` (${d.ci.map((v) => Math.round(100 * v)).join(' to ')})` : ''}`];
    }))), 'Silence on a Reel without a clear subject counts as right in the paired test. Several classifiers are compared here, so one p just under 0.05 is weak evidence.');
  out.push('## Each classifier in detail', ...runs.map(details));
  out.push('## Fingerprints', [`- Reels (tasks.json): \`${r.dataset.tasks}\``, `- Labels used: \`${r.dataset.labels}\``, `- Dataset version: \`${r.dataset.version}\`, guidelines ${r.dataset.guidelineVersion}`,
    `- Source code of the rules: \`${r.dataset.source}\``].join('\n'));
  return out.join('\n\n') + '\n';
}

/** Counts about the labels, without quoting anything. */
export function describeLabels(gold) {
  const count = (values) => values.reduce((o, v) => ({ ...o, [v]: (o[v] ?? 0) + 1 }), {});
  const open = (axis) => gold.filter((g) => g[axis] === null || g[axis] === undefined).length;
  return {
    levels: {
      topic: gold.filter((g) => g.topic && ![NO_TOPIC, CANNOT_TELL].includes(g.topic)).length,
      group: gold.filter((g) => !g.topic).length, none: gold.filter((g) => g.topic === NO_TOPIC).length, cannotTell: gold.filter((g) => g.topic === CANNOT_TELL).length,
    },
    ambiguous: gold.filter((g) => g.ambiguous).length,
    counts: {
      group: count(gold.map((g) => g.group).filter(Boolean)), topic: count(gold.map((g) => answered(g, 'topic')).filter((t) => t && t !== NO_TOPIC)),
      language: count(gold.map((g) => g.language)), tone: count(gold.map((g) => g.tone)), evidence: count(gold.flatMap((g) => g.neededSignal ?? [])),
    },
    open: { format: open('format'), secondary: open('secondary'), confidence: open('confidence') },
  };
}
