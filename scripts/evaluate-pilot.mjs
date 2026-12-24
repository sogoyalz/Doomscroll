// One command after labelling: checks the labels, runs every classifier that
// can run here, and writes one report into the private folder.
//
//   node scripts/evaluate-pilot.mjs DIR [--labels ~/Downloads/labels-reader-1.json]
//        [--models FOLDER] [--only rules,tfidf,deberta,e5-small,e5-mini,e5-described]
//
// Reads DIR/tasks.json, DIR/labels-*.json and extra predictions in
// DIR/predictions/*.jsonl (format: docs/research/EVALUATION_HARNESS.md).
// Writes DIR/pilot-report.md, DIR/pilot-report.json and DIR/pilot-runs/.
// The Reels become development only (scripts/lib/registry.mjs). Downloads
// nothing. Prints counts, never captions.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as A from './lib/annotation.mjs';
import { sourceId } from './lib/build-id.mjs';
import * as N from './lib/engines.mjs';
import * as E from './lib/evaluation.mjs';
import * as P from './lib/pilot.mjs';
import { fail, flagsOf, shortHash } from './lib/prediction-run.mjs';
import * as R from './lib/registry.mjs';
import { loadModule } from './lib/sheet.mjs';
import * as T from './lib/text-baseline.mjs';

const [folder, ...rest] = process.argv.slice(2);
const flag = flagsOf(rest);
if (!folder || folder.startsWith('--')) fail('usage: evaluate-pilot.mjs DIR [--labels FILE]\nDIR is the folder with tasks.json, for example ~/doomscroll-data/pilot-1');
const dir = resolve(folder);
const given = flag('--labels') && resolve(flag('--labels'));
const models = flag('--models') ? [resolve(flag('--models'))] : N.MODEL_FOLDERS;
const only = flag('--only')?.split(',');
// The scripts read the source of the rules, so they work from any folder.
process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));

const path = (...names) => join(dir, ...names);
const sha = (text) => createHash('sha256').update(text).digest('hex');
const save = (name, text) => writeFileSync(path(name), text, { mode: 0o600 });
function read(file, what) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) {
    return fail(error.code === 'ENOENT' ? `${what} is missing: ${file}` : `${what} cannot be read, it may be damaged: ${file}`);
  }
}

// ── the folder ─────────────────────────────────────────────────────────────
const tasks = read(path('tasks.json'), 'The task file');
const dataset = sha(readFileSync(path('tasks.json')));
if (existsSync(path('freeze.json')) || (existsSync(path('gold.json')) && Object.values(read(path('gold.json'), 'gold.json').splits ?? {}).includes('test')))
  fail('This folder has a test split. This command would open it. Use scripts/evaluate.mjs, which guards the test split.');
const key = existsSync(path('key.private.json')) ? read(path('key.private.json'), 'The key') : null;
if (!key) console.log('key.private.json is missing, so Reels by one creator cannot be recognised. Only nearly equal words are linked.');
const contract = await loadModule('src/shared/content-contract.ts');
if (tasks.guidelineVersion !== contract.CONTRACT_LABELS) fail(`These Reels were prepared for guidelines ${tasks.guidelineVersion}, but this version expects ${contract.CONTRACT_LABELS}.`);

// ── the labels ─────────────────────────────────────────────────────────────
if (given) {
  const file = read(given, 'The labels file');
  if (!/^[a-z0-9-]{2,20}$/.test(file.annotator ?? '')) fail('That is not a labels file from the labelling page.');
  // A second download gets a new name, and the command from the guide still names the first one.
  const newer = readdirSync(dirname(given)).filter((n) => n.startsWith(`labels-${file.annotator} (`) && n.endsWith('.json') && statSync(join(dirname(given), n)).mtimeMs > statSync(given).mtimeMs);
  if (newer.length) console.log(`NOTE: there is a newer download, "${newer.sort().at(-1)}". You named an older one. To use the newer, name it in quotes after --labels.`);
  const target = path(`labels-${file.annotator}.json`);
  if (given !== target) {
    if (existsSync(target) && !readFileSync(target).equals(readFileSync(given))) {
      mkdirSync(path('older-labels'), { recursive: true, mode: 0o700 });
      renameSync(target, path('older-labels', `${Math.round(statSync(target).mtimeMs)}-${basename(target)}`));
      console.log('The labels that were here before are now in older-labels.');
    }
    writeFileSync(target, readFileSync(given), { mode: 0o600 });
  }
}
// Browsers name a second download "labels-reader-1 (1).json": the newest file of each reader counts.
const newest = new Map();
for (const name of readdirSync(dir).filter((n) => /^labels-.*\.json$/.test(n)).sort((a, b) => statSync(path(a)).mtimeMs - statSync(path(b)).mtimeMs)) {
  const file = read(path(name), 'A labels file');
  if (newest.has(file.annotator)) console.log(`Several files from ${file.annotator}. The newest is used: ${name}`);
  newest.set(file.annotator, { name, file });
}
const problems = [];
const files = [];
for (const { name, file } of newest.values()) {
  const checked = P.checkFile(file, tasks, contract.groupOf);
  if (checked.fatal.length) { problems.push(`The whole file ${name}: ${checked.fatal.join('; ')}`); continue; }
  problems.push(...checked.problems);
  if (checked.usable.length) files.push({ ...file, annotations: checked.usable });
}
const decisions = existsSync(path('decisions.json')) ? P.checkFile(read(path('decisions.json'), 'The decisions file'), tasks, contract.groupOf) : null;
problems.push(...(decisions?.problems ?? []), ...(decisions?.fatal ?? []));
const { gold, open } = A.adjudicate(files, decisions?.usable);
// Older label files have no group of their own.
for (const g of gold) g.group ??= [A.NO_TOPIC, A.CANNOT_TELL, null].includes(g.topic) ? null : contract.groupOf(g.topic);

