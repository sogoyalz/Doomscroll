// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CANDIDATES, register, toLabels } from '../research/lab/lib/candidates.mjs';
import { contextFor, loadSource, withText } from '../research/lab/lib/context.mjs';
import { lockOf, madeUp, parseCaptions, withGroups } from '../research/lab/lib/data.mjs';
import { openEncoder } from '../research/lab/lib/encoders.mjs';
import { labelled, opened, outOfFold } from '../research/lab/lib/experiments.mjs';
import { fewShot, foldsOf } from '../research/lab/lib/folds.mjs';
import * as M from '../research/lab/lib/math.mjs';
import { atLimit, auroc, aurc, limitFor, temperature } from '../research/lab/lib/measure.mjs';
import { POLICIES, policies, row, whoIsRight } from '../research/lab/lib/override.mjs';
import { compact } from '../research/lab/lib/scorers.mjs';
import { labelProblems, TOPIC_IDS } from '../src/shared/content-contract.ts';

const of = (...pairs) => pairs.map(([confidence, wrong]) => ({ confidence, wrong }));

// Comparing 1,200 captions for near-copies is slow on a busy machine and is shared by the tests below.
beforeAll(() => { madeUp(); }, 60_000);

describe('measures, against numbers worked out by hand', () => {
  it('risk–coverage area averages the share wrong over every number of answers', () => {
    expect(aurc(of([0.9, false], [0.8, true], [0.7, false]))).toBeCloseTo((0 + 1 / 2 + 1 / 3) / 3);
    expect(aurc(of([0.9, false], [0.1, true]))).toBeCloseTo(0.25);
    // Equal scores: half wrong at every step, whatever the order in the file.
    expect(aurc(of([0.5, true], [0.5, false]))).toBeCloseTo(0.5);
    expect(aurc(of([0.5, false], [0.5, true]))).toBeCloseTo(0.5);
    expect(aurc([])).toBeNull();
  });
  it('AUROC counts pairs in the right order, ties as half', () => {
    expect(auroc([0.9, 0.4], [0.5, 0.1])).toBe(0.75);
    expect(auroc([1, 1], [1])).toBe(0.5);
    expect(auroc([1], [])).toBeNull();
  });
  it('finds the lowest limit that is right often enough, and not from a lucky handful', () => {
    const items = of([0.9, false], [0.8, false], [0.7, true], [0.6, false], [0.5, true]);
    expect(limitFor(items, 0.75, 1)).toBe(0.6);
    expect(atLimit(items, 0.6)).toEqual({ answered: 0.8, right: 0.75, n: 4 });
    expect(limitFor(items, 0.75, 5)).toBe(Infinity);
    expect(atLimit(items, Infinity)).toEqual({ answered: 0, right: null, n: 0 });
  });
  it('temperature leaves honest scores alone and cools boastful ones', () => {
    const three = (z) => [0, 0, 0, 1].map((at) => ({ logits: z, at })); // right three times in four
    expect(temperature(three([Math.log(3), 0]))).toBeCloseTo(1, 3);
    expect(temperature(three([2 * Math.log(3), 0]))).toBeCloseTo(2, 3);
  });
});

describe('solvers', () => {
  it('ridge gives the textbook answer in one dimension', () => {
    // x = −1, 1 and y = 0, 1: slope Σxy/(Σx²+λ) with λ relative to Σx² = 2.
    const [m] = M.ridge([[-1], [1]], [[0], [1]], [1]);
    expect(m.logits([1])[0]).toBeCloseTo(0.5 + 1 / 4);
  });
  it('softmax regression stops where the slope is zero', () => {
    // Two classes, one feature ±1, separable: with a penalty the weights obey λw = 2(1−p)/2 per class.
    const lambda = 0.1;
    const m = M.logistic([[1], [-1]], [0, 1], 2, 1, { lambda });
    const [a, b] = m.logits([1]);
    const p = M.softmax([a, b])[0];
    expect((a - b) / 2).toBeCloseTo((1 - p) / lambda, 2);
  });
  it('rewriting sparse rows keeps every product', () => {
    const rows = [new Map([[0, 1], [5, 2]]), new Map([[5, 1]]), new Map([[9, 3]])];
    const { rows: dense, place } = compact(rows);
    expect(M.dot(dense[0], dense[1])).toBeCloseTo(2);
    const x = new Map([[5, 4], [9, 1], [77, 8]]);
    expect(dense.map((d) => M.dot(d, place(x)))).toEqual([expect.closeTo(8, 5), expect.closeTo(4, 5), expect.closeTo(3, 5)]);
  });
});

