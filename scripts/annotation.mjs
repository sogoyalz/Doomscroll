// Blind, multi-axis annotation workflow. See docs/research/ANNOTATION_WORKFLOW.md.
//
//   node scripts/annotation.mjs prepare  export.csv --out DIR --consent REF [--basis text|reel] [--limit N]
//   node scripts/annotation.mjs validate DIR/tasks.json labels-a.json [labels-b.json]
//   node scripts/annotation.mjs agree    DIR/tasks.json labels-a.json labels-b.json
//   node scripts/annotation.mjs build    DIR --labels a.json,b.json [--decisions d.json] --seed S
//                                        [--test-from YYYY-MM] [--pilot ids.json]
//   node scripts/annotation.mjs freeze   DIR
//   node scripts/annotation.mjs check    DIR
//   node scripts/annotation.mjs withdraw DIR ID[,ID…]
//
// Prints counts and sample ids only, never captions. Real data may only be
// written outside the repository or under its ignored research/ folders.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRecords } from './lib/sheet.mjs';
import * as A from './lib/annotation.mjs';

const root = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const args = process.argv.slice(2);
const command = args.shift();
const flags = {};
const files = [];
for (let i = 0; i < args.length; i++) {
  if (!args[i].startsWith('--')) files.push(args[i]);
  else if (args[i + 1] === undefined || args[i + 1].startsWith('--')) fail(`${args[i]} needs a value`);
  else flags[args[i].slice(2)] = args[++i];
}
function fail(message) { console.error(message); process.exit(1); }
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const list = (value) => (value ? value.split(',').filter(Boolean) : []);

/** Refuses to put real data where Git could pick it up. */
function privateDir(dir, synthetic) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const inside = relative(root, realpathSync(dir)).split(sep).join('/');
  if (!synthetic && !inside.startsWith('..') && !/^research\/(raw|processed)(\/|$)/.test(inside))
    fail('Real data must stay outside the repository, or under research/raw or research/processed.');
}
const unfrozen = (dir) => existsSync(join(dir, 'freeze.json')) && fail('This dataset is frozen. Start a new version instead.');