const groups = A.linkedGroups(tasks, key ?? { samples: [] });
const synthetic = Boolean(tasks.synthetic || files.some((f) => f.synthetic));
const report = {
  schema: 1, kind: 'pilot, development set, not an independent test', synthetic, madeAt: new Date().toISOString(),
  dataset: { tasks: dataset, labels: sha(JSON.stringify(gold)), version: shortHash([dataset, gold]), guidelineVersion: tasks.guidelineVersion, forms: files.map((f) => f.form ?? 'full'), source: sourceId() },
  labels: {
    samples: tasks.samples.length, usable: gold.length, readers: files.length, problems, undecided: open.length,
    ...P.describeLabels(gold), linked: P.linkedSummary(tasks, groups, gold), agreement: files.length === 2 ? A.agreement(...files) : null,
  },
  folds: P.foldsOf(groups).map((f) => f.length), minimum: { train: P.MIN_TRAIN, perLabel: P.MIN_PER_LABEL, conclusions: E.SMALL, calibration: E.MIN_CALIBRATION },
  runs: [], failed: [], comparisons: [],
};
// Sample IDs stay out of the report.
if (report.labels.agreement) delete report.labels.agreement.disagreements;
const finish = () => {
  save('pilot-report.json', JSON.stringify(report, null, 2) + '\n');
  save('pilot-report.md', P.markdown(report));
};

if (synthetic) console.log('SYNTHETIC: made-up labels or Reels. These numbers say nothing about real Reels.');
console.log(`${gold.length} of ${tasks.samples.length} Reels have a usable label.${open.length ? ` ${open.length} more wait for a decision, because two readers differ.` : ''}`);
if (problems.length) console.log(`${problems.length} problems:\n${problems.slice(0, 10).map((p) => `  ${p}`).join('\n')}${problems.length > 10 ? '\n  … all are in the report' : ''}`);
if (!gold.length) {
  finish();
  const waiting = existsSync(join(homedir(), 'Downloads')) ? readdirSync(join(homedir(), 'Downloads')).filter((n) => /^labels-[a-z0-9-]+( \(\d+\))?\.json$/.test(n)) : [];
  console.log(waiting.length
    ? `\nThere is a labels file in Downloads. Run this:\n  node "${fileURLToPath(import.meta.url)}" "${dir}" --labels "${join(homedir(), 'Downloads', waiting.sort().at(-1))}"`
    : `\nThere are no labels yet. Do this:\n  1. Open ${existsSync(path('annotate.html')) ? path('annotate.html') : 'tools/annotate.html, with the tasks.json of this folder,'} in Chrome.\n  2. Label the Reels. Press D at the end, or whenever you want to stop.\n  3. Run this command again with: --labels ~/Downloads/labels-reader-1.json`);
  process.exit(0);
}

// From here on these Reels influence decisions, so they are development for good.
if (!synthetic && key) {
  const file = join(dirname(dir), R.REGISTRY_FILE);
  const { registry, added } = R.register(existsSync(file) ? read(file, 'The registry') : R.emptyRegistry(), tasks, key, basename(dir));
  if (added) { writeFileSync(file, JSON.stringify(registry, null, 2) + '\n', { mode: 0o600 }); console.log(`${added} Reels are now registered as development only, in ${file}`); }
}

