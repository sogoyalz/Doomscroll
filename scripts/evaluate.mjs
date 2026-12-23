// Scores any classifier against human labels made with scripts/annotation.mjs.
//
//   node scripts/evaluate.mjs predict DIR --split dev [--name rules]     run the built-in rules
//   node scripts/evaluate.mjs score   DIR NAME [--final "reason"]        one run
//   node scripts/evaluate.mjs compare DIR BASELINE CANDIDATE [--final "reason"]
//   node scripts/evaluate.mjs table   DIR                                all scored runs
//
// DIR is the dataset folder. Predictions are read from and written to
// DIR/predictions-NAME.jsonl, so other engines only have to produce that file
// (format: docs/research/EVALUATION_HARNESS.md). Prints counts, never captions.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as A from './lib/annotation.mjs';
import { sourceId } from './lib/build-id.mjs';
import * as E from './lib/evaluation.mjs';
import { loadModule } from './lib/sheet.mjs';

const args = process.argv.slice(2);
const flags = {};
const words = [];
for (let i = 0; i < args.length; i++) {
  if (!args[i].startsWith('--')) words.push(args[i]);
  else if (args[i + 1] === undefined || args[i + 1].startsWith('--')) fail(`${args[i]} needs a value`);
  else flags[args[i].slice(2)] = args[++i];
}
function fail(message) { console.error(message); process.exit(1); }
const [command, dir, ...names] = words;
if (!['predict', 'score', 'compare', 'table'].includes(command) || !dir) fail('commands: predict, score, compare, table. Each needs a dataset folder.');
const path = (name) => join(dir, name);
const bytes = (name) => (existsSync(path(name)) ? readFileSync(path(name)) : fail(`${name} is missing from the dataset folder.`));
const read = (name) => JSON.parse(bytes(name));
const sha = (name) => createHash('sha256').update(bytes(name)).digest('hex');
const save = (name, text) => writeFileSync(path(name), text, { mode: 0o600 });
const checked = (name) => (/^[a-z0-9][a-z0-9.-]{0,40}$/.test(name ?? '') ? name : fail('A run name uses small letters, digits, dots and dashes.'));

const percent = (r) => (r.value === null ? 'n/a' : `${(100 * r.value).toFixed(1)}% (${r.k}/${r.n})`);
const interval = (ci) => (ci ? `[${ci.map((v) => (100 * v).toFixed(1)).join(', ')}]` : '[n/a]');

const contract = await loadModule('src/shared/content-contract.ts');