if (command === 'prepare') {
  const [source] = files;
  if (!source || !flags.out) fail('usage: prepare export.csv --out DIR --consent REF');
  const synthetic = flags.synthetic === 'yes';
  if (!synthetic && !flags.consent) fail('--consent is required: a reference to the consent or authorisation that covers this data.');
  privateDir(flags.out, synthetic);
  if (existsSync(join(flags.out, 'tasks.json'))) fail('tasks.json already exists there. Nothing was overwritten.');
  const labels = read(join(root, 'research/annotation/labels.json'));
  const rows = source.endsWith('.json') ? read(source) : readRecords(source);
  const { tasks, key } = A.prepare(rows, {
    labels, synthetic, basis: flags.basis ?? 'text', limit: Number(flags.limit ?? Infinity),
    secret: synthetic ? 'synthetic' : randomBytes(32).toString('hex'),
  });
  write(join(flags.out, 'tasks.json'), tasks);
  write(join(flags.out, 'key.private.json'), { ...key, consent: flags.consent ?? 'synthetic' });
  console.log(`${tasks.samples.length} samples from ${rows.length} rows. Give annotators tasks.json only; keep key.private.json.`);
} else if (command === 'validate' || command === 'agree') {
  const [taskFile, ...labelFiles] = files;
  if (!taskFile || !labelFiles.length) fail(`usage: ${command} tasks.json labels-a.json labels-b.json`);
  const tasks = read(taskFile);
  const all = labelFiles.map(read);
  let bad = 0;
  all.forEach((file, i) => {
    const problems = A.validate(file, tasks);
    bad += problems.length;
    console.log(`${basename(labelFiles[i])}: ${file.annotations?.length ?? 0}/${tasks.samples.length} labelled, ${problems.length} problems`);
    for (const problem of problems.slice(0, 20)) console.log(`  ${problem}`);
  });
  if (bad) process.exit(1);
  if (command === 'agree') {
    if (all.length !== 2) fail('agree compares exactly two files');
    const result = A.agreement(...all);
    const show = (k) => (k.kappa === null ? 'n/a' : k.kappa.toFixed(2)) + ` (n=${k.n})`;
    console.log(`${result.shared} samples labelled by both, ${result.onlyOne} by one only`);
    for (const [axis, k] of Object.entries(result.axes))
      console.log(`  ${axis.padEnd(9)} kappa ${show(k.all)}, without ambiguous ${show(k.withoutAmbiguous)}`);
    console.log(`${result.disagreements.length} to adjudicate:`);
    for (const d of result.disagreements) console.log(`  ${d.id}: ${d.axes.join(', ')}`);
  }
} else if (command === 'build') {
  const [dir] = files;
  if (!dir || !flags.labels || !flags.seed) fail('usage: build DIR --labels a.json,b.json --seed S');
  unfrozen(dir);
  const tasks = read(join(dir, 'tasks.json'));
  privateDir(dir, tasks.synthetic);
  const key = read(join(dir, 'key.private.json'));
  const all = list(flags.labels).map(read);
  const problems = all.flatMap((file) => A.validate(file, tasks));
  if (new Set(all.map((f) => f.annotator)).size !== all.length) problems.push('the same annotator appears twice');
  const decisions = flags.decisions ? read(flags.decisions) : null;
  if (decisions) problems.push(...A.validate(decisions, tasks));
  if (problems.length) fail(problems.slice(0, 20).join('\n'));
  const { gold, open } = A.adjudicate(all, decisions?.annotations);
  if (open.length) fail(`${open.length} disagreements still need a decision: ${open.slice(0, 20).join(', ')}`);
  const assigned = A.split(tasks, key, { seed: flags.seed, testFrom: flags['test-from'] ?? null, exclude: flags.pilot ? read(flags.pilot) : [] });
  const splits = Object.fromEntries(gold.filter((g) => assigned[g.id]).map((g) => [g.id, assigned[g.id]]));
  write(join(dir, 'gold.json'), { schema: A.SCHEMA, synthetic: tasks.synthetic, guidelineVersion: tasks.guidelineVersion, seed: flags.seed, gold, splits });
  write(join(dir, 'manifest.json'), { ...A.summarise(tasks, gold, splits), consent: key.consent, annotators: all.length });
  console.log(`${gold.length} labelled samples:`, read(join(dir, 'manifest.json')).splits);
} else if (command === 'freeze' || command === 'check') {
  const [dir] = files;
  if (!dir) fail(`usage: ${command} DIR`);
  const tasks = read(join(dir, 'tasks.json'));
  const { splits } = read(join(dir, 'gold.json'));
  const found = A.leaks(tasks, read(join(dir, 'key.private.json')), splits);
  if (found.length) fail(found.join('\n'));
  const hashes = { tasks: sha(join(dir, 'tasks.json')), gold: sha(join(dir, 'gold.json')) };
  const lock = join(dir, 'freeze.json');
  if (command === 'freeze') {
    unfrozen(dir);
    write(lock, { ...hashes, frozenAt: new Date().toISOString(), testSamples: Object.values(splits).filter((s) => s === 'test').length });
    console.log('Frozen. Test samples must not be used for training, tuning or examples.');
  } else {
    if (!existsSync(lock)) fail('Not frozen.');
    const saved = read(lock);
    if (saved.tasks !== hashes.tasks || saved.gold !== hashes.gold) fail('The dataset changed after it was frozen.');
    console.log(`Unchanged since ${saved.frozenAt}. No linked samples cross the splits.`);
  }
} else if (command === 'withdraw') {
  const [dir, ids] = files;
  if (!dir || !ids) fail('usage: withdraw DIR ID[,ID…]');
  let removed = 0;
  // Every JSON file in the folder, annotator files included. A withdrawal
  // overrides a freeze: the lock is left in place so `check` reports it.
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.json') && !['freeze.json', 'manifest.json'].includes(n))) {
    const file = join(dir, name);
    const before = readFileSync(file, 'utf8');
    const parsed = JSON.parse(before);
    if (Array.isArray(parsed)) continue;
    const after = A.withdraw(parsed, list(ids));
    if (JSON.stringify(after) === JSON.stringify(parsed)) continue;
    write(file, after);
    removed++;
  }
  // Prediction files (scripts/evaluate.mjs) name samples too, one per line.
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.jsonl'))) {
    const file = join(dir, name);
    const lines = readFileSync(file, 'utf8').split('\n');
    const kept = lines.filter((line) => !line.trim() || !list(ids).includes(JSON.parse(line).id));
    if (kept.length === lines.length) continue;
    writeFileSync(file, kept.join('\n'), { mode: 0o600 });
    removed++;
  }
  if (existsSync(join(dir, 'gold.json')) && existsSync(join(dir, 'manifest.json'))) {
    const { gold, splits } = read(join(dir, 'gold.json'));
    const old = read(join(dir, 'manifest.json'));
    write(join(dir, 'manifest.json'), { ...A.summarise(read(join(dir, 'tasks.json')), gold, splits), consent: old.consent, annotators: old.annotators });
  }
  console.log(`Removed from ${removed} files. Delete copies held by annotators and in backups too.`);
} else {
  fail('commands: prepare, validate, agree, build, freeze, check, withdraw');
}