describe('the made-up captions', () => {
  it('match the split that was locked before anything ran', () => {
    expect(lockOf()).toEqual(JSON.parse(readFileSync('research/lab/captions/split.json', 'utf8')));
  });
  it('cover every topic in three languages in both halves, and share no group', () => {
    const [dev, heldout] = [madeUp('dev'), madeUp('heldout')];
    expect([dev.length, heldout.length]).toEqual([600, 600]);
    for (const half of [dev, heldout]) for (const topic of TOPIC_IDS) for (const language of ['en', 'hi-deva', 'hi-latn'])
      expect(half.filter((s) => s.gold.topic === topic && s.gold.language === language).length, `${topic} ${language}`).toBeGreaterThanOrEqual(5);
    const groups = new Set(dev.map((s) => s.group));
    expect(heldout.some((s) => groups.has(s.group))).toBe(false);
  });
  it('refuse a mark nobody defined', () => {
    expect(() => parseCaptions('## food\nen: soup {tasty}')).toThrow('unknown mark');
    expect(parseCaptions('## food\nen: soup #Dinner {sad vlog +home amb}')[0]).toMatchObject({ input: { hashtags: ['dinner'] }, gold: { topic: 'food', secondary: ['home'], tone: 'sad', format: 'vlog', ambiguous: true } });
  });
});

describe('folds', () => {
  const twin = parseCaptions(['food', 'travel', 'music'].map((t) => `## ${t}\n${Array.from({ length: 8 }, (_, i) => `en: ${t} caption number ${i} about one more thing\nen: ${t} caption number ${i} about one more thing 🔥`).join('\n')}`).join('\n'));
  it('keep near-copies together, use every caption once, and repeat for a seed', () => {
    const samples = withGroups(twin);
    expect(new Set(samples.map((s) => s.group)).size).toBeLessThan(samples.length);
    const folds = foldsOf(samples, 4, 1);
    for (const { train, test } of folds) { const seen = new Set(train.map((s) => s.group)); expect(test.some((s) => seen.has(s.group))).toBe(false); }
    expect(folds.flatMap((f) => f.test).map((s) => s.id).sort()).toEqual(samples.map((s) => s.id).sort());
    expect(foldsOf(samples, 4, 1)).toEqual(folds);
  });
  it('few-shot draws take at most k per topic', () => {
    const drawn = fewShot(withGroups(twin), 3, 1);
    expect(drawn.length).toBe(9);
    expect(fewShot(withGroups(twin), 3, 1)).toEqual(drawn);
  });
});

describe('candidates', () => {
  let ctx, source, samples;
  const topics = ['food', 'travel', 'finance', 'no-clear-subject'];
  beforeAll(async () => {
    source = await loadSource();
    samples = withText(madeUp('dev').filter((s) => topics.includes(s.gold.topic)), source);
    // The letter counter stands in for a language model, so nothing is downloaded.
    ctx = await contextFor(samples, source, await openEncoder('letters'));
  });
  const plain = (rows) => rows.map(({ sample, prediction }) => [sample.id, prediction]);

  it.each([...CANDIDATES.keys()])('%s keeps the contract, repeats itself, and never reads a label it predicts', (id) => {
    const candidate = CANDIDATES.get(id);
    const [{ train, test }] = foldsOf(samples, 4, 1);
    const found = candidate.make(ctx).fit(train).predict([...test, { ...test[0], text: '', input: { captionText: null, hashtags: [], audioName: null } }]);
    expect(found).toHaveLength(test.length + 1);
    for (const p of found) {
      expect(labelProblems(toLabels(p, ctx.groupOf))).toEqual([]);
      expect(p.confidenceKind).toBe(candidate.confidenceKind);
      // Silent for a stated reason, or a broad group only.
      if (p.topic === null) expect(p.reason ?? p.group).toBeTruthy();
      else expect(p.reason).toBeNull();
      expect(p.confidence).toBeGreaterThanOrEqual(0);
      expect(p.confidence).toBeLessThanOrEqual(1);
    }
    expect(found.at(-1)).toMatchObject({ topic: null, reason: 'no-text' });
    const renamed = test.map((s) => ({ ...s, gold: { ...s.gold, topic: 'dance', secondary: [], tone: 'sad', format: 'vlog' } }));
    expect(candidate.make(ctx).fit(train).predict(renamed)).toEqual(found.slice(0, -1));
  });
  it('answers every caption once per repeat, out of fold', () => {
    const rows = outOfFold(CANDIDATES.get('centroid'), samples, ctx, 2);
    expect(rows).toHaveLength(2 * samples.length);
    expect(plain(outOfFold(CANDIDATES.get('centroid'), samples, ctx, 2))).toEqual(plain(rows));
  });
  it('refuse a registration that hides what it needs or what its score means', () => {
    const good = { id: 'new-one', about: 'x', needs: ['labels'], confidenceKind: 'share', make: () => ({}) };
    expect(() => register({ ...good, id: 'mix' })).toThrow('own short id');
    expect(() => register({ ...good, needs: ['luck'] })).toThrow('what it needs');
    expect(() => register({ ...good, confidenceKind: 'probability' })).toThrow('confidence must be');
    expect(() => register({ ...good, make: undefined })).toThrow('make(ctx)');
  });
  it('rules are the ones the extension runs', () => {
    const [p] = CANDIDATES.get('rules').make(ctx).fit([]).predict([{ text: 'x', input: { captionText: 'How to cook dal in 10 minutes', hashtags: [], audioName: null } }]);
    expect(p).toMatchObject({ topic: 'food', confidenceKind: 'heuristic' });
    expect(p.reasons.length).toBeGreaterThan(0);
  });
});

