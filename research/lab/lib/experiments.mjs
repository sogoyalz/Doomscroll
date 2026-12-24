// The experiments behind run.mjs.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate } from '../../../scripts/lib/evaluation.mjs';
import { openRun, shortHash } from '../../../scripts/lib/prediction-run.mjs';
import { CANDIDATES, read, toLabels } from './candidates.mjs';
import { contextFor, loadSource, withText } from './context.mjs';
import { madeUp, NO_TOPIC, withGroups } from './data.mjs';
import { openEncoder } from './encoders.mjs';
import { fewShot, foldsOf } from './folds.mjs';
import { elsewhere } from './elsewhere.mjs';
import { merged } from './merged.mjs';
import { override } from './override.mjs';
import { prototypes, neighbours, ridgeHead, softmaxHead } from './scorers.mjs';
import { silence } from './silence.mjs';

export const FOLDS = 5;
export const REPEATS = 3;
const RESULTS = fileURLToPath(new URL('../results', import.meta.url));
const VECTORS = '.dev/lab-vectors';

export const percent = (x) => (x === null || x === undefined ? 'n/a' : (100 * x).toFixed(1));
const round = (x) => (typeof x === 'number' ? Math.round(x * 1e4) / 1e4 : Array.isArray(x) ? x.map(round) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, round(v)])) : x);
export const table = (head, rows) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
export function save(folder, name, value) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${name}.json`), JSON.stringify(round(value), null, 1) + '\n', { mode: folder === RESULTS || folder.startsWith(RESULTS) ? 0o644 : 0o600 });
}

/** A labelled dataset from scripts/annotation.mjs, without its test split. */
export function labelled(dir) {
  const read = (name) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  const { gold, splits } = read('gold.json');
  const creator = new Map(read('key.private.json').samples.map((k) => [k.id, k.group]));
  const tasks = new Map(read('tasks.json').samples.map((t) => [t.id, t]));
  const samples = gold.filter((g) => ['train', 'dev'].includes(splits[g.id]) && tasks.has(g.id)).map((g) => {
    const t = tasks.get(g.id);
    return { id: g.id, gold: g, input: { captionText: t.caption || null, hashtags: t.hashtags, audioName: null, ...(t.captionState !== 'unknown' && { captionCompleteness: t.captionState }) } };
  });
  return withGroups(samples, (s) => creator.get(s.id) ?? s.id);
}

/** Opens everything an experiment needs, and closes the encoder however it ends. */
async function using({ encoder: name, models, data }, samples, work, needsEncoder = true) {
  const source = await loadSource();
  const encoder = needsEncoder && name !== 'none' ? await openEncoder(name, { models }) : null;
  try {
    const ready = withText(samples, source);
    // Vectors of real captions are never written to disk.
    return await work(ready, await contextFor(ready, source, encoder, data ? null : VECTORS), source);
  } finally { await encoder?.close(); }
}

const chosen = ({ only, part: [k, n], encoder }) => {
  const list = [...CANDIDATES.values()].filter((c) => (!only || only.includes(c.id)) && (encoder !== 'none' || !c.needs.includes('encoder')));
  if (!list.length || only?.some((id) => !CANDIDATES.has(id))) throw new Error(`candidates: ${[...CANDIDATES.keys()].join(', ')}`);
  return list.filter((_, i) => i % n === k - 1);
};

/** Out-of-fold predictions: every caption is answered by a model that never saw it or its group. */
export function outOfFold(candidate, samples, ctx, repeats = REPEATS) {
  const rows = [];
  for (let r = 0; r < repeats; r++) for (const { train, test } of foldsOf(samples, FOLDS, 100 + r)) {
    const found = candidate.make(ctx).fit(train).predict(test);
    test.forEach((sample, i) => rows.push({ sample, repeat: r, prediction: found[i] }));
  }
  return rows;
}

/** One candidate's numbers, by the evaluation command's own scorer. Repeats of a caption stay in one group. */
export function summary(rows, source) {
  const id = ({ sample, repeat }) => `${sample.id}#${repeat}`;
  const groups = new Map();
  for (const row of rows) groups.set(row.sample.group, [...(groups.get(row.sample.group) ?? []), id(row)]);
  const { groupOf } = source.contract;
  const report = evaluate({
    gold: rows.map((row) => ({ neededSignal: [], secondary: [], ...row.sample.gold, id: id(row), status: 'made-up' })),
    predictions: { run: {}, rows: rows.map((row) => ({ id: id(row), labels: toLabels(row.prediction, groupOf) })) },
    tasks: { synthetic: true, basis: 'text', samples: [] }, groups: [...groups.values()], groupOf, iterations: 500, seed: 1,
  });
  const t = report.topic;
  // Judged on the topics the word lists know, so that their "learning" can be right for education.
  const old = rows.filter((r) => r.sample.gold.topic !== NO_TOPIC);
  const oldRight = old.filter((r) => { const said = r.prediction.topic; const word = r.prediction.legacy ?? (said && merged(said)); return word === merged(r.sample.gold.topic); }).length;
  return {
    captions: new Set(rows.map((r) => r.sample.id)).size, answers: rows.length,
    right: t.exact.value, rightInterval: t.intervals.exact, precision: t.precision.value, precisionInterval: t.intervals.precision, answered: t.coverage.value,
    macroF1: t.macroF1, macroF1Interval: t.intervals.macroF1, group: t.group.value, silentWhenNone: t.rightlySilent.value, rightOnOldTopics: oldRight / old.length,
    anyTopic: { precision: t.allTopics.precision.value, recall: t.allTopics.recall.value },
    languages: Object.fromEntries(Object.entries(report.slices.language).map(([k, v]) => [k, v.exact.value])),
    tone: { macroF1: report.tone.macroF1, watched: report.tone.watched, right: report.tone.precision.value, answered: report.tone.coverage.value },
    format: { macroF1: report.format.macroF1, right: report.format.precision.value, n: report.format.n },
  };
}

