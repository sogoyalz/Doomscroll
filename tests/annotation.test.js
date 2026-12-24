// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as A from '../scripts/lib/annotation.mjs';

const labels = JSON.parse(readFileSync('research/annotation/labels.json', 'utf8'));
const rows = JSON.parse(readFileSync('research/synthetic/SYNTHETIC-export.json', 'utf8'));
const make = (options = {}) => A.prepare(rows, { labels, secret: 's', synthetic: true, ...options });
const answer = (id, change = {}) => ({
  id, topic: 'food', secondary: [], tone: 'none-evident', format: 'vlog', language: 'en',
  neededSignal: ['caption'], confidence: 'high', ambiguous: false, ...change,
});
const file = (annotator, annotations) => ({ schema: 1, annotator, guidelineVersion: labels.guidelineVersion, annotations });

describe('blind tasks', () => {
  it('carry no prediction, handle, link, time or Reel ID', () => {
    const text = JSON.stringify(make().tasks);
    for (const secret of ['WOULD-LEAK', 'maker_', 'a_friend', 'example.com', '2027-', 'SYNTH0', 'SYNTHETIC-'])
      expect(text).not.toContain(secret);
  });
  it('include the Reel only when the Reel itself is judged', () => {
    expect(make({ basis: 'reel' }).tasks.samples[0].shortcode).toMatch(/^SYNTH/);
  });
  it('hold one sample per Reel, and an unknown creator is never merged with another', () => {
    const anonymous = [
      { id: 'a', reelShortcode: 'AAAAAA', captionText: 'one' }, { id: 'b', reelShortcode: 'AAAAAA', captionText: 'one' },
      { id: 'c', reelShortcode: 'BBBBBB', captionText: 'two' },
    ];
    const { tasks, key } = A.prepare(anonymous, { labels, secret: 's' });
    expect(tasks.samples).toHaveLength(2);
    expect(new Set(key.samples.map((k) => k.group)).size).toBe(2);
  });
  it('redacts contact details', () => {
    expect(A.redact('mail me@x.co or +91 98765 43210 @some.one www.x.com')).toBe('mail [email] or [number] [handle] [link]');
  });
});

describe('validation', () => {
  const { tasks } = make();
  const id = tasks.samples[0].id;
  it('accepts a proper file', () => expect(A.validate(file('reader-1', [answer(id)]), tasks)).toEqual([]));
  it.each([
    [{ topic: 'cooking' }, 'unknown topic'], [{ tone: 'gloomy' }, 'unknown tone'], [{ secondary: ['food'] }, 'secondary topics'],
    [{ topic: A.NO_TOPIC, secondary: ['music'] }, 'no clear subject'], [{ ambiguous: 'no' }, 'ambiguous'], [{ predicted: 'x' }, 'unexpected fields'],
  ])('rejects %j', (change, problem) => {
    expect(A.validate(file('reader-1', [answer(id, change)]), tasks).join()).toContain(problem);
  });
  it('rejects duplicates, strangers and other guidelines', () => {
    const bad = { ...file('reader-1', [answer(id), answer(id), answer('s-0')]), guidelineVersion: '1.0' };
    expect(A.validate(bad, tasks).join()).toMatch(/guideline version.*annotated twice.*not in the task file/);
  });
});

describe('agreement and adjudication', () => {
  const a = file('reader-1', [answer('1'), answer('2'), answer('3', { topic: 'music' }), answer('4', { topic: 'music' }), answer('5')]);
  const b = file('reader-2', [answer('1'), answer('2'), answer('3', { topic: 'music' }), answer('4', { ambiguous: true })]);
  it('reports kappa per axis on shared samples', () => {
    const r = A.agreement(a, b);
    expect(r).toMatchObject({ shared: 4, onlyOne: 1, disagreements: [{ id: '4', axes: ['topic'] }] });
    expect(r.axes.topic.all.kappa).toBeCloseTo(0.5); // observed .75, expected .5
    expect(r.axes.topic.withoutAmbiguous).toMatchObject({ kappa: 1, n: 3 });
  });
  it('never settles a disagreement by itself', () => {
    expect(A.adjudicate([a, b]).open).toEqual(['4']);
    const { gold, open } = A.adjudicate([a, b], [answer('4', { topic: 'dance' })]);
    expect(open).toEqual([]);
    expect(gold.map((g) => [g.id, g.status])).toEqual([['1', 'agreed'], ['2', 'agreed'], ['3', 'agreed'], ['4', 'adjudicated'], ['5', 'single-annotator']]);
    expect(gold[3].topic).toBe('dance');
  });
  it('refuses one person twice', () => expect(() => A.agreement(a, a)).toThrow());
});

