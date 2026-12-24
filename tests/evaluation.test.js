// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as E from '../scripts/lib/evaluation.mjs';
import { groupOf, labelProblems } from '../src/shared/content-contract.ts';

const none = (reason) => ({ status: 'unknown', reason });
const topic = (name, change = {}) => ({ status: 'known', group: groupOf(name), topic: name, secondary: [], score: null, calibrated: false, ...change });
const tone = (name) => ({ status: 'known', tone: name, score: null, calibrated: false });
const labels = (change = {}) => ({
  topic: none('not-recognized'), tone: none('weak-evidence'), format: none('not-measured'), language: none('not-measured'), ...change,
});
const label = (id, change = {}) => ({
  id, topic: 'food', secondary: [], tone: 'none-evident', format: 'vlog', language: 'en', neededSignal: ['caption'],
  confidence: 'high', ambiguous: false, status: 'agreed', ...change,
});
const run = (rows, change = {}) => ({
  run: { engine: 'x', version: '1', config: 'c', dataset: 'd', split: 'dev', ...change },
  rows: rows.map(([id, l, ms]) => ({ id, labels: l, ...(ms !== undefined && { ms }) })),
});
const ids = (n) => Array.from({ length: n }, (_, i) => `s${String(i).padStart(3, '0')}`);
const tasksFor = (gold, state = () => 'complete') => ({ synthetic: true, basis: 'text', samples: gold.map((g, i) => ({ id: g.id, captionState: state(i) })) });
const evaluate = (gold, rows, options = {}) => E.evaluate({
  gold, predictions: run(rows), tasks: tasksFor(gold, options.state), groups: options.groups ?? gold.map((g) => [g.id]), groupOf, iterations: 300,
});

describe('topic numbers', () => {
  it('match the worked example: 10 Reels, 5 answered, 4 right', () => {
    const gold = ids(10).map((id) => label(id));
    const { topic: t } = evaluate(gold, gold.map((g, i) => [g.id, labels(i < 4 ? { topic: topic('food') } : i === 4 ? { topic: topic('travel') } : {})]));
    expect(t.coverage).toMatchObject({ k: 5, n: 10, value: 0.5 });
    expect(t.precision).toMatchObject({ k: 4, n: 5, value: 0.8 });
    expect(t.exact).toMatchObject({ k: 4, n: 10, value: 0.4 });
    expect(t.misses).toEqual({ 'wrong-topic': 1, 'read-but-not-recognized': 5 });
    // food: 4 right, 6 missed. travel was never a right answer, so only its mistake counts.
    expect(t.macroF1).toBeCloseTo(8 / 14);
    expect(t.microF1).toBeCloseTo(8 / 15);
    expect(t.balancedAccuracy).toBeCloseTo(0.4);
  });

  it('treat a Reel without a subject as rightly silent, or as a wrong answer', () => {
    const gold = [label('a'), label('b', { topic: 'no-clear-subject' }), label('c', { topic: 'no-clear-subject' })];
    const { topic: t } = evaluate(gold, [['a', labels({ topic: topic('food') })], ['b', labels()], ['c', labels({ topic: topic('food') })]]);
    expect(t.rightlySilent).toMatchObject({ k: 1, n: 2 });
    expect(t.exact).toMatchObject({ k: 1, n: 1 });
    expect(t.precision).toMatchObject({ k: 1, n: 2 });
    expect(t.macroF1).toBeCloseTo(2 / 3);
    expect(t.perClass).not.toHaveProperty('no-clear-subject');
  });

  it('report a right group without calling it a right topic', () => {
    const gold = [label('a', { topic: 'careers' }), label('b', { topic: 'careers' })];
    const only = (group) => labels({ topic: { status: 'known', group, topic: null, secondary: [], score: 0.5, calibrated: false } });
    const { topic: t } = evaluate(gold, [['a', only('knowledge')], ['b', only('living')]]);
    expect(t.exact.k).toBe(0);
    expect(t.coverage.k).toBe(0);
    expect(t.group).toMatchObject({ k: 1, n: 2 });
    expect(t.misses).toEqual({ 'right-group-only': 1, 'wrong-group': 1 });
  });

  it('tell nothing to read from not understanding it', () => {
    const gold = ids(4).map((id) => label(id));
    const reasons = ['no-text', 'unsupported-language', 'not-recognized', 'conflicting-evidence'];
    const { topic: t } = evaluate(gold, gold.map((g, i) => [g.id, labels({ topic: none(reasons[i]) })]));
    expect(t.misses).toEqual({ 'nothing-usable-to-read': 2, 'read-but-not-recognized': 2 });
  });

  it('score secondary topics separately', () => {
    const gold = [label('a', { secondary: ['travel', 'family'] })];
    const { topic: t } = evaluate(gold, [['a', labels({ topic: topic('travel', { secondary: ['food', 'music'] }) })]]);
    expect(t.exact.k).toBe(0);
    expect(t.allTopics.precision).toMatchObject({ k: 2, n: 3 });
    expect(t.allTopics.recall).toMatchObject({ k: 2, n: 3 });
  });
});

