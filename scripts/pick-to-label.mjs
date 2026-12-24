// Chooses the next Reels to label from an export, and writes them as an
// ordinary blind folder for scripts/annotation.mjs.
//
//   node scripts/pick-to-label.mjs export.csv --out DIR --consent REF [--size 100] [--random 0.3]
//        [--labelled OLD-DIR[,OLD-DIR]] [--registry FILE] [--model e5-mini|e5|nli|none] [--models FOLDER]
//
// A random 30% comes first, as a control. The rest are Reels where the rules
// and a model name different groups or are unsure, and that differ from what is
// already labelled. A random sample alone would mostly repeat the common topics.
//
// The person who labels never sees a prediction or why a Reel was picked: the
// reason is only in key.private.json. Reels in the registry or in an OLD-DIR are
// never picked. Only the random part may ever be in a test set, because the
// rest was chosen with the classifiers. Prints counts, never captions.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as A from './lib/annotation.mjs';
import * as N from './lib/engines.mjs';
import { insideGit } from './lib/label-page.mjs';
import { disagreement, pickNext } from './lib/pick.mjs';
import { fail, flagsOf } from './lib/prediction-run.mjs';
import * as R from './lib/registry.mjs';
import { readRecords } from './lib/sheet.mjs';

const [source, ...rest] = process.argv.slice(2);
const flag = flagsOf(rest);
const synthetic = flag('--synthetic') === 'yes';
const [size, random] = [Number(flag('--size', 100)), Number(flag('--random', 0.3))];
if (!source || source.startsWith('--') || !flag('--out')) fail('usage: pick-to-label.mjs export.csv --out DIR --consent REF [--size 100] [--random 0.3] [--labelled OLD-DIR]');
if (!synthetic && !flag('--consent')) fail('--consent is required: a reference to the consent or authorisation that covers this data.');
if (!(size >= 1) || !(random > 0 && random <= 1)) fail('--size must be at least 1, and --random above 0 and at most 1: without a random part nothing can be compared later.');
const model = flag('--model', 'e5-mini');
if (model !== 'none' && !N.MODEL_KEYS.includes(model)) fail(`--model must be one of ${N.MODEL_KEYS.join(', ')}, none`);
const out = resolve(flag('--out'));
if (!synthetic && insideGit(out)) fail('Real captions cannot be written inside a Git repository.');
if (existsSync(join(out, 'tasks.json'))) fail('tasks.json already exists there. Nothing was overwritten.');

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const rows = source.endsWith('.json') ? read(source) : readRecords(source);
const file = resolve(flag('--registry', join(dirname(out), R.REGISTRY_FILE)));
const old = (flag('--labelled', '') || '').split(',').filter(Boolean).map((dir) => ({ dir, tasks: read(join(dir, 'tasks.json')), key: read(join(dir, 'key.private.json')) }));
if (!existsSync(file) && !old.length && !synthetic) console.warn(`No ${R.REGISTRY_FILE} next to that folder and no --labelled: Reels labelled before cannot be recognised.`);
let registry = existsSync(file) ? read(file) : R.emptyRegistry();
for (const { dir, tasks, key } of old) registry = R.register(registry, tasks, key, dir).registry;
const models = flag('--models') ? [resolve(flag('--models'))] : N.MODEL_FOLDERS;
process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));

const { tasks, key } = A.prepare(rows, { labels: read('research/annotation/labels.json'), synthetic, registry, secret: synthetic ? 'synthetic' : randomBytes(32).toString('hex') });
// Another view of a labelled Reel can come back under another row: its words give it away.
const repeated = new Set(R.developmentIds(registry, tasks, { samples: key.samples.map((k) => ({ ...k, development: false })) }));
const candidates = tasks.samples.filter((s) => (s.caption || s.hashtags.length) && !repeated.has(s.id));
if (!candidates.length) fail('No new Reel with words to read is left in this export.');

const views = [];
const groupOf = ({ labels, best }) => best?.group ?? (labels.topic.status === 'known' ? labels.topic.group : null);
for (const open of [N.rulesEngine, ...(model === 'none' ? [] : [() => N.modelEngine(model, models)])]) {
  try {
    const engine = await open();
    views.push(new Map((await N.runEngine(engine, candidates)).map((r) => [r.id, { group: groupOf(r), score: r.best?.score ?? r.labels.topic.score ?? 0 }])));
    await engine.close();
  } catch (error) { console.warn(`${model} could not run: ${error.message}. Picking with the rules only.`); }
}
const [rules, second] = views;
const picked = pickNext(candidates.map((task) => {
  const [a, b] = [rules.get(task.id), second?.get(task.id)];
  return { task, disagreement: b ? disagreement(a.group, b.group) : 0, uncertainty: 1 - (b ?? a).score };
}), { size, random, done: old.flatMap((o) => o.tasks.samples) });

mkdirSync(out, { recursive: true, mode: 0o700 });
const write = (name, value) => writeFileSync(join(out, name), JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
write('tasks.json', { ...tasks, samples: tasks.samples.filter((s) => picked.has(s.id)) });
write('key.private.json', {
  ...key, consent: flag('--consent', 'synthetic'),
  samples: key.samples.filter((k) => picked.has(k.id)).map((k) => ({ ...k, picked: picked.get(k.id), ...(picked.get(k.id) !== 'random' && { development: true }) })),
});
const count = (why) => [...picked.values()].filter((w) => w === why).length;
console.log(`${picked.size} picked from ${candidates.length} new Reels with words: ${count('random')} at random, ${count('disagreement')} where classifiers disagree, ${count('uncertainty')} unsure or different.`);
console.log(`Left out: ${tasks.samples.length - candidates.length} without words or already labelled in another view.`);
console.log(`Next: node scripts/annotation.mjs page ${out}`);
