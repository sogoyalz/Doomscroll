// Combines the rules with one model, using human-labelled dev Reels (roadmap B13). Research only.
//
//   node scripts/decide.mjs fit   DIR RULES MODEL --name NAME [--policy fused|rules-first|model-only|agreement]
//   node scripts/decide.mjs apply DIR RULES MODEL --name NAME --split test
//
// RULES and MODEL are run names without the split, e.g. `rules` for
// predictions-rules-dev.jsonl. Make the model run with --accept 0, so that
// weak answers are seen and judged here. `fit` writes the locked decision
// (decision-NAME.json) and dev predictions where each Reel was judged without
// its own group. `apply` uses the locked decision unchanged and refuses other
// rules, another model or another dataset. Prints counts, never captions.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { linkedGroups } from './lib/annotation.mjs';
import * as D from './lib/decision.mjs';
import * as E from './lib/evaluation.mjs';
import { fail, flagsOf, openRun, shortHash } from './lib/prediction-run.mjs';
import { loadModule } from './lib/sheet.mjs';

const [command, dir, rulesName, modelName, ...rest] = process.argv.slice(2);
const flag = flagsOf(rest);
const name = flag('--name');
const policy = flag('--policy', 'fused');
if (!['fit', 'apply'].includes(command) || !modelName || !name) fail('usage: decide.mjs fit|apply DIR RULES MODEL --name NAME');
if (!D.POLICIES.includes(policy)) fail(`--policy must be one of ${D.POLICIES.join(', ')}`);
const split = command === 'fit' ? 'dev' : flag('--split');
if (!['dev', 'test'].includes(split)) fail('--split must be dev or test');
const lock = join(dir, `decision-${name}.json`);
if (command === 'fit' && existsSync(lock)) fail(`${lock} already exists. Nothing was overwritten.`);
if (command === 'apply' && !existsSync(lock)) fail(`${lock} is missing. Run fit first.`);
if (command === 'apply' && split === 'dev') fail('fit already wrote honest dev predictions. apply is for the test split.');

const { write } = openRun(dir, split, name);
const contract = await loadModule('src/shared/content-contract.ts');
const text = readFileSync(join(dir, 'tasks.json'));
const tasks = JSON.parse(text);
const { gold, splits } = JSON.parse(readFileSync(join(dir, 'gold.json'), 'utf8'));
const dataset = createHash('sha256').update(text).digest('hex');
const ids = tasks.samples.map((s) => s.id).filter((id) => splits[id] === split);
const [rules, model] = [rulesName, modelName].map((run) => {
  const file = E.parsePredictions(readFileSync(join(dir, `predictions-${run}-${split}.jsonl`), 'utf8'));
  const problems = E.predictionProblems(file, { ids, dataset, split }, contract.labelProblems);
  if (problems.length) fail(`${run} cannot be used:\n${problems.slice(0, 20).join('\n')}`);
  return { run: file.run, labels: new Map(file.rows.map((r) => [r.id, r.labels])) };
});
const sources = [rules, model].map(({ run }) => ({ engine: run.engine, version: run.version, config: run.config }));
const pair = (id) => ({ id, rules: rules.labels.get(id), model: model.labels.get(id) });

let decision;
let answers;
if (command === 'fit') {
  const human = new Map(gold.map((g) => [g.id, g]));
  const samples = ids.map((id) => ({ ...pair(id), gold: human.get(id) }));
  if (samples.some((s) => !s.gold)) fail('Some dev Reels have no human label.');
  const key = JSON.parse(readFileSync(join(dir, 'key.private.json'), 'utf8'));
  answers = D.crossFit(samples, linkedGroups(tasks, key), policy, E.WATCHED_TONES);
  decision = { ...D.fit(samples, policy), needed: D.NEEDED, minCases: D.MIN_CASES, sources, dataset };
  writeFileSync(lock, JSON.stringify(decision, null, 2) + '\n', { mode: 0o600 });
} else {
  decision = JSON.parse(readFileSync(lock, 'utf8'));
  if (JSON.stringify(decision.sources) !== JSON.stringify(sources)) fail('These runs do not come from the rules and model the decision was made for.');
  if (decision.dataset !== dataset) fail('The decision was made on a different version of the dataset.');
  if (JSON.stringify(decision.needed) !== JSON.stringify(D.NEEDED)) fail('The needed chance has changed since the decision was locked.');
  answers = new Map(ids.map((id) => [id, D.decide(decision, pair(id), E.WATCHED_TONES)]));
}
const written = await write({ engine: `decision-${decision.policy}`, version: '1', config: shortHash(decision), where: 'offline combination' }, (_, id) => answers.get(id));
for (const [axis, curves] of Object.entries(decision.curves)) for (const [kind, curve] of Object.entries(curves))
  console.log(`${axis.padEnd(6)} ${kind.padEnd(15)} ${curve ? `${curve.right} of ${curve.cases} right` : `fewer than ${D.MIN_CASES} cases: not judged`}`);
console.log(`${written} decisions written to predictions-${name}-${split}.jsonl`);
