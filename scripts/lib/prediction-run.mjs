// The file handling every offline predictor shares: read a dataset made with
// scripts/annotation.mjs, hand over the training labels, write one prediction
// file for scripts/evaluate.mjs. Labels of the split being predicted are never
// handed over.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PREDICTION_SCHEMA } from './evaluation.mjs';

export const unknown = (reason) => ({ status: 'unknown', reason });
export const shortHash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 12);

export function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Command-line flags as `--name value`. */
export const flagsOf = (args) => (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);

export function openRun(dir, split, name) {
  if (!/^[a-z0-9][a-z0-9.-]{0,40}$/.test(name)) fail('A run name uses small letters, digits, dots and dashes.');
  const out = join(dir, `predictions-${name}-${split}.jsonl`);
  if (existsSync(out)) fail(`${out} already exists. Nothing was overwritten.`);
  const taskText = readFileSync(join(dir, 'tasks.json'));
  const tasks = JSON.parse(taskText);
  const { gold, splits } = JSON.parse(readFileSync(join(dir, 'gold.json'), 'utf8'));
  const inputs = new Map(tasks.samples.map((s) => [s.id, { captionText: s.caption || null, hashtags: s.hashtags, audioName: null }]));
  return {
    inputs,
    train: gold.filter((g) => splits[g.id] === 'train' && inputs.has(g.id)),
    /** `label(input, id)` gives one sample's labels. Returns how many were written. */
    async write(run, label) {
      const lines = [{ schema: PREDICTION_SCHEMA, run: { ...run, dataset: createHash('sha256').update(taskText).digest('hex'), split } }];
      for (const { id } of tasks.samples) {
        if (splits[id] !== split) continue;
        const started = performance.now();
        const labels = await label(inputs.get(id), id);
        lines.push({ id, labels, ms: Math.round((performance.now() - started) * 1000) / 1000 });
      }
      writeFileSync(out, lines.map((line) => JSON.stringify(line)).join('\n') + '\n', { mode: 0o600 });
      return lines.length - 1;
    },
  };
}
