// @vitest-environment node
// The short labelling form and everything after it. All samples and labels here are made up.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as A from '../scripts/lib/annotation.mjs';
import * as E from '../scripts/lib/evaluation.mjs';
import { embedTasks, insideGit, readEmbedded } from '../scripts/lib/label-page.mjs';
import { brier, mcnemar } from '../scripts/lib/metrics.mjs';
import { disagreement, pickNext } from '../scripts/lib/pick.mjs';
import * as P from '../scripts/lib/pilot.mjs';
import * as R from '../scripts/lib/registry.mjs';
import { groupOf, TOPIC_GROUPS, TOPIC_NAMES } from '../src/shared/content-contract.ts';

const labels = JSON.parse(readFileSync('research/annotation/labels.json', 'utf8'));
const html = readFileSync('tools/annotate.html', 'utf8');
const EXPORT = 'research/synthetic/SYNTHETIC-export.json';
const rows = JSON.parse(readFileSync(EXPORT, 'utf8'));
const make = (options = {}) => A.prepare(rows, { labels, secret: 's', synthetic: true, ...options });

/** One record of the short form. */
const said = (id, change = {}) => {
  const topic = change.topic === undefined ? 'food' : change.topic;
  return {
    id, topic, group: topic && TOPIC_NAMES[topic] ? groupOf(topic) : null, secondary: null, tone: 'none-evident', format: null, language: 'en',
    neededSignal: ['caption'], confidence: null, ambiguous: false, ...change,
  };
};
const unable = { topic: 'cannot-tell', neededSignal: null };
const file = (annotator, annotations, change = {}) => ({ schema: 1, form: 'pilot-1', annotator, guidelineVersion: labels.guidelineVersion, annotations, ...change });

describe('the short form', () => {
  const { tasks } = make();
  const id = tasks.samples[0].id;
  const check = (change) => A.validate(file('reader-1', [said(id, change)]), tasks, groupOf).join();
  it('accepts a topic, a group only, no clear subject and "cannot tell", with the rest left open', () => {
    for (const change of [{}, { topic: null, group: 'living' }, { topic: 'no-clear-subject' }, unable, { secondary: ['travel'], format: 'vlog', confidence: 'low' }, { neededSignal: ['hashtags'] }, { tone: 'unknown' }])
      expect(check(change)).toBe('');
  });
  it.each([
    [{ topic: null }, 'no topic was chosen'], [{ topic: null, group: 'cooking' }, 'unknown topic group'], [{ group: 'people' }, 'not in that group'],
    [{ topic: 'no-clear-subject', group: 'living' }, 'without a topic'], [{ tone: null }, 'no tone'], [{ language: null }, 'no language'],
    [{ neededSignal: null }, 'what told you'], [{ neededSignal: [] }, 'what told you'], [{ neededSignal: ['smell'] }, 'unknown evidence'],
    [{ ...unable, neededSignal: ['caption'] }, 'no evidence'], [{ ...unable, secondary: ['food'] }, 'secondary'], [{ format: 'none' }, 'unknown format'], [{ predicted: 'x' }, 'unexpected fields'],
  ])('rejects %j', (change, problem) => expect(check(change)).toContain(problem));
  it('keeps the long form as strict as it was: no nulls, no groups', () => {
    const long = { ...file('reader-1', [said(id)]), form: undefined };
    expect(A.validate(long, tasks).join()).toMatch(/unknown format.*unexpected fields: group/);
    expect(A.validate(file('reader-1', [], { form: 'x' }), tasks).join()).toContain('unknown form');
  });
});

describe('two readers', () => {
  const a = file('reader-1', [said('1', { format: 'vlog' }), said('2'), said('3', { topic: null, group: 'living' }), said('4', unable)]);
  const b = file('reader-2', [said('1'), said('2', { topic: 'travel' }), said('3'), said('4', unable)]);
  it('a question one of them left open is not a disagreement, a group against a topic is', () => {
    const r = A.agreement(a, b);
    expect(r.disagreements).toEqual([{ id: '2', axes: ['topic'] }, { id: '3', axes: ['topic'] }]);
    expect(r.axes.format.all.n).toBe(0);
    expect(r.axes.group.all).toMatchObject({ n: 3, observed: 1 });
  });
  it('an agreed label keeps what only one of them answered', () => {
    const { gold, open } = A.adjudicate([b, a]);
    expect(open).toEqual(['2', '3']);
    expect(gold.find((g) => g.id === '1')).toMatchObject({ topic: 'food', format: 'vlog', status: 'agreed' });
  });
  it('open answers are counted as not answered in the manifest', () => {
    const summary = A.summarise(make().tasks, a.annotations);
    expect(summary.format).toEqual({ 'not-answered': 3, vlog: 1 });
    expect(summary.topic).toEqual({ 'cannot-tell': 1, food: 2, 'only living': 1 });
  });
});