describe('the other axes and slices', () => {
  it('count a wrong watched tone, and leave a harmless one out', () => {
    const gold = [label('a', { tone: 'sad' }), label('b'), label('c', { tone: 'humorous' })];
    const { tone: t } = evaluate(gold, [['a', labels({ tone: tone('sad') })], ['b', labels({ tone: tone('sad') })], ['c', labels({ tone: tone('uplifting') })]]);
    expect(t.watched).toMatchObject({ k: 1, n: 2 });
    expect(t.precision).toMatchObject({ k: 1, n: 3 });
  });
  it('skip formats the annotator could not name', () => {
    const gold = [label('a'), label('b', { format: 'unknown' })];
    expect(evaluate(gold, gold.map((g) => [g.id, labels()])).format).toMatchObject({ n: 1, coverage: { k: 0 } });
  });
  it('split by language, caption, signal and ambiguity, and flag small groups', () => {
    const gold = ids(40).map((id, i) => label(id, { language: i < 35 ? 'en' : 'hi-latn', ambiguous: i === 0, neededSignal: i ? ['caption'] : [] }));
    const { slices } = evaluate(gold, gold.map((g, i) => [g.id, labels(i < 35 ? { topic: topic('food') } : {})]), { state: (i) => (i % 2 ? 'missing' : 'complete') });
    expect(slices.language.en).toMatchObject({ n: 35, small: false, exact: { value: 1 } });
    expect(slices.language['hi-latn']).toMatchObject({ n: 5, small: true, exact: { value: 0 } });
    expect(slices.caption.missing.n).toBe(20);
    expect(slices.ambiguous.yes.n).toBe(1);
    expect(slices.neededSignal.none.n).toBe(1);
  });
  it('say what was not measured instead of showing zero', () => {
    const gold = [label('a')];
    const bare = evaluate(gold, [['a', labels()]]);
    expect(bare).toMatchObject({ time: null, scores: null });
    expect(bare.notMeasured).toContain('reminders');
    expect(evaluate(gold, [['a', labels({ topic: topic('food', { score: 0.7 }) }), 12]])).toMatchObject({ time: { medianMs: 12, where: 'not stated' }, scores: { n: 1 } });
  });
});

describe('uncertainty', () => {
  const gold = ids(40).map((id) => label(id));
  const rows = gold.map((g, i) => [g.id, labels(i < 20 ? { topic: topic('food') } : {})]);
  const width = (report) => report.topic.intervals.exact[1] - report.topic.intervals.exact[0];
  it('is wider when the Reels come from few creators', () => {
    const four = [0, 1, 2, 3].map((k) => gold.slice(k * 10, k * 10 + 10).map((g) => g.id));
    expect(width(evaluate(gold, rows, { groups: four }))).toBeGreaterThan(width(evaluate(gold, rows)) * 1.5);
    expect(evaluate(gold, rows, { groups: four }).independentGroups).toBe(4);
  });
  it('gives identical reports for identical inputs, whatever the line order', () => {
    expect(evaluate(gold, [...rows].reverse())).toEqual(evaluate(gold, rows));
    expect(evaluate([...gold].reverse(), rows).topic).toEqual(evaluate(gold, rows).topic);
  });
});

describe('prediction files', () => {
  const good = () => run([['a', labels()], ['b', labels()]]);
  const check = (file, change = {}) => E.predictionProblems(file, { ids: ['a', 'b'], dataset: 'd', split: 'dev', ...change }, labelProblems).join();
  it('pass when complete', () => expect(check(good())).toBe(''));
  it('are refused when anything does not match', () => {
    const file = good();
    expect(check(file, { dataset: 'other' })).toContain('different version');
    expect(check(file, { split: 'test' })).toContain('made for the dev split');
    expect(check(file, { ids: ['a', 'b', 'c'] })).toContain('1 samples have no prediction');
    expect(check(file, { ids: ['a'] })).toContain('1 samples are not in this split');
    file.rows.push(file.rows[0]);
    expect(check(file)).toContain('1 samples predicted twice');
    file.rows[1].labels.topic = { ...topic('food'), topic: 'cooking' };
    expect(check(file)).toContain('not a listed label');
  });
  it('must describe the run', () => {
    expect(() => E.parsePredictions('{"id":"a"}')).toThrow('first line');
    expect(() => E.parsePredictions('{"schema":1,"run":{"engine":"x"}}')).toThrow('version');
    expect(() => E.parsePredictions('oops')).toThrow('line 1');
  });
});