describe('rules against model', () => {
  const at = (rule, model, more = {}) => ({ rule, model, strength: 0.4, points: 1, terms: 1, runnerUp: 0, shares: { [model]: 0.7, other: 0.3 }, share: 0.7, margin: 0.4, ...more });
  const say = (name, r, setting) => POLICIES[name].answer(r, setting);
  it('settles a conflict the way each policy says', () => {
    const conflict = at('food', 'travel');
    expect(say('rule wins (today)', conflict, { t: 0 })).toBe('food');
    expect(say('model wins above a margin', conflict, { t: 0, m: 0.4 })).toBe('travel');
    expect(say('model wins above a margin', conflict, { t: 0, m: 0.5 })).toBe('food');
    expect(say('silent when they disagree', conflict, { t: 0 })).toBeNull();
    expect(say('only when they agree', at('food', 'food'), {})).toBe('food');
    expect(say('weighted sum', conflict, { t: 0, w: 2 })).toBe('food'); // 0 + 2 × 0.4 beats 0.7
    expect(say('weighted sum', conflict, { t: 0, w: 1 })).toBe('travel');
    expect(say('rule as prior', conflict, { t: 0, b: 1 })).toBe('travel');
    expect(say('rule wins (today)', at(null, 'travel'), { t: 0.8 })).toBeNull();
  });
  it('adds up topics that were one in the old list, and treats "no subject" as silence', () => {
    const ctx = { rules: () => ({ topic: null, score: null, points: 0, terms: [], runnerUp: 0 }) };
    const sample = { id: 'a', group: 'a', input: {}, gold: { topic: 'careers' } };
    const r = row(sample, { scores: { education: 0.3, careers: 0.3, food: 0.4 } }, ctx);
    expect([r.model, [...r.accept]]).toEqual(['learning', ['learning']]);
    expect(r.share).toBeCloseTo(0.6);
    expect(row({ ...sample, gold: { topic: 'no-clear-subject' } }, { scores: { 'no-clear-subject': 0.9, food: 0.1 } }, ctx)).toMatchObject({ model: null, silent: true });
  });
  it('counts harmful and helpful changes', () => {
    // The rule is right on `food` captions and wrong on `travel` ones; the model is always right.
    const rows = Array.from({ length: 40 }, (_, i) => { const gold = i % 2 ? 'food' : 'travel'; return { ...at('food', gold), sample: { id: `s${i}`, group: `s${i}`, gold: { topic: gold } }, group: `s${i}`, accept: new Set([gold]), silent: false }; });
    const report = policies(rows, rows);
    expect(report['rule wins (today)']).toMatchObject({ right: 0.5, precision: 0.5, answered: 1, flips: { harmful: 0, repaired: 0 } });
    expect(report['model only']).toMatchObject({ right: 1, flips: { harmful: 0, silenced: 0, repaired: 20, stopped: 0 } });
    expect(report['only when they agree']).toMatchObject({ right: 0.5, precision: 1, flips: { stopped: 20 } });
  });
  it('a conflict in which both answers are right counts for neither side', () => {
    const conflict = (...accept) => ({ rule: 'food', model: 'travel', points: 1, runnerUp: 0, accept: new Set(accept), sample: { gold: {} } });
    expect(whoIsRight([conflict('food', 'travel'), conflict('food'), conflict('travel'), conflict('pets'), conflict('pets')]).all)
      .toEqual({ named: 5, ruleRight: 2, modelRight: 2, conflicts: 5, onlyRule: 1, onlyModel: 1, neither: 2 });
  });
});