describe('the page', () => {
  const open = (text = html) => new JSDOM(text, { runScripts: 'dangerously', url: 'https://annotate.test/' }).window;
  const { tasks } = make();
  it('has the groups and names of the contract', () => {
    const w = open();
    const plain = (code) => JSON.parse(JSON.stringify(w.eval(code)));
    expect(plain('GROUPS')).toEqual(JSON.parse(JSON.stringify(TOPIC_GROUPS)));
    expect(plain('TOPIC_NAMES')).toEqual(TOPIC_NAMES);
    expect(Object.values(TOPIC_GROUPS).flat().sort()).toEqual([...labels.topic].sort());
  });
  it('finds the same near-copies as the splits do', () => {
    const w = open();
    for (const a of tasks.samples) for (const b of tasks.samples) if (a !== b) expect(w.eval('sameWords')(a, b)).toBe(A.nearDuplicate(a, b));
  });
  it('starts by itself with its tasks inside, and a caption cannot break out of the page', () => {
    const nasty = { ...tasks, samples: [{ ...tasks.samples[0], caption: "</script><img src=x> $& $' ok" }, tasks.samples[1]] };
    const page = embedTasks(html, nasty, 'reader-2');
    expect(readEmbedded(page)).toEqual({ annotator: 'reader-2', tasks: nasty });
    const w = open(page);
    expect(w.document.querySelector('.caption').textContent).toBe(nasty.samples[0].caption);
    expect(w.document.querySelector('img')).toBeNull();
    expect(w.eval('state.annotator')).toBe('reader-2');
    expect(readEmbedded(html)).toBeNull(); // the page in the repository holds nothing
  });
  it('refuses embedded predictions too', () => {
    const w = open(embedTasks(html, { ...tasks, samples: [{ ...tasks.samples[0], guess: 'food' }] }, 'reader-1'));
    expect(w.document.getElementById('status').textContent).toContain('must not see');
    expect(w.document.querySelector('.caption')).toBeNull();
  });
  it('takes over answers of the longer form, and shows incomplete ones again', () => {
    const w = open();
    const long = (id, change = {}) => ({ id, topic: 'food', secondary: [], tone: 'none-evident', format: 'vlog', language: 'en', neededSignal: ['caption'], confidence: 'high', ambiguous: false, ...change });
    const [x, y] = tasks.samples;
    w.eval('start')(tasks, 'reader-1', { annotator: 'reader-1', guidelineVersion: tasks.guidelineVersion, annotations: [long(x.id), long(y.id, { neededSignal: [] }), long('s-gone')] });
    const result = JSON.parse(JSON.stringify(w.eval('result()')));
    expect(result.annotations).toEqual([said(x.id, { format: 'vlog', confidence: 'high' })]);
    expect(A.validate(result, tasks, groupOf)).toEqual([]);
    expect(w.document.querySelector('h2').textContent).toContain('Sample');
    expect(w.eval('state.drafts.has')).toBeTypeOf('function');
    expect(w.eval(`state.drafts.has('${y.id}')`)).toBe(true);
  });
});

