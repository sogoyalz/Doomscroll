// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as D from '../scripts/lib/decision.mjs';
import { parsePredictions, WATCHED_TONES } from '../scripts/lib/evaluation.mjs';
import { groupOf, labelProblems } from '../src/shared/content-contract.ts';

const no = (reason) => ({ status: 'unknown', reason });
const topic = (id, score = 0.5) => ({ status: 'known', group: groupOf(id), topic: id, secondary: [], score, calibrated: false });
const tone = (id, score = 0.5) => ({ status: 'known', tone: id, score, calibrated: false });
const labels = (t, o = no('weak-evidence')) => ({ topic: t, tone: o, format: no('not-measured'), language: no('not-measured') });
const quiet = labels(no('no-text'));
/** n Reels in one situation, of which `right` had the answer correct. */
const cases = (n, right, rules, model, wrong = 'news', truth = (model.topic.topic ?? rules.topic.topic)) =>
  Array.from({ length: n }, (_, i) => ({ id: `${truth}-${i}`, rules, model, gold: { topic: i < right ? truth : wrong, tone: 'none-evident' } }));
const decide = (samples, one, policy = 'fused') => D.decide(D.fit(samples, policy), one, WATCHED_TONES);

describe('how often an answer is right', () => {
  it('is not judged from fewer than thirty cases', () => {
    const list = Array.from({ length: 30 }, () => ({ score: 0.5, right: true }));
    expect(D.calibrate(list.slice(1))).toBeNull();
    expect(D.calibrate(list)).toMatchObject({ cases: 30, right: 30 });
  });
  it('follows the share that was right, not the score itself', () => {
    const list = Array.from({ length: 200 }, (_, i) => ({ score: i % 2 ? 0.9 : 0.2, right: i % 2 ? i % 10 !== 1 : i % 10 === 0 }));
    const curve = D.calibrate(list);
    expect(D.chance(curve, 0.9)).toBeCloseTo(0.8, 1);
    expect(D.chance(curve, 0.2)).toBeCloseTo(0.2, 1);
  });
  it('uses the plain average when a higher score is not better', () => {
    const list = Array.from({ length: 100 }, (_, i) => ({ score: i % 2 ? 0.9 : 0.2, right: i % 2 === 0 }));
    const curve = D.calibrate(list);
    expect(curve.a).toBe(0);
    expect(D.chance(curve, 0.9)).toBeCloseTo(0.5, 2);
  });
  it('survives cases that are all right with one score', () => {
    const p = D.chance(D.calibrate(Array.from({ length: 40 }, () => ({ score: 1, right: true }))), 1);
    expect(p).toBeGreaterThan(0.9);
    expect(p).toBeLessThan(1);
  });
});

describe('deciding', () => {
  const food = labels(topic('food')), travel = labels(topic('travel')), music = labels(topic('music'));
  it('lets a model overrule a rule only where labelled Reels show it is right', () => {
    const conflict = { rules: music, model: food };
    const won = decide(cases(60, 57, music, food), conflict).topic;
    expect(won).toMatchObject({ topic: 'food', calibrated: true });
    // The score is now how often this was right (57 of 60), not the model's own 0.5.
    expect(won.score).toBeCloseTo(0.94, 1);
    // Neither side is reliable in this situation.
    expect(decide(cases(60, 30, music, food), conflict).topic).toEqual(no('conflicting-evidence'));
    // Never seen before: today's rule answer stands, marked as not calibrated.
    expect(decide([], conflict).topic).toMatchObject({ topic: 'music', calibrated: false });
  });
  it('takes the likelier side when both look good', () => {
    const at = (rule, model) => ({ rules: labels(topic('music', rule)), model: labels(topic('food', model)) });
    const samples = Array.from({ length: 200 }, (_, i) => ({ id: `s${i}`, ...(i % 2 ? at(0.9, 0.1) : at(0.1, 0.9)),
      // A strong rule was right 90 times in 100, a strong model answer every time.
      gold: { topic: i % 2 ? (i % 20 === 1 ? 'news' : 'music') : 'food', tone: 'none-evident' } }));
    expect(decide(samples, at(0.9, 0.9)).topic.topic).toBe('food');
  });
  it('does not use a model answer alone before it was judged', () => {
    expect(decide([], { rules: quiet, model: food }).topic).toEqual(no('weak-evidence'));
    expect(decide(cases(60, 58, quiet, food), { rules: quiet, model: food }).topic).toMatchObject({ topic: 'food', calibrated: true });
    expect(decide(cases(60, 40, quiet, food), { rules: quiet, model: food }).topic).toEqual(no('weak-evidence'));
  });
  it('gives the broad group when two topics from one group conflict', () => {
    const got = decide(cases(60, 30, food, travel), { rules: food, model: travel });
    expect(got.topic).toMatchObject({ group: 'living', topic: null });
    expect(labelProblems(got)).toEqual([]);
  });
  it('drops a rule answer that labelled Reels show is usually wrong', () => {
    expect(decide(cases(60, 30, food, quiet), { rules: food, model: quiet }).topic).toEqual(no('weak-evidence'));
  });
  it('keeps the rules\' own reason or broad group when nobody has a specific answer', () => {
    expect(decide([], { rules: quiet, model: quiet }).topic).toEqual(no('no-text'));
    const broad = labels({ ...topic('food'), topic: null });
    expect(decide([], { rules: broad, model: quiet }).topic).toEqual(broad.topic);
    expect(decide([], { rules: broad, model: music }).topic).toEqual(broad.topic);
  });
  it('asks more of a tone that can cause a reminder', () => {
    const with80 = (id) => {
      const model = labels(no('no-text'), tone(id));
      const samples = Array.from({ length: 100 }, (_, i) => ({ id: `s${i}`, rules: quiet, model, gold: { topic: 'no-clear-subject', tone: i < 82 ? id : 'other' } }));
      return decide(samples, { rules: quiet, model }).tone;
    };
    expect(with80('uplifting')).toMatchObject({ tone: 'uplifting', calibrated: true });
    expect(with80('sad')).toEqual(no('weak-evidence'));
  });
  it('follows the other policies', () => {
    const samples = cases(60, 57, music, food), conflict = { rules: music, model: food };
    expect(decide(samples, conflict, 'rules-first').topic).toEqual(no('weak-evidence'));
    expect(decide([], conflict, 'rules-first').topic).toMatchObject({ topic: 'music' });
    expect(decide(samples, conflict, 'model-only').topic).toMatchObject({ topic: 'food' });
    expect(decide([], conflict, 'model-only').topic).toEqual(no('weak-evidence'));
    expect(decide([], { rules: food, model: quiet }, 'model-only').topic).toEqual(no('no-text'));
    expect(decide(samples, conflict, 'agreement').topic).toEqual(no('weak-evidence'));
    expect(decide(cases(60, 57, food, food), { rules: food, model: food }, 'agreement').topic).toMatchObject({ topic: 'food', calibrated: true });
  });
  it('judges each Reel without its own creator', () => {
    // One creator has all 40 right cases of this situation. Left out, nothing supports it.
    const samples = cases(40, 40, quiet, food);
    const own = D.crossFit(samples, [samples.map((s) => s.id)], 'fused', WATCHED_TONES);
    expect([...own.values()].every((l) => l.topic.status === 'unknown')).toBe(true);
    const many = D.crossFit(samples, samples.map((s) => [s.id]), 'fused', WATCHED_TONES);
    expect(many.size).toBe(40);
    expect([...many.values()].every((l) => l.topic.topic === 'food')).toBe(true);
  });
});