const line = (id, s) => [id, `${percent(s.right)} [${s.rightInterval.map(percent).join(', ')}]`, percent(s.precision), percent(s.answered), s.macroF1.toFixed(3), percent(s.rightOnOldTopics), percent(s.silentWhenNone), ...['en', 'hi-deva', 'hi-latn'].map((l) => percent(s.languages[l]))];
const HEAD = ['Candidate', 'Topic right', 'Right when answered', 'Answered', 'Macro F1', 'Right on the 22 old topics', 'Silent when no topic', 'English', 'Hindi', 'Hinglish'];

/** Results of the first encoder in results/, of any other in a folder with its name, of a labelled dataset beside it. */
const folderOf = ({ data, encoder }, what = '') => join(data ? join(data, 'lab') : RESULTS, encoder === 'multilingual-e5-small' ? '' : encoder.replace(/^.*\/|\.mjs$/g, ''), what);
const captionsOf = ({ data }) => {
  const samples = data ? labelled(data) : madeUp('dev');
  if (samples.length < 2 * FOLDS) throw new Error('Too few labelled Reels for cross-validation.');
  return samples;
};
/** An experiment on the training side: captions with words only, because it is about reading them. */
const onDev = (name, work, show) => (o) => using(o, captionsOf(o), (ready, ctx) => { const r = work(ready.filter((s) => s.text), ctx); save(folderOf(o), `${name}-dev`, r); console.log(show(r)); });

async function cv(options) {
  await using(options, captionsOf(options), (ready, ctx, source) => {
    for (const candidate of chosen(options)) {
      const started = performance.now();
      const result = summary(outOfFold(candidate, ready, ctx), source);
      save(folderOf(options, 'dev'), candidate.id, { candidate: candidate.id, about: candidate.about, encoder: ctx.encoder, ...result });
      console.log(line(candidate.id, result).join('  '), ` ${Math.round((performance.now() - started) / 1000)} s`);
    }
  });
}

function show(options) {
  for (const what of ['dev', 'heldout']) {
    const folder = folderOf(options, what);
    if (!existsSync(folder)) continue;
    const found = readdirSync(folder).filter((n) => n.endsWith('.json')).map((n) => JSON.parse(readFileSync(join(folder, n), 'utf8'))).sort((a, b) => b.right - a.right);
    console.log(`\n${what}\n${table(HEAD, found.map((r) => line(r.candidate, r)))}`);
  }
}

const FEW = { centroid: prototypes({}), mix: prototypes({ pull: 5 }), neighbours: neighbours({ k: 3 }), ridge: ridgeHead({ lambda: 1 }), softmax: softmaxHead({ lambda: 3e-4 }) };
/** Training on a few captions per topic. Settings are fixed in advance: a handful of captions cannot choose any. */
export function curve(folds, sizes, ctx) {
  const subject = (s) => s.gold.topic !== NO_TOPIC && s.gold.topic !== 'other';
  const out = {};
  for (const [name, scorer] of Object.entries(FEW)) for (const k of sizes) {
    const draws = Array.from({ length: k === 20 ? 1 : 10 }, (_, d) => {
      let right = 0; let n = 0;
      for (const { train, test } of folds) { const m = scorer(fewShot(train.filter(subject), k, 1000 * k + d), ctx); for (const s of test.filter(subject)) { n++; if (read(m, s, 'share').topic === s.gold.topic) right++; } }
      return right / n;
    }).sort((a, b) => a - b);
    (out[name] ??= {})[k] = { mean: draws.reduce((a, b) => a + b) / draws.length, lowest: draws[0], highest: draws.at(-1), draws: draws.length };
  }
  return out;
}
const curveTable = (out) => { const ks = Object.keys(out.mix); return table(['Topic right', ...ks.map((k) => `${k} per topic`)], Object.entries(out).map(([n, r]) => [n, ...ks.map((k) => `${percent(r[k].mean)} (${percent(r[k].lowest)} to ${percent(r[k].highest)})`)])); };