describe('scores', () => {
  const none = (reason) => ({ status: 'unknown', reason });
  const topic = (name, score = null) => ({ status: 'known', group: groupOf(name), topic: name, secondary: [], score, calibrated: false });
  const predict = (answers) => ({
    run: { engine: 'x', version: '1', config: 'c', dataset: 'd', split: 'dev' },
    rows: answers.map(([id, t, best]) => ({ id, labels: { topic: t, tone: none('not-measured'), format: none('not-measured'), language: none('not-measured') }, ...(best && { best }) })),
  });
  const gold = [said('a'), said('b', { topic: null, group: 'living' }), said('c', { topic: 'no-clear-subject' }), said('d', unable), said('e', { topic: 'music' })];
  const shared = { gold, tasks: { synthetic: true, basis: 'text', samples: gold.map((g) => ({ id: g.id, captionState: 'complete' })) }, groups: gold.map((g) => [g.id]), groupOf, iterations: 200 };
  const candidate = predict([['a', topic('travel', 0.9)], ['b', topic('home', 0.8)], ['c', none('weak-evidence'), { group: 'people', topic: 'family', score: 0.2 }], ['d', topic('food', 0.7)], ['e', topic('music', 0.6)]]);
  it('are given only at the levels the person answered', () => {
    const { topic: t, group: g, slices, format } = E.evaluate({ ...shared, predictions: candidate });
    // Topic: a wrong, e right, c rightly silent. b had a group only, d could not be told.
    expect(t).toMatchObject({ n: 3, exact: { k: 1, n: 2 }, precision: { k: 1, n: 2 }, coverage: { k: 2, n: 3 }, rightlySilent: { k: 1, n: 1 }, notJudged: { groupOnly: 1, cannotTell: 1 } });
    // Group: a (travel for food), b and e are right, out of three; c is silent.
    expect(t).toMatchObject({ group: { k: 3, n: 3 }, groupPrecision: { k: 3, n: 3 }, groupCoverage: { k: 3, n: 4 } });
    expect(g.macroF1).toBe(1);
    expect(g.confusion).toEqual({ living: { living: 2 }, entertainment: { entertainment: 1 }, 'no-clear-subject': { __abstain__: 1 } });
    expect(slices.neededSignal['not-answered'].n).toBe(1);
    expect(format.n).toBe(0); // nobody answered it, so nothing was missed
    expect(t.allTopics.precision.n).toBe(0); // "second topic" was left open
  });
  it('show the trade-off from the answer behind the silence, and refuse calibration on few answers', () => {
    const { topic: t } = E.evaluate({ ...shared, predictions: candidate });
    expect(t.trust).toMatchObject({ n: 3, of: 3, usable: false }); // a and e as said, c from the answer it held back
    const all = predict(gold.map((g, i) => [g.id, none('weak-evidence'), { group: 'living', topic: 'food', score: 0.9 - i / 10 }]));
    const trust = E.evaluate({ ...shared, predictions: all }).topic.trust;
    expect(trust).toMatchObject({ n: 3, of: 3, usable: false });
    expect(trust.brier).toBeCloseTo((0.1 ** 2 + 0.7 ** 2 + 0.5 ** 2) / 3);
    expect(trust.selective[0]).toMatchObject({ answered: 1, accuracy: 1 });
    expect(trust.selective.at(-1)).toMatchObject({ answered: 3, accuracy: 1 / 3 });
  });
  it('compare two classifiers on the same Reels, with silence counted where it is right', () => {
    const silent = predict(gold.map((g) => [g.id, none('not-recognized')]));
    expect(E.compare({ ...shared, baseline: silent, candidate }).mcnemar).toEqual({
      topic: { n: 3, onlyBaseline: 0, onlyCandidate: 1, p: 1 }, group: { n: 4, onlyBaseline: 0, onlyCandidate: 3, p: 0.25 },
    });
  });
  it('use the exact binomial', () => {
    expect(mcnemar(0, 0)).toBeNull();
    expect(mcnemar(5, 5)).toBe(1);
    expect(mcnemar(1, 9)).toBeCloseTo(22 / 1024);
    expect(mcnemar(9, 1)).toBeCloseTo(22 / 1024);
    expect(brier([{ confidence: 0.5, correct: true }, { confidence: 0.5, correct: false }])).toBe(0.25);
  });
});