if (command === 'predict') {
  const { split } = flags;
  const name = checked(flags.name ?? 'rules');
  const out = `predictions-${name}-${split}.jsonl`;
  if (!['train', 'dev', 'test'].includes(split)) fail('--split must be train, dev or test');
  if (existsSync(path(out))) fail(`${out} already exists. Nothing was overwritten.`);
  const { analyze } = await loadModule('src/shared/analysis.ts');
  const { LEXICON_VERSION } = await loadModule('src/shared/lexicon.ts');
  // Only the split is read from the label file, never a label.
  const { splits } = read('gold.json');
  const lines = [{ schema: E.PREDICTION_SCHEMA, run: {
    engine: 'local-rules', version: String(LEXICON_VERSION), config: sourceId(), dataset: sha('tasks.json'), split, where: 'Node, not a browser',
  } }];
  for (const sample of read('tasks.json').samples) {
    if (splits[sample.id] !== split) continue;
    const event = {
      id: sample.id, captionText: sample.caption || null, hashtags: sample.hashtags, audioName: sample.audio || null,
      ...(sample.captionState !== 'unknown' && { captionCompleteness: sample.captionState }),
    };
    const started = performance.now();
    const { automatic } = contract.fromEvent(event, analyze(event));
    lines.push({ id: sample.id, labels: automatic, ms: Math.round((performance.now() - started) * 1000) / 1000 });
  }
  save(out, lines.map((line) => JSON.stringify(line)).join('\n') + '\n');
  console.log(`${lines.length - 1} predictions written to ${out}`);
} else if (command === 'table') {
  const reports = readdirSync(dir).filter((n) => /^report-.*\.json$/.test(n)).sort().map((n) => [n.slice(7, -5), read(n)]);
  if (!reports.length) fail('No scored runs yet.');
  if (reports.some(([, r]) => r.synthetic)) console.log('SYNTHETIC DATA: these numbers say nothing about real Reels.\n');
  console.log('| Run | Split | Reels | Topic right | Right when answered | Answered | Macro F1 | Watched tone right |\n|---|---|---|---|---|---|---|---|');
  for (const [name, r] of reports) {
    const { topic: t } = r;
    console.log(`| ${name} | ${r.run.split} | ${t.n} | ${percent(t.exact)} ${interval(t.intervals.exact)} | ${percent(t.precision)} | ${percent(t.coverage)} | ${t.macroF1?.toFixed(3) ?? 'n/a'} | ${percent(r.tone.watched)} |`);
  }
} else {
  if (names.length !== (command === 'score' ? 1 : 2)) fail(command === 'score' ? 'score needs one run name' : 'compare needs a baseline and a candidate');
  const runs = names.map((name) => E.parsePredictions(bytes(`predictions-${checked(name)}.jsonl`).toString('utf8')));
  const { split } = runs[0].run;
  const tasks = read('tasks.json');
  const labels = read('gold.json');
  if (tasks.guidelineVersion !== contract.CONTRACT_LABELS)
    fail(`These labels follow guideline ${tasks.guidelineVersion}, but the code expects ${contract.CONTRACT_LABELS}.`);
  const gold = labels.gold.filter((g) => labels.splits[g.id] === split);
  if (!gold.length) fail(`The ${split} split is empty.`);
  const expected = { ids: gold.map((g) => g.id), dataset: sha('tasks.json'), split };
  runs.forEach((run, i) => {
    const problems = E.predictionProblems(run, expected, contract.labelProblems);
    if (problems.length) fail(`${names[i]} cannot be scored:\n${problems.slice(0, 20).join('\n')}`);
  });
  const key = read('key.private.json');
  const leaks = A.leaks(tasks, key, labels.splits);
  if (leaks.length) fail(`The splits leak: ${leaks.join('; ')}`);

  if (split === 'test') {
    if (!existsSync(path('freeze.json'))) fail('Freeze the dataset before opening the test split.');
    const lock = read('freeze.json');
    if (lock.tasks !== sha('tasks.json') || lock.gold !== sha('gold.json')) fail('The dataset changed after it was frozen.');
    if (!flags.final) fail('This is the test split. Say why with --final "reason"; each use is recorded and makes the set less independent.');
    const log = existsSync(path('evaluations.json')) ? read('evaluations.json') : { evaluations: [] };
    log.evaluations.push({ at: new Date().toISOString(), command, runs: names, reason: flags.final });
    save('evaluations.json', JSON.stringify(log, null, 2) + '\n');
    console.log(`Test split opened ${log.evaluations.length} time(s).`);
  }

  if (tasks.synthetic) console.log('SYNTHETIC DATA: these numbers say nothing about real Reels.');
  const shared = { gold, groups: A.linkedGroups(tasks, key), groupOf: contract.groupOf };
  if (command === 'score') {
    const report = E.evaluate({ ...shared, predictions: runs[0], tasks });
    save(`report-${names[0]}.json`, JSON.stringify(report, null, 2) + '\n');
    const { topic: t, tone } = report;
    console.log(`${names[0]} on ${split}: ${t.n} Reels from ${report.independentGroups} independent groups${t.n < E.SMALL ? ' (too few to conclude anything)' : ''}`);
    console.log(`  topic right          ${percent(t.exact)} ${interval(t.intervals.exact)}`);
    console.log(`  right when answered  ${percent(t.precision)} ${interval(t.intervals.precision)}`);
    console.log(`  answered             ${percent(t.coverage)} ${interval(t.intervals.coverage)}`);
    console.log(`  right broad group    ${percent(t.group)}`);
    console.log(`  silent when no topic ${percent(t.rightlySilent)}`);
    console.log(`  watched tone right   ${percent(tone.watched)}`);
    for (const [language, s] of Object.entries(report.slices.language))
      console.log(`  ${language.padEnd(8)} topic right ${percent(s.exact)}${s.small ? ', too few' : ''}`);
    console.log(`  misses: ${Object.entries(t.misses).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
    console.log(`  not measured here: ${report.notMeasured.join(', ')}`);
  } else {
    const result = E.compare({ ...shared, baseline: runs[0], candidate: runs[1] });
    save(`compare-${names.join('-vs-')}.json`, JSON.stringify(result, null, 2) + '\n');
    console.log(`${names[1]} compared with ${names[0]} on the same ${result.n} ${split} Reels`);
    for (const [name, d] of Object.entries(result.difference))
      console.log(`  ${name.padEnd(10)} ${d.value === null ? 'n/a' : `${d.value >= 0 ? '+' : ''}${(100 * d.value).toFixed(1)} points`} ${interval(d.ci)}`);
    console.log(`  only ${names[0]} right: ${result.onlyBaselineRight}, only ${names[1]} right: ${result.onlyCandidateRight}`);
    for (const [gate, verdict] of Object.entries(result.gates)) console.log(`  ${verdict.toUpperCase().padEnd(15)} ${gate}`);
  }
}