describe('splits', () => {
  const { tasks, key } = make();
  const byCaption = (text) => tasks.samples.filter((s) => s.caption.startsWith(text)).map((s) => s.id);
  it('keep a creator and near-duplicate captions together, transitively', () => {
    const groups = A.linkedGroups(tasks, key);
    const linked = groups.find((g) => g.includes(byCaption('Sunrise')[0]));
    // maker_a posted both; maker_b posted the near-copy.
    expect(new Set(linked)).toEqual(new Set([...byCaption('Three mistakes'), ...byCaption('Sunrise')]));
  });
  it('are repeatable, complete and free of leaks for many seeds', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const s = A.split(tasks, key, { seed: String(seed) });
      expect(A.split(tasks, key, { seed: String(seed) })).toEqual(s);
      expect(Object.keys(s)).toHaveLength(tasks.samples.length);
      expect(A.leaks(tasks, key, s)).toEqual([]);
    }
  });
  it('report a leak', () => {
    const [x, ...rest] = byCaption('Three mistakes');
    expect(A.leaks(tasks, key, { [x]: 'test', [rest[0]]: 'train' })).toHaveLength(1);
  });
  it('by month test only on groups never seen before it', () => {
    const month = new Map(key.samples.map((k) => [k.id, k.month]));
    const s = A.split(tasks, key, { seed: '1', testFrom: '2027-02' });
    for (const [id, name] of Object.entries(s)) if (name === 'test') expect(month.get(id) >= '2027-02').toBe(true);
    expect(Object.values(s)).toContain('test');
  });
  it('drop pilot samples and keep their group out of test', () => {
    const [pilot, sibling] = byCaption('Three mistakes');
    for (let seed = 1; seed <= 50; seed++) {
      const s = A.split(tasks, key, { seed: String(seed), exclude: [pilot] });
      expect(s).not.toHaveProperty(pilot);
      expect(s[sibling]).not.toBe('test');
    }
  });
});

describe('command line', () => {
  let dir;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'annotation-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const run = (...args) => execFileSync(process.execPath, ['scripts/annotation.mjs', ...args], { encoding: 'utf8', stdio: 'pipe' });
  const refuses = (text, ...args) => {
    let error;
    try { run(...args); } catch (e) { error = e; }
    expect(error?.stderr).toContain(text);
  };
  const EXPORT = 'research/synthetic/SYNTHETIC-export.json';
  const save = (name, value) => { const p = join(dir, name); writeFileSync(p, JSON.stringify(value)); return p; };

  it('needs a consent reference, and keeps real data out of the repository', () => {
    refuses('--consent is required', 'prepare', EXPORT, '--out', join(dir, 'd'));
    refuses('Real data must stay outside', 'prepare', EXPORT, '--out', 'docs', '--consent', 'x');
  });

  it('runs from export to frozen set, notices changes and honours a withdrawal', () => {
    const d = join(dir, 'set');
    const shown = [run('prepare', EXPORT, '--out', d, '--consent', 'test')];
    refuses('already exists', 'prepare', EXPORT, '--out', d, '--consent', 'test');
    expect(statSync(join(d, 'key.private.json')).mode & 0o077).toBe(0);
    const tasks = JSON.parse(readFileSync(join(d, 'tasks.json'), 'utf8'));
    const ids = tasks.samples.map((s) => s.id);
    const a = save('set/labels-a.json', file('reader-1', ids.map((id) => answer(id))));
    const b = save('set/labels-b.json', file('reader-2', ids.map((id, i) => answer(id, i ? {} : { topic: 'music' }))));
    shown.push(run('agree', join(d, 'tasks.json'), a, b));
    refuses('still need a decision', 'build', d, '--labels', `${a},${b}`, '--seed', '7');
    const decisions = save('decisions.json', file('panel', [answer(ids[0])]));
    shown.push(run('build', d, '--labels', `${a},${b}`, '--decisions', decisions, '--seed', '7'));
    shown.push(run('freeze', d), run('check', d));
    refuses('frozen', 'build', d, '--labels', a, '--seed', '8');
    // Nothing printed quotes the data.
    for (const s of tasks.samples.filter((x) => x.caption.length > 5)) expect(shown.join('\n')).not.toContain(s.caption);

    run('withdraw', d, ids[1]);
    for (const name of ['tasks.json', 'key.private.json', 'gold.json', 'labels-a.json', 'labels-b.json'])
      expect(readFileSync(join(d, name), 'utf8')).not.toContain(ids[1]);
    expect(JSON.parse(readFileSync(join(d, 'manifest.json'), 'utf8')).labelled).toBe(ids.length - 1);
    refuses('changed after it was frozen', 'check', d);
  }, 30_000);
});