describe('learning from the pilot', () => {
  const groups = [['a', 'b', 'c'], ['d'], ['e', 'f'], ['g'], ['h'], ['i']];
  it('never splits linked Reels, and loses none', () => {
    const folds = P.foldsOf(groups);
    expect(folds.flat().sort()).toEqual([...'abcdefghi']);
    for (const g of groups) expect(folds.filter((f) => g.some((id) => f.includes(id)))).toHaveLength(1);
    expect(P.foldsOf([...groups].reverse())).toEqual(folds);
  });
  it('trains on other creators only, and leaves "cannot tell" out', () => {
    const tasks = { samples: [...'abcdefghi'].map((id) => ({ id })) };
    const gold = tasks.samples.map(({ id }) => said(id, id === 'd' ? unable : {}));
    const fits = [];
    const out = P.crossValidate({ tasks, gold, groups, level: 'topic', groupOf, fit: (rows) => { const seen = rows.map((r) => r.id); return (id) => { fits.push([id, seen]); return { label: 'food', score: 1 }; }; } });
    expect(out.map((r) => r.id)).toEqual([...'abcdefghi']);
    for (const [id, seen] of fits) {
      for (const linked of groups.find((g) => g.includes(id))) expect(seen).not.toContain(linked);
      expect(seen).not.toContain('d');
    }
  });
  it('says how many labels are needed', () => {
    const some = (n, topics) => Array.from({ length: n }, (_, i) => said(`s${i}`, { topic: topics[i % topics.length] }));
    const alone = (gold) => gold.map((g) => [g.id]);
    const few = some(12, ['food', 'music', 'news']);
    expect(P.notEnough(few, alone(few), 'topic')).toBe('not enough labels: 30 Reels labelled at this level are needed, there are 12; at least 2 topics with 5 Reels each are needed, there are 0');
    const enough = some(30, ['food', 'music', 'news']);
    expect(P.notEnough(enough, alone(enough), 'topic')).toBe('');
    expect(P.notEnough(enough, [enough.map((g) => g.id)], 'topic')).toContain('linked to one creator');
  });
});

describe('Reels used for development', () => {
  const { tasks, key } = make();
  const { registry } = R.register(R.emptyRegistry(), { ...tasks, samples: tasks.samples.slice(0, 3) }, key, 'pilot');
  it('are recognised in a dataset with other sample IDs, by row or by words, and hold no text', () => {
    const other = make({ secret: 'another' });
    const ids = R.developmentIds(registry, other.tasks, other.key);
    const captions = (t, list) => t.samples.filter((s) => list.includes(s.id)).map((s) => s.caption);
    const pilot = tasks.samples.slice(0, 3);
    expect(ids.some((id) => pilot.some((s) => s.id === id))).toBe(false);
    for (const { caption } of pilot) expect(captions(other.tasks, ids)).toContain(caption);
    const renamed = { ...other.key, samples: other.key.samples.map((k) => ({ ...k, eventId: `new-${k.eventId}` })) };
    const byWords = pilot.filter((s) => A.words(s).length > 1);
    for (const { caption } of byWords) expect(captions(other.tasks, R.developmentIds(registry, other.tasks, renamed))).toContain(caption);
    for (const { caption } of tasks.samples) if (caption.length > 3) expect(JSON.stringify(registry)).not.toContain(caption);
  });
  it('are left out of a later export, and their creators are marked', () => {
    const creator = rows[0].authorHandle;
    const first = make().key.samples.find((k) => k.eventId === rows[0].id).id;
    const one = R.register(R.emptyRegistry(), { ...tasks, samples: tasks.samples.filter((s) => s.id === first) }, key, 'pilot').registry;
    const later = make({ secret: 'later', registry: one });
    expect(later.key.samples.map((k) => k.eventId)).not.toContain(rows[0].id);
    const marked = later.key.samples.filter((k) => k.development).map((k) => k.eventId);
    expect(marked).toEqual(rows.slice(1).filter((r) => r.authorHandle === creator && !marked.includes(undefined)).map((r) => r.id));
    expect(marked.length).toBeGreaterThan(0);
  });
  it('and everything linked to them can never be drawn for test', () => {
    const used = R.developmentIds(registry, tasks, key);
    for (let seed = 1; seed <= 50; seed++) {
      const s = A.split(tasks, key, { seed: String(seed), development: used });
      expect(Object.keys(s)).toHaveLength(tasks.samples.length);
      expect(A.usedInTest(tasks, key, s, used)).toBe(0);
    }
  });
  it('keep blocking their Reel after a withdrawal, without its words', () => {
    const [reel] = registry.reels;
    const after = R.forget(registry, [reel.id]);
    expect(after.reels[0]).toEqual({ ...reel, words: [] });
    expect(after.reels[1].words.length).toBeGreaterThan(0);
  });
});

