// Blind, multi-axis annotation workflow. See docs/research/ANNOTATION_WORKFLOW.md.
//
//   node scripts/annotation.mjs prepare  export.csv --out DIR --consent REF [--basis text|reel] [--limit N]
//   node scripts/annotation.mjs page     DIR [--reader reader-1]     one private page with the tasks inside
//   node scripts/annotation.mjs register DIR                         these Reels are development only, for good
//   node scripts/annotation.mjs validate DIR/tasks.json labels-a.json [labels-b.json]
//   node scripts/annotation.mjs agree    DIR/tasks.json labels-a.json labels-b.json
//   node scripts/annotation.mjs build    DIR --labels a.json,b.json [--decisions d.json] --seed S
//                                        [--test-from YYYY-MM] [--pilot ids.json]
//   node scripts/annotation.mjs freeze   DIR
//   node scripts/annotation.mjs check    DIR
//   node scripts/annotation.mjs withdraw DIR ID[,ID…]
//
// `prepare`, `register`, `build` and `freeze` use development-registry.json next to
// the dataset folder, or --registry FILE (scripts/lib/registry.mjs).
//
// Prints counts and sample ids only, never captions. Real data may only be
// written outside the repository or under its ignored research/ folders.
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRecords } from './lib/sheet.mjs';
import * as A from './lib/annotation.mjs';
import { embedTasks, howTo, insideGit, readEmbedded } from './lib/label-page.mjs';
import * as R from './lib/registry.mjs';
import { loadModule } from './lib/sheet.mjs';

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
/** Where the registry is, and what is in it. Real data without one is worth a warning. */
const registryFile = (dir) => flags.registry ?? join(dirname(resolve(dir)), R.REGISTRY_FILE);
const registryOf = (dir) => (existsSync(registryFile(dir)) ? read(registryFile(dir)) : null);
const warnUnregistered = (dir, synthetic) => {
  if (!synthetic && !existsSync(registryFile(dir)))
    console.warn(`No ${R.REGISTRY_FILE} was found next to this folder, so Reels used in an earlier pilot cannot be recognised. Name it with --registry.`);
};
const groupOf = async () => (await loadModule(join(root, 'src/shared/content-contract.ts'))).groupOf;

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
    labels, synthetic, basis: flags.basis ?? 'text', limit: Number(flags.limit ?? Infinity), registry: registryOf(flags.out),
    secret: synthetic ? 'synthetic' : randomBytes(32).toString('hex'),
  });
  write(join(flags.out, 'tasks.json'), tasks);
  write(join(flags.out, 'key.private.json'), { ...key, consent: flags.consent ?? 'synthetic' });
  console.log(`${tasks.samples.length} samples from ${rows.length} rows. Give annotators tasks.json only; keep key.private.json.`);
} else if (command === 'page') {
  const [dir] = files;
  if (!dir) fail('usage: page DIR [--reader reader-1]');
  const reader = flags.reader ?? 'reader-1';
  if (!/^[a-z0-9-]{2,20}$/.test(reader)) fail('--reader is a short code such as reader-1, not a name.');
  const tasks = read(join(dir, 'tasks.json'));
  // The page holds the captions, so it is private even where Git ignores the folder.
  if (!tasks.synthetic && insideGit(dir)) fail('This page would hold real captions. It cannot be written inside a Git repository.');
  const page = reader === 'reader-1' ? 'annotate.html' : `annotate-${reader}.html`;
  const html = embedTasks(readFileSync(join(root, 'tools/annotate.html'), 'utf8'), tasks, reader);
  const guide = howTo(readFileSync(join(root, 'docs/research/ANNOTATION_WORKFLOW.md'), 'utf8'), { dir: resolve(dir), page, reader, samples: tasks.samples.length, root });
  // Files that were not made by this command are kept once, before the first change.
  const old = join(dir, page);
  if (existsSync(old) && !readEmbedded(readFileSync(old, 'utf8'))) {
    const backup = join(dir, `backup-${new Date().toISOString().slice(0, 10)}`);
    mkdirSync(backup, { recursive: true, mode: 0o700 });
    for (const name of [page, 'HOW-TO.txt', 'tasks.json'])
      if (existsSync(join(dir, name)) && !existsSync(join(backup, name))) { copyFileSync(join(dir, name), join(backup, name)); chmodSync(join(backup, name), 0o600); }
    console.log(`The earlier files are in ${basename(backup)}.`);
  }
  for (const [file, text] of [[old, html], [join(dir, 'HOW-TO.txt'), guide]]) {
    writeFileSync(file, text);
    chmodSync(file, 0o600); // a file that was there before keeps its old rights otherwise
  }
  console.log(`${tasks.samples.length} samples are ready. Open this file in Chrome: ${resolve(old)}\nIt holds the captions. Do not share it.`);
} else if (command === 'register') {
  const [dir] = files;
  if (!dir) fail('usage: register DIR');
  if (existsSync(join(dir, 'freeze.json'))) fail('This dataset is frozen. Its test Reels cannot become development Reels.');
  const tasks = read(join(dir, 'tasks.json'));
  const { registry, added } = R.register(registryOf(dir) ?? R.emptyRegistry(), tasks, read(join(dir, 'key.private.json')), basename(resolve(dir)));
  if (added) write(registryFile(dir), registry);
  console.log(`${added} Reels added, ${registry.reels.length} in all. They can be used for development only, never for a test set.`);
} else if (command === 'validate' || command === 'agree') {
  const [taskFile, ...labelFiles] = files;
  if (!taskFile || !labelFiles.length) fail(`usage: ${command} tasks.json labels-a.json labels-b.json`);
  const tasks = read(taskFile);
  const all = labelFiles.map(read);
  const group = await groupOf();
  let bad = 0;
  all.forEach((file, i) => {
    const problems = A.validate(file, tasks, group);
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
  const group = await groupOf();
  const problems = all.flatMap((file) => A.validate(file, tasks, group));
  if (new Set(all.map((f) => f.annotator)).size !== all.length) problems.push('the same annotator appears twice');
  const decisions = flags.decisions ? read(flags.decisions) : null;
  if (decisions) problems.push(...A.validate(decisions, tasks, group));
  if (problems.length) fail(problems.slice(0, 20).join('\n'));
  const { gold, open } = A.adjudicate(all, decisions?.annotations);
  if (open.length) fail(`${open.length} disagreements still need a decision: ${open.slice(0, 20).join(', ')}`);
  warnUnregistered(dir, tasks.synthetic);
  const development = R.developmentIds(registryOf(dir), tasks, key);
  const assigned = A.split(tasks, key, { development, seed: flags.seed, testFrom: flags['test-from'] ?? null, exclude: flags.pilot ? read(flags.pilot) : [] });
  const splits = Object.fromEntries(gold.filter((g) => assigned[g.id]).map((g) => [g.id, assigned[g.id]]));
  write(join(dir, 'gold.json'), { schema: A.SCHEMA, synthetic: tasks.synthetic, guidelineVersion: tasks.guidelineVersion, seed: flags.seed, gold, splits });
  write(join(dir, 'manifest.json'), { ...A.summarise(tasks, gold, splits), consent: key.consent, annotators: all.length, developmentOnly: development.length });
  if (development.length) console.log(`${development.length} samples were used before. They and everything linked to them stay out of the test split.`);
  console.log(`${gold.length} labelled samples:`, read(join(dir, 'manifest.json')).splits);
} else if (command === 'freeze' || command === 'check') {
  const [dir] = files;
  if (!dir) fail(`usage: ${command} DIR`);
  const tasks = read(join(dir, 'tasks.json'));
  const { splits } = read(join(dir, 'gold.json'));
  const key = read(join(dir, 'key.private.json'));
  const found = A.leaks(tasks, key, splits);
  if (found.length) fail(found.join('\n'));
  const hashes = { tasks: sha(join(dir, 'tasks.json')), gold: sha(join(dir, 'gold.json')) };
  const lock = join(dir, 'freeze.json');
  if (command === 'freeze') {
    unfrozen(dir);
    warnUnregistered(dir, tasks.synthetic);
    // Checked again here: a Reel may have been registered, or a split edited, since `build`.
    const used = A.usedInTest(tasks, key, splits, R.developmentIds(registryOf(dir), tasks, key));
    if (used) fail(`${used} test samples are, or are linked to, Reels already used for development. Build again; they cannot be tested on.`);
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
  // Every file that names samples, in subfolders too: annotator files, backups,
  // predictions, and the page with the captions inside. A withdrawal overrides
  // a freeze: the lock is left in place so `check` reports it.
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())) {
    const file = join(entry.parentPath, entry.name);
    const before = readFileSync(file, 'utf8');
    let after = before;
    if (entry.name.endsWith('.json') && !['freeze.json', 'manifest.json'].includes(entry.name)) {
      const parsed = JSON.parse(before);
      if (Array.isArray(parsed)) continue;
      const next = A.withdraw(parsed, list(ids));
      if (JSON.stringify(next) !== JSON.stringify(parsed)) after = JSON.stringify(next, null, 2) + '\n';
    } else if (entry.name.endsWith('.jsonl')) {
      after = before.split('\n').filter((line) => !line.trim() || !list(ids).includes(JSON.parse(line).id)).join('\n');
    } else if (entry.name.endsWith('.html')) {
      const inside = readEmbedded(before);
      if (!inside) continue;
      const tasks = A.withdraw(inside.tasks, list(ids));
      if (!tasks.samples.length) { rmSync(file); removed++; continue; }
      if (tasks.samples.length < inside.tasks.samples.length) after = embedTasks(before, tasks, inside.annotator);
    }
    if (after === before) continue;
    writeFileSync(file, after, { mode: 0o600 });
    removed++;
  }
  if (registryOf(dir)) write(registryFile(dir), R.forget(registryOf(dir), list(ids)));
  if (existsSync(join(dir, 'gold.json')) && existsSync(join(dir, 'manifest.json'))) {
    const { gold, splits } = read(join(dir, 'gold.json'));
    const old = read(join(dir, 'manifest.json'));
    write(join(dir, 'manifest.json'), { ...A.summarise(read(join(dir, 'tasks.json')), gold, splits), consent: old.consent, annotators: old.annotators });
  }
  console.log(`Removed from ${removed} files. Delete copies held by annotators, in Downloads and in backups elsewhere too.`);
} else {
  fail('commands: prepare, page, register, validate, agree, build, freeze, check, withdraw');
}