// ── the classifiers ────────────────────────────────────────────────────────
mkdirSync(path('pilot-runs'), { recursive: true, mode: 0o700 });
const ids = gold.map((g) => g.id);
const shared = { gold, groups, groupOf: contract.groupOf };
let rules = null;
const missed = (name, reason) => { report.failed.push({ name, reason }); console.log(`  ${name.padEnd(20)} could not run: ${reason}`); };
function score(name, predictions, level = null) {
  // Predictions may cover Reels that have no label yet. Those are not scored.
  const wanted = new Set(ids);
  const known = new Set(tasks.samples.map((s) => s.id));
  const rows = predictions.rows.filter((r) => wanted.has(r.id) || !known.has(r.id));
  const file = { run: predictions.run, rows };
  const found = E.predictionProblems(file, { ids, dataset, split: file.run.split === 'test' ? 'dev' : file.run.split }, contract.labelProblems);
  if (found.length) return missed(name, found.slice(0, 3).map((p) => p.replace(/^s-\w+: /, 'a sample: ')).join('; '));
  report.runs.push({ name, level, report: E.evaluate({ ...shared, predictions: file, tasks }) });
  if (name === 'rules') rules = file;
  else if (rules) report.comparisons.push({ name, level, result: E.compare({ ...shared, baseline: rules, candidate: file }) });
  const { topic: t } = report.runs.at(-1).report;
  const show = (r) => (r.n ? `${Math.round(100 * r.value)}% (${r.k}/${r.n})` : 'n/a');
  return console.log(`  ${name.padEnd(20)} group right ${show(t.group).padEnd(13)}${level === 'group' ? '' : ` topic right ${show(t.exact)}`}`);
}
const header = (run) => ({ ...run, dataset, split: 'dev' });
const chosen = (name) => !only || only.includes(name);

console.log('Running the classifiers. The models need a minute or two the first time.');
if (chosen('rules')) {
  const engine = await N.rulesEngine();
  score('rules', { run: header(engine.run), rows: await N.runEngine(engine, tasks.samples) });
}
const L = await loadModule('src/shared/linear-model.ts');
const inputs = new Map(tasks.samples.map((s) => [s.id, N.inputOf(s)]));
for (const [name, fit, needs] of [['most-common', P.mostCommon, false], ['tfidf', P.tfidf(L, T, inputs), true]]) {
  if (!chosen(name)) continue;
  for (const level of ['group', 'topic']) {
    const reason = needs ? P.notEnough(gold, groups, level) : groups.length < 2 ? 'not enough labels: Reels by at least 2 creators are needed' : '';
    if (reason) { missed(`${name}-${level}`, reason); continue; }
    const rows = P.crossValidate({ ...shared, tasks, level, fit });
    score(`${name}-${level}`, { run: header({ engine: `${name}, ${report.folds.length} parts`, version: '1', config: shortHash([P.MIN_PER_LABEL, gold.map((g) => [g.id, g.topic, g.group])]), where: 'Node, not a browser' }), rows }, level);
  }
}
/** Model answers do not depend on the labels, so they are kept for the next run. */
async function kept(name, run, answer) {
  const file = path('pilot-runs', `${name}.jsonl`);
  let saved = null;
  try { saved = E.parsePredictions(readFileSync(file, 'utf8')); } catch { /* none yet, or damaged: run again */ }
  if (JSON.stringify(saved?.run) !== JSON.stringify(run) || saved.rows.length !== tasks.samples.length) {
    saved = { run, rows: await answer() };
    writeFileSync(file, [{ schema: E.PREDICTION_SCHEMA, run }, ...saved.rows].map((l) => JSON.stringify(l)).join('\n') + '\n', { mode: 0o600 });
  }
  return saved;
}
for (const model of N.MODEL_KEYS) {
  const name = N.MODEL_NAMES[model];
  if (!chosen(name)) continue;
  try {
    const engine = await N.modelEngine(model, models);
    try { score(name, await kept(name, header(engine.run), () => N.runEngine(engine, tasks.samples))); } finally { await engine.close(); }
  } catch (error) { missed(name, error.message); }
}
// The lab's best candidate that needs no labels: four sentences per topic, averaged. It always names a topic.
if (chosen('e5-described')) {
  try {
    const { describeAll } = await import('../research/lab/lib/unlabelled.mjs');
    const lab = await describeAll(tasks.samples.map((t) => ({ id: t.id, input: N.inputOf(t) })), models);
    score('e5-described', await kept('e5-described', header(lab.run), lab.answer));
  } catch (error) { missed('e5-described', error.message); }
}
const extra = existsSync(path('predictions')) ? readdirSync(path('predictions')).filter((n) => n.endsWith('.jsonl')).sort() : [];
for (const name of extra) {
  try { score(basename(name, '.jsonl'), E.parsePredictions(readFileSync(path('predictions', name), 'utf8'))); } catch (error) { missed(basename(name, '.jsonl'), error.message); }
}

finish();
console.log(`\nPILOT, a development set, not an independent test.${gold.length < E.SMALL ? ` Under ${E.SMALL} labels: too few to conclude anything.` : ''}\nReport: ${path('pilot-report.md')}`);