describe('choosing the next batch', () => {
  const pool = Array.from({ length: 40 }, (_, i) => ({ task: { id: `s${String(i).padStart(2, '0')}`, caption: `word${i} text${i} here${i}`, hashtags: [] }, disagreement: i >= 30 ? 1 : 0, uncertainty: i >= 20 && i < 30 ? 0.9 : 0.1 }));
  it('takes a fair random part first, then what the classifiers find hard', () => {
    const picked = pickNext(pool, { size: 20, random: 0.3 });
    const by = (why) => [...picked].filter(([, w]) => w === why).map(([id]) => id);
    expect(by('random')).toEqual(pool.slice(0, 6).map((p) => p.task.id)); // whatever their scores are
    expect(by('disagreement').sort()).toEqual(pool.slice(30).map((p) => p.task.id));
    expect(by('uncertainty')).toHaveLength(4);
  });
  it('prefers subjects that are not covered yet', () => {
    const twin = pool.map((p, i) => ({ ...p, disagreement: 0, uncertainty: 0.5, task: { ...p.task, caption: i < 39 ? 'paneer soup recipe for tonight' : 'match day at the stadium' } }));
    expect([...pickNext(twin, { size: 2, random: 0.5 }).keys()]).toEqual(['s00', 's39']);
    expect([...pickNext(twin, { size: 1, random: 0.01, done: [twin[0].task] }).keys()]).toHaveLength(1);
  });
  it('never picks more than there is, and grades disagreement', () => {
    expect(pickNext(pool.slice(0, 3), { size: 10 }).size).toBe(3);
    expect([disagreement('a', 'a'), disagreement(null, null), disagreement('a', null), disagreement('a', 'b')]).toEqual([0, 0, 0.5, 1]);
  });
});