/** Writes down why the held-out half was opened. */
export function opened(reason, what, file = join(RESULTS, 'heldout-openings.json')) {
  if (!reason) throw new Error('This is the held-out half. Say why with --final "reason"; each use is recorded.');
  const log = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
  log.push({ at: new Date().toISOString(), what, reason });
  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(file, JSON.stringify(log, null, 1) + '\n');
}

async function heldout(options) {
  opened(options.final, 'all candidates, silence, rules against model, learning curve');
  const dev = new Set(madeUp('dev').map((s) => s.id));
  await using(options, madeUp(), async (ready, ctx, source) => {
    const [train, test] = [ready.filter((s) => dev.has(s.id)), ready.filter((s) => !dev.has(s.id))];
    for (const candidate of chosen(options)) {
      const found = candidate.make(ctx).fit(train).predict(test);
      const result = summary(test.map((sample, i) => ({ sample, repeat: 0, prediction: found[i] })), source);
      save(folderOf(options, 'heldout'), candidate.id, { candidate: candidate.id, encoder: ctx.encoder, ...result });
      console.log(line(candidate.id, result).join('  '));
    }
    const more = { silence: silence(ready, ctx, { train, test }), override: override(train, test, ctx), curve: curve([{ train, test }], [1, 3, 5, 10, 20], ctx) };
    for (const [name, value] of Object.entries(more)) save(folderOf(options), `${name}-heldout`, value);
    console.log([silence.table(more.silence), override.table(more.override), curveTable(more.curve)].join('\n\n'));
  });
}

async function predict({ data, split, candidate: id, accept, name, ...options }) {
  const candidate = CANDIDATES.get(id);
  if (!data || !['dev', 'test'].includes(split) || !candidate) throw new Error('usage: predict DIR --split dev|test --candidate ID');
  const run = openRun(data, split, name ?? `lab-${id}`);
  if (candidate.needs.includes('labels') && !run.train.length) throw new Error('The train split is empty. Label more Reels first.');
  const all = [...run.inputs].map(([key, input]) => ({ id: key, input, group: key, gold: run.train.find((g) => g.id === key) }));
  // The training folds inside a candidate keep creators and near-copies together.
  const groups = new Map(existsSync(join(data, 'key.private.json')) ? labelled(data).map((s) => [s.id, s.group]) : []);
  await using({ ...options, data }, all, async (ready, ctx, source) => {
    const model = candidate.make(ctx, { accept }).fit(ready.filter((s) => s.gold).map((s) => ({ ...s, gold: { secondary: [], ...s.gold }, group: groups.get(s.id) ?? s.id })));
    const of = new Map(ready.map((s) => [s.id, s]));
    const written = await run.write({ engine: `lab-${id}`, version: ctx.encoder?.version ?? '1', config: shortHash([id, accept, ctx.encoder, run.train.map((g) => [g.id, g.topic])]), where: 'Node, not a browser, sentence vectors not timed' },
      (_, key) => toLabels(model.predict([of.get(key)])[0], source.contract.groupOf));
    console.log(`${run.train.length} training Reels available. ${written} predictions written.`);
  }, candidate.needs.includes('encoder'));
}

export const COMMANDS = {
  list: () => console.log(table(['Candidate', 'What it does', 'Needs', 'Its score is'], [...CANDIDATES.values()].map((c) => [c.id, c.about, c.needs.join(', ') || 'nothing', c.confidenceKind]))),
  cv, heldout, predict, table: show,
  silence: onDev('silence', (ready, ctx) => silence(ready, ctx), silence.table),
  curve: onDev('curve', (ready, ctx) => curve(foldsOf(ready, FOLDS, 100), [1, 3, 5, 10], ctx), curveTable),
  override: onDev('override', (ready, ctx) => override(ready, null, ctx), override.table),
  elsewhere: (o) => elsewhere(o, using, save, folderOf(o)),
};