describe('on a labelled dataset', () => {
  let dir;
  const lab = (...args) => spawnSync(process.execPath, ['research/lab/run.mjs', ...args], { encoding: 'utf8' });
  // Its own folder for each test: they write into it and list it.
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lab-'));
    const blank = Array.from({ length: 8 }, (_, i) => ({ id: `blank-${i}`, input: { captionText: '', hashtags: [] }, gold: { topic: 'food', secondary: [], tone: 'none-evident', format: 'unknown', language: 'none', ambiguous: false } }));
    const kept = [...madeUp().filter((s) => ['food', 'travel', 'finance'].includes(s.gold.topic)), ...blank];
    const write = (name, value) => writeFileSync(join(dir, name), JSON.stringify(value));
    const splits = Object.fromEntries(kept.map((s, i) => [s.id, i % 4 === 0 ? 'dev' : i % 4 === 1 ? 'test' : 'train']));
    write('tasks.json', { schema: 1, synthetic: true, basis: 'text', guidelineVersion: '2.0-draft', samples: kept.map((s) => ({ id: s.id, caption: s.input.captionText, hashtags: s.input.hashtags, audio: '', captionState: 'complete' })) });
    write('gold.json', { schema: 1, synthetic: true, gold: kept.map((s) => ({ id: s.id, ...s.gold, neededSignal: ['caption'], confidence: 'high', status: 'single-annotator' })), splits });
    write('key.private.json', { schema: 1, samples: kept.map((s) => ({ id: s.id, group: `g-${s.id}` })) });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const refused = 'This is the held-out half';

  it('writes predictions the evaluation command accepts, keeps vectors off the disk, and prints no caption', () => {
    const made = lab('predict', dir, '--split', 'dev', '--candidate', 'mix', '--encoder', 'letters');
    expect(made.stderr).toBe('');
    expect(readdirSync(dir).filter((n) => n !== 'lab').sort()).toEqual(['gold.json', 'key.private.json', 'predictions-lab-mix-dev.jsonl', 'tasks.json']);
    const scored = spawnSync(process.execPath, ['scripts/evaluate.mjs', 'score', dir, 'lab-mix-dev'], { encoding: 'utf8' });
    expect(scored.stderr).toBe('');
    expect(scored.stdout).toContain('lab-mix-dev on dev: 32 Reels');
    for (const s of madeUp().filter((x) => x.input.captionText.length > 15)) expect(made.stdout).not.toContain(s.input.captionText);
  });
  it('runs every experiment on it, blank captions included, and leaves the results there', () => {
    for (const args of [['cv', '--only', 'rules,mix,ridge,heads,any-topic'], ['silence'], ['curve'], ['override']]) {
      const ran = lab(...args, '--data', dir, '--encoder', 'letters');
      expect(ran.stderr).toBe('');
      expect(ran.stdout).not.toContain('paneer');
    }
    expect(readdirSync(join(dir, 'lab', 'letters')).sort()).toEqual(['curve-dev.json', 'dev', 'override-dev.json', 'silence-dev.json']);
  }, 60000);
  it('never hands the test split to an experiment', () => {
    const { splits } = JSON.parse(readFileSync(join(dir, 'gold.json'), 'utf8'));
    const got = labelled(dir);
    expect(got).toHaveLength(96);
    expect(got.some((s) => splits[s.id] === 'test')).toBe(false);
  });
  it('opens the held-out half only with a reason, and records it', () => {
    expect(() => opened(undefined, 'x')).toThrow(refused);
    const file = join(dir, 'openings.json');
    opened('final check', 'x', file);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject([{ what: 'x', reason: 'final check' }]);
    expect(lab('heldout').stderr).toContain(refused);
  });
});

it('is not part of the extension', () => {
  for (const file of ['vite.config.ts', 'manifest.json', 'scripts/package.mjs']) expect(readFileSync(file, 'utf8')).not.toMatch(/research\/lab/);
  expect(existsSync('research/lab/run.mjs')).toBe(true);
});
