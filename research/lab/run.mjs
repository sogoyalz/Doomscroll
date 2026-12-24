// The recognition lab: many ways to name a topic, compared on the same captions.
// Research only. See docs/research/RECOGNITION_LAB.md.
//
//   node research/lab/run.mjs list
//   node research/lab/run.mjs cv       [--only a,b] [--part 1/3] [--data DIR]   repeated grouped cross-validation
//   node research/lab/run.mjs curve    [--data DIR]                            how many examples per topic are needed
//   node research/lab/run.mjs silence  [--data DIR]                            when not to answer
//   node research/lab/run.mjs override [--data DIR]                            rules against model
//   node research/lab/run.mjs elsewhere                                        older fixtures and public sets
//   node research/lab/run.mjs heldout --final "reason"                         the last check; each use is recorded
//   node research/lab/run.mjs table    [--data DIR]
//   node research/lab/run.mjs predict DIR --split dev --candidate ID [--accept 0] [--name NAME]
//
// All take --encoder NAME|MODULE.mjs (multilingual-e5-small) and --models FOLDER
// (.dev/model-cache). DIR is a dataset made with scripts/annotation.mjs. With
// it, results stay in DIR, vectors stay in memory, and no caption is printed.
import { flagsOf, fail } from '../../scripts/lib/prediction-run.mjs';
import * as X from './lib/experiments.mjs';

const [command, ...rest] = process.argv.slice(2);
const flag = flagsOf(rest);
const options = {
  encoder: flag('--encoder', 'multilingual-e5-small'), models: flag('--models', '.dev/model-cache'), data: flag('--data'),
  only: flag('--only')?.split(','), part: flag('--part', '1/1').split('/').map(Number), final: flag('--final'),
  split: flag('--split'), candidate: flag('--candidate'), accept: Number(flag('--accept', 0)), name: flag('--name'),
};
if (!Object.hasOwn(X.COMMANDS, command ?? '')) fail(`commands: ${Object.keys(X.COMMANDS).join(', ')}`);
if (command === 'predict') options.data = rest[0]?.startsWith('--') ? undefined : rest[0];
try { await X.COMMANDS[command](options); } catch (error) { fail(error.message); }