describe('annotation page', () => {
  const html = readFileSync('tools/annotate.html', 'utf8');
  const open = (options = {}) => new JSDOM(html, { runScripts: 'dangerously', ...options }).window;
  const { tasks } = make();
  const click = (w, text) => [...w.document.querySelectorAll('button')].find((b) => b.textContent.startsWith(text)).click();
  const choose = (w, name, value) => { w.document.querySelector(`input[name="${name}"][value="${value}"]`).checked = true; };

  it('allows no network access', () => {
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|<script src|<link/);
  });
  it('refuses a file that shows predictions, and a name instead of a code', () => {
    const w = open();
    expect(() => w.eval('start')({ ...tasks, samples: [{ ...tasks.samples[0], predictedTopic: 'x' }] }, 'reader-1')).toThrow(/must not see/);
    expect(() => w.eval('start')(tasks, 'A Person')).toThrow(/short code/);
  });
  it('shows captions as text, never markup', () => {
    const w = open();
    w.eval('start')({ ...tasks, samples: [{ ...tasks.samples[0], caption: '<img src=x onerror=alert(1)>' }] }, 'reader-1');
    expect(w.document.querySelector('img')).toBeNull();
    expect(w.document.querySelector('.caption').textContent).toContain('<img');
  });
  it('preselects nothing, needs every axis, and writes a file the validator accepts', () => {
    const w = open();
    w.eval('start')(tasks, 'reader-1');
    expect(w.document.querySelectorAll('input:checked')).toHaveLength(0);
    click(w, 'Save');
    expect(w.document.getElementById('status').textContent).toContain('main topic');
    for (const [name, value] of [['topic', 'food'], ['tone', 'none-evident'], ['format', 'vlog'], ['language', 'en'], ['confidence', 'high'], ['neededSignal', 'caption']])
      choose(w, name, value);
    click(w, 'Save');
    expect(w.document.querySelector('h2').textContent).toContain('Sample 2');
    const saved = JSON.parse(JSON.stringify(w.eval('result()')));
    expect(saved.annotations).toHaveLength(1);
    expect(A.validate(saved, tasks)).toEqual([]);
    const again = open();
    again.eval('start')(tasks, 'reader-1', saved);
    expect(again.document.querySelector('h2').textContent).toContain('Sample 2');
  });

  const fill = (w, topic = 'food') => {
    for (const [name, value] of [['topic', topic], ['tone', 'none-evident'], ['format', 'vlog'], ['language', 'en'], ['confidence', 'high'], ['neededSignal', 'caption']]) choose(w, name, value);
    click(w, 'Save');
  };
  /** Opens the page again with what the browser had kept. */
  const reopen = (from) => {
    const w = open({ url: 'https://annotate.test/' });
    if (from) for (const [k, v] of Object.entries(from.localStorage)) w.localStorage.setItem(k, v);
    return w;
  };

  it('keeps every answer when the tab is closed without a download', () => {
    const w = reopen();
    w.eval('start')(tasks, 'reader-1');
    fill(w);
    const again = reopen(w);
    again.eval('start')(tasks, 'reader-1');
    expect(again.document.querySelector('h2').textContent).toContain('Sample 2');
    expect(again.document.getElementById('status').textContent).toContain('1 of');
    expect(again.eval('result()').annotations[0]).toMatchObject({ id: tasks.samples[0].id, topic: 'food' });
  });
  it('keeps labels and sample codes only, never the text that was read', () => {
    const w = reopen();
    w.eval('start')(tasks, 'reader-1');
    fill(w);
    const stored = JSON.stringify({ ...w.localStorage });
    expect(stored).toContain(tasks.samples[0].id);
    for (const s of tasks.samples) for (const text of [s.caption, s.audio, ...s.hashtags.filter((t) => t !== 'food')]) if (text) expect(stored).not.toContain(text);
  });
  it('never shows one annotator, or one task file, the answers of another', () => {
    const w = reopen();
    w.eval('start')(tasks, 'reader-1');
    fill(w);
    for (const [file, code] of [[tasks, 'reader-2'], [{ ...tasks, samples: tasks.samples.slice(0, -1) }, 'reader-1']]) {
      const other = reopen(w);
      other.eval('start')(file, code);
      expect(other.eval('result()').annotations).toEqual([]);
      expect(other.document.querySelectorAll('input:checked')).toHaveLength(0);
    }
  });
  it('can be erased, after a question', () => {
    const w = reopen();
    w.eval('start')(tasks, 'reader-1');
    fill(w);
    w.confirm = () => false;
    click(w, 'Erase');
    expect(w.localStorage).toHaveLength(1);
    w.confirm = () => true;
    click(w, 'Erase');
    expect(w.localStorage).toHaveLength(0);
    expect(w.eval('result()').annotations).toEqual([]);
  });
  it('keeps choices that are not saved yet when going back, and says they are not saved', () => {
    const w = open({ url: 'https://annotate.test/' });
    w.URL.createObjectURL = () => 'blob:x';
    w.URL.revokeObjectURL = () => {};
    const chosen = () => [...w.document.querySelectorAll('input:checked')].map((i) => `${i.name}=${i.value}`);
    const said = () => w.document.getElementById('status').textContent;
    w.eval('start')(tasks, 'reader-1');
    fill(w);
    choose(w, 'topic', 'music');
    choose(w, 'neededSignal', 'caption');
    click(w, 'Back');
    expect(said()).toContain('not saved');
    expect(chosen()).toContain('topic=food'); // sample 1 still shows its own saved answer
    click(w, 'Save');
    expect(w.document.querySelector('h2').textContent).toContain('Sample 2');
    expect(chosen()).toEqual(['topic=music', 'neededSignal=caption']);
    // Unfinished choices are never counted as an answer or written to the file.
    expect(w.eval('result()').annotations.map((a) => a.id)).toEqual([tasks.samples[0].id]);
    w.eval('download')();
    expect(said()).toBe(''); // the current sample is on screen, so nothing is hidden
  });
  it('warns before the tab closes, and at download, while a hidden sample has unsaved choices', () => {
    const w = open({ url: 'https://annotate.test/' });
    w.URL.createObjectURL = () => 'blob:x';
    w.URL.revokeObjectURL = () => {};
    const leaving = () => { const e = new w.Event('beforeunload', { cancelable: true }); w.dispatchEvent(e); return e.defaultPrevented; };
    w.eval('start')(tasks, 'reader-1');
    fill(w);
    click(w, 'Back');
    expect(leaving()).toBe(false); // nothing was chosen on sample 2
    click(w, 'Save');
    choose(w, 'topic', 'music');
    click(w, 'Back');
    expect(leaving()).toBe(true);
    click(w, 'Download');
    expect(w.document.getElementById('status').textContent).toContain('Sample 2');
    click(w, 'Save');
    fill(w, 'music');
    expect(leaving()).toBe(false);
    expect(w.eval('result()').annotations.map((a) => a.topic)).toEqual(['food', 'music']);
  });
  it('says so when the browser refuses to keep answers', () => {
    const w = open(); // a page without an address has no storage
    w.eval('start')(tasks, 'reader-1');
    fill(w);
    expect(w.document.getElementById('status').textContent).toContain('Download them before you close');
  });
});