describe('the command', () => {
  let dir;
  const put = (name, value) => writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  const run = (...args) => spawnSync(process.execPath, ['scripts/decide.mjs', args[0], dir, 'rules', 'model', ...args.slice(1)], { encoding: 'utf8' });
  let dataset;
  const predictions = (engine, split, ids, label, config = 'c1') => put(`predictions-${engine}-${split}.jsonl`,
    [{ schema: 1, run: { engine, version: '1', config, dataset, split } }, ...ids.map((id) => ({ id, labels: label }))].map((l) => JSON.stringify(l)).join('\n'));
  const dev = Array.from({ length: 50 }, (_, i) => `d${i}`), test = ['t1', 't2'];
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'decide-'));
    const samples = [...dev, ...test].map((id) => ({ id, caption: `made up secretword ${id}`, hashtags: [], audio: '', captionState: 'complete' }));
    put('tasks.json', { schema: 1, synthetic: true, samples });
    dataset = createHash('sha256').update(readFileSync(join(dir, 'tasks.json'))).digest('hex');
    put('gold.json', { gold: [...dev, ...test].map((id) => ({ id, topic: 'food', tone: 'none-evident' })), splits: Object.fromEntries([...dev.map((id) => [id, 'dev']), ...test.map((id) => [id, 'test'])]) });
    put('key.private.json', { samples: [...dev, ...test].map((id) => ({ id, group: `g-${id}` })) });
    for (const [split, ids] of [['dev', dev], ['test', test]]) { predictions('rules', split, ids, quiet); predictions('model', split, ids, labels(topic('food'))); }
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('fits on dev, then applies the locked decision to test without reading its labels', () => {
    const fitted = run('fit', '--name', 'mix');
    expect(fitted.stderr).toBe('');
    expect(fitted.stdout).toContain('50 of 50 right');
    expect(fitted.stdout).not.toContain('secretword');
    const before = readFileSync(join(dir, 'decision-mix.json'), 'utf8');
    const gold = JSON.parse(readFileSync(join(dir, 'gold.json'), 'utf8'));
    put('gold.json', { ...gold, gold: gold.gold.filter((g) => !test.includes(g.id)) });
    expect(run('apply', '--name', 'mix', '--split', 'test').stderr).toBe('');
    expect(readFileSync(join(dir, 'decision-mix.json'), 'utf8')).toBe(before);
    const out = parsePredictions(readFileSync(join(dir, 'predictions-mix-test.jsonl'), 'utf8'));
    expect(out.rows.map((r) => r.labels.topic.topic)).toEqual(['food', 'food']);
    expect(out.rows.flatMap((r) => labelProblems(r.labels))).toEqual([]);
  });
  it('refuses to overwrite, to fit on test, or to apply to another model', () => {
    expect(run('apply', '--name', 'mix', '--split', 'test').stderr).toContain('Run fit first');
    run('fit', '--name', 'mix');
    expect(run('fit', '--name', 'mix').stderr).toContain('Nothing was overwritten');
    rmSync(join(dir, 'predictions-mix-dev.jsonl'));
    expect(run('fit', '--name', 'mix').stderr).toContain('decision-mix.json already exists');
    expect(run('apply', '--name', 'mix', '--split', 'dev').stderr).toContain('test split');
    predictions('model', 'test', test, labels(topic('food')), 'c2');
    expect(run('apply', '--name', 'mix', '--split', 'test').stderr).toContain('do not come from');
  });
});