describe('command line', () => {
  let dir;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'pilot-test-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  // Downloads is looked at by name only, so tests get an empty home.
  const run = (script, ...args) => spawnSync(process.execPath, [`scripts/${script}.mjs`, ...args], { encoding: 'utf8', env: { ...process.env, HOME: dir } });
  const good = (...args) => { const r = run(...args); expect(r.stderr).toBe(''); expect(r.status).toBe(0); return r.stdout; };
  const refused = (text, ...args) => { const r = run(...args); expect(r.status).toBe(1); expect(r.stderr).toContain(text); };
  const read = (...names) => JSON.parse(readFileSync(join(dir, ...names), 'utf8'));
  const save = (value, ...names) => { const p = join(dir, ...names); writeFileSync(p, typeof value === 'string' ? value : JSON.stringify(value)); return p; };
  const set = () => join(dir, 'set');

  it('makes one private page in place, keeps what was there, and a withdrawal reaches all of it', () => {
    run('annotation', 'prepare', EXPORT, '--out', set(), '--consent', 'test');
    save('an older page', 'set', 'annotate.html');
    save('older text', 'set', 'HOW-TO.txt');
    const before = readFileSync(join(set(), 'tasks.json'), 'utf8');
    const key = readFileSync(join(set(), 'key.private.json'), 'utf8');
    const shown = good('annotation', 'page', set());
    const backup = readdirSync(set()).find((n) => n.startsWith('backup-'));
    expect(readFileSync(join(set(), backup, 'annotate.html'), 'utf8')).toBe('an older page');
    expect(readFileSync(join(set(), backup, 'HOW-TO.txt'), 'utf8')).toBe('older text');
    good('annotation', 'page', set()); // again: the backup is not overwritten by the new page
    expect(readFileSync(join(set(), backup, 'annotate.html'), 'utf8')).toBe('an older page');
    expect(readFileSync(join(set(), 'tasks.json'), 'utf8')).toBe(before);
    expect(readFileSync(join(set(), 'key.private.json'), 'utf8')).toBe(key);
    expect(statSync(join(set(), 'annotate.html')).mode & 0o077).toBe(0);
    const tasks = JSON.parse(before);
    expect(readEmbedded(readFileSync(join(set(), 'annotate.html'), 'utf8')).tasks).toEqual(tasks);
    const guide = readFileSync(join(set(), 'HOW-TO.txt'), 'utf8');
    expect(guide).toContain(`evaluate-pilot.mjs ${set()} --labels ~/Downloads/labels-reader-1.json`);
    expect(guide).not.toMatch(/<repository>|\*\*|```|pilot-1/);
    for (const { caption } of tasks.samples) if (caption.length > 5) expect(shown).not.toContain(caption);

    good('annotation', 'register', set());
    const gone = tasks.samples.find((s) => s.caption.startsWith('Fix a dripping'));
    good('annotation', 'withdraw', set(), gone.id);
    for (const entry of readdirSync(set(), { recursive: true, withFileTypes: true }).filter((e) => e.isFile())) {
      const text = readFileSync(join(entry.parentPath, entry.name), 'utf8');
      expect(text).not.toContain(gone.id);
      expect(text).not.toContain('dripping');
    }
    expect(read('development-registry.json').reels.find((r) => r.id === gone.id).words).toEqual([]);
    good('annotation', 'withdraw', set(), tasks.samples.map((s) => s.id).join());
    expect(existsSync(join(set(), 'annotate.html'))).toBe(false);
  });

  it('never writes real captions inside a Git repository, this one or another', () => {
    run('annotation', 'prepare', EXPORT, '--out', set(), '--consent', 'test');
    mkdirSync(join(dir, '.git'));
    refused('Git repository', 'annotation', 'page', set());
    refused('Git repository', 'pick-to-label', EXPORT, '--out', join(dir, 'next', 'deep'), '--consent', 'test', '--model', 'none');
    expect(existsSync(join(set(), 'annotate.html'))).toBe(false);
    expect(insideGit('tools')).toBe(true);
  });

  it('a pilot Reel cannot get into a frozen test set, however it is tried', () => {
    run('annotation', 'prepare', EXPORT, '--out', set(), '--consent', 'test');
    const { samples } = read('set', 'tasks.json');
    const answers = save(file('reader-1', samples.map((s) => said(s.id))), 'set', 'labels-reader-1.json');
    expect(run('annotation', 'build', set(), '--labels', answers, '--seed', '1').stderr).toContain('No development-registry.json');
    // Registered: build keeps every sample, and draws no test split from them.
    good('annotation', 'register', set());
    for (const seed of ['1', '2', '3']) {
      good('annotation', 'build', set(), '--labels', answers, '--seed', seed);
      expect(Object.values(read('set', 'gold.json').splits)).not.toContain('test');
    }
    // Split edited by hand.
    const gold = read('set', 'gold.json');
    save({ ...gold, splits: Object.fromEntries(Object.keys(gold.splits).map((id) => [id, 'test'])) }, 'set', 'gold.json');
    refused('already used for development', 'annotation', 'freeze', set());
    expect(existsSync(join(set(), 'freeze.json'))).toBe(false);
    // The same export again, under new sample IDs: nothing is left to prepare.
    expect(good('annotation', 'prepare', EXPORT, '--out', join(dir, 'again'), '--consent', 'test')).toContain('0 samples from');
  });

  it('picks a next batch that shows no reason, repeats nothing, and tests only on its random part', () => {
    const fresh = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, reelShortcode: `NEWREEL0${i}`, startedAt: '2027-03-01T00:00:00Z', captionText: `${['paneer soup', 'beach holiday', 'new song'][i % 3]} number${i} other${i}`, hashtags: '', audioName: '', authorHandle: `new_${i}` }));
    run('annotation', 'prepare', EXPORT, '--out', set(), '--consent', 'test');
    const source = save([...rows, ...fresh], 'export.json');
    const next = join(dir, 'next');
    const shown = good('pick-to-label', source, '--out', next, '--consent', 'test', '--size', '8', '--model', 'none', '--labelled', set());
    expect(shown).toContain('8 picked from 12 new Reels');
    const { samples } = read('next', 'tasks.json');
    expect(samples.every((s) => fresh.some((f) => f.captionText === s.caption))).toBe(true);
    expect(new Set(samples.flatMap((s) => Object.keys(s)))).toEqual(new Set(['id', 'caption', 'hashtags', 'audio', 'captionState']));
    const key = read('next', 'key.private.json').samples;
    expect(key.filter((k) => k.picked === 'random')).toHaveLength(3);
    for (const k of key) expect(Boolean(k.development)).toBe(k.picked !== 'random');
    expect(new Set(key.map((k) => k.eventId)).size).toBe(8);
  });
});

describe('the one command after labelling', () => {
  let dir;
  const words = { food: ['pasta', 'paneer', 'soup', 'biryani'], travel: ['beach', 'island', 'hostel', 'flight'], music: ['guitar', 'concert', 'singing', 'piano'] };
  const topics = Object.keys(words);
  const samples = Array.from({ length: 50 }, (_, i) => {
    const w = words[topics[i % 3]];
    return { id: `s-${String(i).padStart(3, '0')}`, caption: `made-up ${w[i % 4]} and ${w[(i + 1 + (i % 2)) % 4]} no${i} nr${i}`, hashtags: [], audio: '', captionState: 'complete' };
  });
  const answers = samples.map((s, i) => said(s.id, i % 10 === 9 ? unable : i % 10 === 8 ? { topic: null, group: groupOf(topics[i % 3]) } : i % 10 === 7 ? { topic: 'no-clear-subject' } : { topic: topics[i % 3], language: i % 4 ? 'en' : 'hi-latn' }));
  const put = (name, value) => writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  const run = (...args) => spawnSync(process.execPath, ['scripts/evaluate-pilot.mjs', dir, ...args], { encoding: 'utf8', env: { ...process.env, HOME: join(dir, '..') } });
  const text = () => readFileSync(join(dir, 'pilot-report.md'), 'utf8');
  const report = () => JSON.parse(readFileSync(join(dir, 'pilot-report.json'), 'utf8'));
  const quick = ['--only', 'rules,most-common,tfidf'];
  beforeEach(() => {
    dir = join(mkdtempSync(join(tmpdir(), 'one-command-')), 'pilot-x');
    mkdirSync(dir);
    put('tasks.json', { schema: 1, synthetic: false, basis: 'text', guidelineVersion: labels.guidelineVersion, labels, samples });
    // Samples 1 and 4 come from one creator.
    put('key.private.json', { schema: 1, samples: samples.map((s, i) => ({ id: s.id, eventId: `e${i}`, group: `g-${i === 3 ? 0 : i}`, month: '2027-01' })) });
  });
  afterEach(() => rmSync(join(dir, '..'), { recursive: true, force: true }));

  it('with no labels says exactly what to do, and touches nothing else', () => {
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('0 of 50 Reels have a usable label');
    expect(r.stdout).toMatch(/1\. Open .*2\. Label the Reels.*3\. Run this command again/s);
    expect(text()).toContain('0 of 50');
    expect(existsSync(join(dir, '..', 'development-registry.json'))).toBe(false);
    mkdirSync(join(dir, '..', 'Downloads'));
    writeFileSync(join(dir, '..', 'Downloads', 'labels-reader-1.json'), 'not opened, only its name is read');
    expect(run().stdout).toContain('There is a labels file in Downloads');
  });

  it('with some labels scores those, names problems by sample number, and says what is too little', () => {
    const some = answers.slice(0, 12);
    some[2] = { ...some[2], tone: null };
    const download = join(dir, '..', 'labels-reader-1 (1).json');
    writeFileSync(download, JSON.stringify(file('reader-1', [...some, said('s-other')])));
    const r = run('--labels', download, ...quick);
    expect(r.stderr).toBe('');
    expect(r.stdout).toContain('Sample 3: no tone was chosen');
    expect(r.stdout).toContain('11 of 50 Reels have a usable label');
    expect(existsSync(join(dir, 'labels-reader-1.json'))).toBe(true);
    writeFileSync(join(dir, '..', 'labels-reader-1 (2).json'), '{}');
    expect(run('--labels', download, ...quick).stdout).toContain('newer download, "labels-reader-1 (2).json"');
    expect(text()).toContain('A sample that is not in this folder');
    expect(text()).toMatch(/\*\*tfidf-topic\*\* could not run: not enough labels: 30 Reels/);
    expect(text()).toContain('Under 30 labelled Reels: too few');
    expect(text()).toContain('samples 1 and 4');
    // A real folder is registered, once.
    expect(JSON.parse(readFileSync(join(dir, '..', 'development-registry.json'), 'utf8')).reels).toHaveLength(50);
    expect(run(...quick).stdout).not.toContain('registered');
  });

  it('with all labels scores everything it can, lists what it cannot, and says that made-up is made-up', () => {
    put('labels-reader-1.json', file('reader-1', answers, { synthetic: true }));
    mkdirSync(join(dir, 'predictions'));
    const none = { status: 'unknown', reason: 'not-measured' };
    const line = (s) => JSON.stringify({ id: s.id, labels: { topic: { status: 'known', group: 'living', topic: 'food', secondary: [], score: 0.5, calibrated: false }, tone: none, format: none, language: none } });
    run(...quick);
    const dataset = report().dataset.tasks;
    const head = (change) => JSON.stringify({ schema: 1, run: { engine: 'candidate', version: '1', config: 'c', dataset, split: 'dev', ...change } });
    put('predictions/always-food.jsonl', [head({}), ...samples.map(line)].join('\n'));
    put('predictions/other-data.jsonl', [head({ dataset: 'x' }), ...samples.map(line)].join('\n'));
    put('predictions/short.jsonl', [head({}), ...samples.slice(5).map(line)].join('\n'));
    put('predictions/broken.jsonl', 'oops');
    const r = run('--models', join(dir, 'no-models'));
    expect(r.stderr).toBe('');
    const all = report();
    expect(all.runs.map((x) => x.name)).toEqual(['rules', 'most-common-group', 'most-common-topic', 'tfidf-group', 'tfidf-topic', 'always-food']);
    expect(Object.fromEntries(all.failed.map((f) => [f.name, f.reason]))).toMatchObject({
      deberta: expect.stringContaining('not on this computer'), 'e5-small': expect.stringContaining('not on this computer'), 'e5-mini': expect.stringContaining('not on this computer'), 'e5-described': expect.stringContaining('not on this computer'),
      'other-data': expect.stringContaining('different version'), short: expect.stringContaining('have no prediction'), broken: expect.stringContaining('not JSON'),
    });
    // 30 to 34 of the 50 have an exact topic; "always food" is right exactly on the food ones.
    const exact = answers.filter((a) => a.topic && groupOf(a.topic));
    const food = all.runs.at(-1).report.topic.exact;
    expect(food).toMatchObject({ k: exact.filter((a) => a.topic === 'food').length, n: exact.length });
    expect(all.labels.levels).toEqual({ topic: 35, group: 5, none: 5, cannotTell: 5 });
    const shown = text();
    for (const part of ['SYNTHETIC', 'NOT an independent test', 'Broad groups (6)', 'Exact topics (28)', 'Macro F1', 'exact McNemar', 'Your answer (rows)', 'Answering less often', '**Not usable:**', 'Language', 'What told you the topic', 'Could not run', dataset])
      expect(shown).toContain(part);
    expect(r.stdout).toContain('SYNTHETIC');
    // No caption and no sample ID leaves the folder's private files.
    for (const out of [shown, JSON.stringify(all), r.stdout]) for (const s of samples) { expect(out).not.toContain(s.id); expect(out).not.toContain(s.caption); }
    // Made-up labels are never registered.
    expect(existsSync(join(dir, '..', 'development-registry.json'))).toBe(false);
    // The same labels give the same numbers.
    const strip = (x) => JSON.stringify(x.runs.map((y) => ({ ...y.report, time: null })));
    run('--models', join(dir, 'no-models'));
    expect(strip(report())).toBe(strip(all));
  }, 60_000);

  it('works with two readers, and refuses a folder with a test split', () => {
    put('labels-reader-1.json', file('reader-1', answers));
    put('labels-reader-2.json', file('reader-2', answers.map((a, i) => (i ? a : { ...a, topic: 'news', group: 'knowledge' }))));
    const r = run(...quick);
    expect(r.stdout).toContain('49 of 50 Reels have a usable label. 1 more wait for a decision');
    expect(text()).toContain('Two readers, 50 shared Reels');
    put('decisions.json', file('panel', [answers[0]]));
    expect(run(...quick).stdout).toContain('50 of 50');
    put('gold.json', { splits: { 's-000': 'test' } });
    const stopped = run(...quick);
    expect(stopped.status).toBe(1);
    expect(stopped.stderr).toContain('test split');
  }, 30_000);
});
