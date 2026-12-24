// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import * as E from '../scripts/lib/evaluation.mjs';
import { labelProblems } from '../src/shared/content-contract.ts';

let dir;
const words = { food: ['pasta', 'paneer', 'noodles', 'soup', 'biryani'], travel: ['beach', 'mountain', 'island', 'flight', 'hostel'] };
const write = (name, value) => writeFileSync(join(dir, name), JSON.stringify(value));
const run = (...args) => spawnSync(process.execPath, ['scripts/predict-baseline.mjs', dir, ...args], { encoding: 'utf8' });
const predictions = (name) => E.parsePredictions(readFileSync(join(dir, `predictions-${name}.jsonl`), 'utf8'));
let samples, gold, splits;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'baseline-'));
  samples = []; gold = []; splits = {};
  const add = (split, topic, caption, hashtags = []) => {
    const id = `s-${samples.length}`;
    samples.push({ id, caption, hashtags, audio: '', captionState: 'complete' });
    gold.push({ id, topic, tone: 'none-evident' });
    splits[id] = split;
    return id;
  };
  for (const topic of ['food', 'travel']) for (const a of words[topic]) for (const b of words[topic]) add('train', topic, `made up ${a} and ${b}`);
  add('dev', 'food', 'pasta soup tonight'); add('dev', 'travel', 'island beach flight'); add('dev', 'food', ''); add('dev', 'food', 'zzzz qqqq');
  write('tasks.json', { schema: 1, samples }); write('gold.json', { gold, splits });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('learns from the train split and writes predictions the harness accepts', () => {
  const result = run('--split', 'dev');
  expect(result.stderr).toBe('');
  expect(result.stdout).toContain('Trained on 50 labelled Reels (2 topics');
  expect(result.stdout).not.toMatch(/pasta|island/);
  const file = predictions('tfidf-dev');
  const ids = samples.filter((s) => splits[s.id] === 'dev').map((s) => s.id);
  expect(E.predictionProblems(file, { ids, dataset: file.run.dataset, split: 'dev' }, labelProblems)).toEqual([]);
  const topics = file.rows.map((r) => r.labels.topic);
  expect(topics.slice(0, 2)).toMatchObject([{ topic: 'food', group: 'living', calibrated: false }, { topic: 'travel' }]);
  expect(topics[2]).toEqual({ status: 'unknown', reason: 'no-text' });
  expect(topics[3].status).toBe('unknown');
});

it('gives the same result whatever the answers of the predicted split are', () => {
  run('--split', 'dev');
  const wrong = gold.map((g) => (splits[g.id] === 'dev' ? { ...g, topic: 'music', tone: 'sad' } : g));
  write('gold.json', { gold: wrong, splits });
  run('--split', 'dev', '--name', 'again');
  const strip = (file) => [file.run, file.rows.map(({ id, labels }) => ({ id, labels }))];
  expect(strip(predictions('again-dev'))).toEqual(strip(predictions('tfidf-dev')));
});

it('stays silent below the accept level, and refuses to overwrite or to train on nothing', () => {
  run('--split', 'dev', '--accept', '1', '--name', 'strict');
  expect(predictions('strict-dev').rows.every((r) => r.labels.topic.status === 'unknown')).toBe(true);
  expect(run('--split', 'dev', '--accept', '1', '--name', 'strict').stderr).toContain('Nothing was overwritten');
  expect(run('--split', 'train').stderr).toContain('usage');
  write('gold.json', { gold, splits: Object.fromEntries(Object.keys(splits).map((id) => [id, 'dev'])) });
  expect(run('--split', 'dev', '--name', 'none').stderr).toContain('Label more Reels first');
});