describe('comparison', () => {
  const compare = (gold, a, b) => E.compare({ gold, baseline: run(a), candidate: run(b), groups: gold.map((g) => [g.id]), groupOf, iterations: 300 });
  const gold = ids(80).map((id, i) => label(id, { language: i < 40 ? 'en' : 'hi-latn' }));
  const right = (test) => gold.map((g, i) => [g.id, labels(test(i) ? { topic: topic('food') } : {})]);
  it('is zero, and no improvement, against itself', () => {
    const same = compare(gold, right((i) => i % 2), right((i) => i % 2));
    expect(same.difference.exact).toEqual({ value: 0, ci: [0, 0] });
    expect(same.gates['more topics right, interval above zero']).toBe('fail');
  });
  it('sees a clear gain', () => {
    const better = compare(gold, right((i) => i % 2), right(() => true));
    expect(better.difference.exact.value).toBeCloseTo(0.5);
    expect(better.difference.exact.ci[0]).toBeGreaterThan(0.3);
    expect(better).toMatchObject({ onlyBaselineRight: 0, onlyCandidateRight: 40 });
    expect(Object.values(better.gates).slice(0, 3)).toEqual(['pass', 'pass', 'pass']);
  });
  it('fails a candidate that gives up one language for another', () => {
    const traded = compare(gold, right((i) => i >= 40 || i % 4 === 0), right((i) => i < 40 || i % 2));
    expect(traded.difference.exact.value).toBeGreaterThan(0);
    expect(traded.gates['no language more than 10 points worse']).toBe('fail');
  });
  it('calls too little data neither a pass nor a failure', () => {
    const few = gold.slice(0, 5);
    const rows = few.map((g) => [g.id, labels({ topic: topic('food') })]);
    expect(new Set(Object.values(compare(few, rows, rows).gates))).toEqual(new Set(['not enough data']));
  });
});

describe('transcript errors', () => {
  it('count words and characters, and can pass 100%', () => {
    expect(E.errorRate('the cat sat', 'the bat sat down')).toEqual({ errors: 2, length: 3, rate: 2 / 3 });
    expect(E.errorRate('hi', 'one two three').rate).toBe(3);
    expect(E.errorRate('खाना अच्छा है', 'खाना अच्छा है।').errors).toBe(0);
    expect(E.errorRate('abc', 'abd', 'character')).toMatchObject({ errors: 1, length: 3 });
    expect(E.errorRate('', 'noise')).toEqual({ errors: 1, length: 0, rate: null });
  });
});

describe('command line', () => {
  let dir;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'evaluation-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const node = (script, ...args) => execFileSync(process.execPath, [`scripts/${script}.mjs`, ...args], { encoding: 'utf8', stdio: 'pipe' });
  const refuses = (text, ...args) => {
    let error;
    try { node('evaluate', ...args); } catch (e) { error = e; }
    expect(error?.stderr).toContain(text);
  };
  const read = (name) => JSON.parse(readFileSync(join(dir, name), 'utf8'));

  it('goes from labels to a scored run, guards the test split and leaks no text', () => {
    node('annotation', 'prepare', 'research/synthetic/SYNTHETIC-export.json', '--out', dir, '--synthetic', 'yes');
    const samples = read('tasks.json').samples;
    const answers = join(dir, 'labels-a.json');
    writeFileSync(answers, JSON.stringify({
      schema: 1, annotator: 'reader-1', guidelineVersion: read('tasks.json').guidelineVersion,
      annotations: samples.map(({ id }) => { const a = label(id); delete a.status; return a; }),
    }));
    node('annotation', 'build', dir, '--labels', answers, '--seed', '3');
    const shown = [];
    const say = (...args) => shown.push(node('evaluate', ...args));

    say('predict', dir, '--split', 'dev');
    refuses('already exists', 'predict', dir, '--split', 'dev');
    say('score', dir, 'rules-dev');
    const first = readFileSync(join(dir, 'report-rules-dev.json'), 'utf8');
    say('score', dir, 'rules-dev');
    expect(readFileSync(join(dir, 'report-rules-dev.json'), 'utf8')).toBe(first);
    say('compare', dir, 'rules-dev', 'rules-dev');
    say('table', dir);

    say('predict', dir, '--split', 'test');
    refuses('Freeze the dataset', 'score', dir, 'rules-test', '--final', 'x');
    node('annotation', 'freeze', dir);
    refuses('--final', 'score', dir, 'rules-test');
    expect(existsSync(join(dir, 'evaluations.json'))).toBe(false);
    say('score', dir, 'rules-test', '--final', 'first look');
    expect(read('evaluations.json').evaluations).toMatchObject([{ command: 'score', reason: 'first look' }]);
    say('score', dir, 'rules-test', '--final', 'again');
    expect(shown.at(-1)).toContain('opened 2 time(s)');

    for (const text of [...shown, first]) {
      for (const { id, caption } of samples) {
        expect(text).not.toContain(id);
        if (caption.length > 5) expect(text).not.toContain(caption);
      }
    }
    for (const text of shown.slice(1, 5)) if (!text.includes('predictions written')) expect(text).toContain('SYNTHETIC DATA');

    // A withdrawn sample also leaves the prediction files.
    const gone = readFileSync(join(dir, 'predictions-rules-dev.jsonl'), 'utf8').split('\n').slice(1).filter(Boolean).map((l) => JSON.parse(l).id)[0];
    node('annotation', 'withdraw', dir, gone);
    expect(readFileSync(join(dir, 'predictions-rules-dev.jsonl'), 'utf8')).not.toContain(gone);
    refuses('different version', 'score', dir, 'rules-dev');
  }, 60_000);
});
