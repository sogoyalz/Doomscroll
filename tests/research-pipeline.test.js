// @vitest-environment node
//
// The whole research path with the real commands: export → blind tasks → two
// label files → agreement → dataset → freeze → rules, learned baseline,
// combined decision → scores. Every caption and label here is made up by this
// file. It proves the tools work together, and nothing about accuracy.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

const SUBJECTS = {
  food: ['easy paneer recipe', 'ghar ka khana', 'crispy dosa batter', 'घर का स्वादिष्ट खाना'],
  travel: ['weekend trip to the hills', 'budget travel itinerary', 'dosto ke saath trip', 'पहाड़ों की यात्रा'],
  fitness: ['beginner gym workout', 'home workout plan', 'aaj ka workout', 'आज का आसान व्यायाम'],
  education: ['exam preparation tips', 'study plan for students', 'exam ki taiyari', 'परीक्षा की तैयारी'],
};
const TOPICS = Object.keys(SUBJECTS);
const WORDS = 'amber birch cedar delta ember fjord grove hazel indigo juniper krill lotus maple nectar opal pearl quartz river saffron tulip umber violet willow zephyr'.split(' ');

let dir;
let rows;
const path = (name) => join(dir, name);
const json = (name) => JSON.parse(readFileSync(path(name), 'utf8'));
const run = (script, ...args) => execFileSync(process.execPath, [`scripts/${script}.mjs`, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const refused = (script, ...args) => {
  const { status, stderr, stdout } = spawnSync(process.execPath, [`scripts/${script}.mjs`, ...args], { encoding: 'utf8' });
  expect(status).not.toBe(0);
  return stderr + stdout;
};

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'doomscroll-pipeline-'));
  rows = Array.from({ length: 240 }, (_, i) => {
    const topic = TOPICS[i % 4];
    const extra = [0, 1, 2, 3].map((k) => WORDS[(i * (k + 3) + k * 7) % WORDS.length]).join(' ');
    return {
      id: `view-${i}`, reelShortcode: `MADEUP${String(i).padStart(4, '0')}`, startedAt: '2026-11-01T10:00:00.000Z',
      authorHandle: `made_up_creator_${i >> 1}`, captionText: `${SUBJECTS[topic][(i >> 2) % 4]} ${extra} ${i} @someone`,
      hashtags: '', audioName: '', captionCompleteness: i % 12 === 0 ? 'truncated' : 'complete', topic,
    };
  });
  writeFileSync(path('export.json'), JSON.stringify(rows));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it('runs from an export to a scored, frozen test split', () => {
  const data = path('set');
  const at = (name) => join('set', name);
  expect(run('annotation', 'prepare', path('export.json'), '--out', data, '--synthetic', 'yes')).toContain('240 samples from 240 rows');
  const tasks = json(at('tasks.json'));
  const blind = JSON.stringify(tasks.samples);
  for (const hidden of ['made_up_creator', '@someone', 'MADEUP', 'view-', '2026-11']) expect(blind).not.toContain(hidden);

  const truth = new Map(json(at('key.private.json')).samples.map((k) => [k.id, rows.find((r) => r.id === k.eventId).topic]));
  const label = (id, over = {}) => ({
    id, topic: truth.get(id), secondary: [], tone: 'none-evident', format: 'unknown', language: 'en',
    neededSignal: ['caption'], confidence: 'high', ambiguous: false, ...over,
  });
  const file = (annotator, annotations) => ({ schema: 1, annotator, guidelineVersion: tasks.guidelineVersion, annotations });
  const ids = tasks.samples.map((s) => s.id);
  const split = ids.slice(0, 5);
  writeFileSync(path('a.json'), JSON.stringify(file('made-up-a', ids.map((id) => label(id)))));
  writeFileSync(path('b.json'), JSON.stringify(file('made-up-b', ids.map((id) => label(id, split.includes(id) ? { topic: 'other' } : {})))));
  writeFileSync(path('bad.json'), JSON.stringify(file('made-up-c', [label(ids[0], { tone: 'gloomy' })])));
  expect(refused('annotation', 'validate', join(data, 'tasks.json'), path('bad.json'))).toContain('unknown tone');
  expect(run('annotation', 'agree', join(data, 'tasks.json'), path('a.json'), path('b.json'))).toContain('5 to adjudicate');

  const build = ['annotation', 'build', data, '--labels', `${path('a.json')},${path('b.json')}`, '--seed', 'made-up'];
  expect(refused(...build)).toContain('5 disagreements still need a decision');
  writeFileSync(path('decisions.json'), JSON.stringify(file('made-up-d', split.map((id) => label(id)))));
  run(...build, '--decisions', path('decisions.json'));
  const { splits } = json(at('manifest.json'));
  expect(Object.keys(splits).sort()).toEqual(['dev', 'test', 'train']);

  run('evaluate', 'predict', data, '--split', 'dev', '--name', 'rules');
  run('predict-baseline', data, '--split', 'dev', '--accept', '0', '--name', 'tfidf');
  const scored = run('evaluate', 'score', data, 'tfidf-dev');
  expect(scored).toContain('SYNTHETIC DATA');
  // Four subjects with four phrases each: a working learner finds nearly all.
  expect(json(at('report-tfidf-dev.json')).topic.exact.value).toBeGreaterThan(0.8);
  run('evaluate', 'score', data, 'rules-dev');
  expect(run('evaluate', 'compare', data, 'rules-dev', 'tfidf-dev')).toContain(`same ${splits.dev} dev Reels`);
  expect(run('decide', 'fit', data, 'rules', 'tfidf', '--name', 'both')).toContain(`${splits.dev} decisions written`);
  expect(run('evaluate', 'score', data, 'both-dev')).toContain('topic right');

  // The test split stays shut until the set is frozen and a reason is given.
  run('evaluate', 'predict', data, '--split', 'test', '--name', 'rules');
  run('predict-baseline', data, '--split', 'test', '--accept', '0', '--name', 'tfidf');
  run('decide', 'apply', data, 'rules', 'tfidf', '--name', 'both', '--split', 'test');
  expect(refused('evaluate', 'score', data, 'both-test', '--final', 'too early')).toContain('Freeze the dataset');
  run('annotation', 'freeze', data);
  expect(refused(...build, '--decisions', path('decisions.json'))).toContain('frozen');
  expect(refused('evaluate', 'score', data, 'both-test')).toContain('--final');
  expect(run('evaluate', 'score', data, 'both-test', '--final', 'pipeline test')).toContain('opened 1 time');
  expect(json(at('report-both-test.json')).topic.n).toBe(splits.test);
  expect(run('evaluate', 'table', data)).toMatch(/both-test[^\n]*test/);
  expect(run('annotation', 'check', data)).toContain('Unchanged since');

  // Nothing printed or predicted repeats a caption; a withdrawal reaches every file and breaks the lock.
  expect(scored).not.toMatch(/paneer|dosa|itinerary/);
  run('annotation', 'withdraw', data, ids[0]);
  for (const name of ['tasks.json', 'gold.json', 'predictions-rules-dev.jsonl', 'predictions-tfidf-test.jsonl'])
    expect(readFileSync(path(at(name)), 'utf8')).not.toContain(ids[0]);
  expect(refused('annotation', 'check', data)).toContain('changed after it was frozen');

  // The sentence encoder needs downloaded files, so this step runs only where they are.
  const models = process.env.DOOMSCROLL_ENCODERS;
  if (models && existsSync(models)) {
    run('predict-encoder', data, '--split', 'dev', '--model', 'multilingual-e5-small', '--models', models, '--method', 'logreg', '--accept', '0', '--name', 'e5');
    run('evaluate', 'score', data, 'e5-dev');
    expect(json(at('report-e5-dev.json')).topic.exact.value).toBeGreaterThan(0.8);
  }
}, 120_000);
