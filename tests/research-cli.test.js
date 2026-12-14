// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { reelEventsToCSV } from '../src/shared/csv.ts';
import { inputOf } from '../scripts/lib/sheet.mjs';
import { classify } from '../src/shared/classifier.ts';

let directory;
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'doomscroll-research-test-')); });
afterEach(() => rmSync(directory, { recursive: true, force: true }));

const run = (script, ...args) => execFileSync(process.execPath, [`scripts/${script}.mjs`, ...args], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
});

it('preserves the shipped classifier input and abstention for truncated rows', () => {
  const input = { captionText: 'sad', hashtags: '', audioName: '', captionCompleteness: 'truncated' };
  expect(classify(inputOf(input))).toBeNull();
});

it('exports blind inputs and freezes and evaluates a synthetic annotation', () => {
  const input = join(directory, 'export.csv');
  const labels = join(directory, 'labels.json');
  const report = join(directory, 'report.json');
  writeFileSync(input, 'id,captionText,hashtags,audioName,captionCompleteness,authorHandle,category\n' +
    'demo-id,sad,,,truncated,example_creator,sad\n');
  const rows = JSON.parse(run('eval-classifier', 'prepare', input, '--split', 'test'));
  expect(rows).toEqual([{
    id: 'demo-id', captionText: 'sad', hashtags: '', audioName: '', captionCompleteness: 'truncated',
    goldCategory: '', goldCategory2: '', split: 'test',
  }]);
  rows[0].goldCategory = 'sad';
  writeFileSync(labels, JSON.stringify(rows));
  run('eval-classifier', 'freeze', labels, '--guideline', 'synthetic');
  run('eval-classifier', 'evaluate', labels, '--json', report);
  const result = JSON.parse(readFileSync(report, 'utf8'));
  expect(result.systems.rules.coverage).toBe(0);
  expect(result.byCaptionCompleteness.truncated).toMatchObject({ testItems: 1, coverage: 0 });
});

it('replays short sessions independently even with enough classified views across sessions', () => {
  const start = new Date(2026, 7, 1, 12).getTime();
  const events = Array.from({ length: 32 }, (_, index) => {
    const day = Math.floor(index / 4);
    const startedAt = start + day * 86_400_000 + (index % 4) * 2000;
    return {
      id: String(index), reelShortcode: 'EXAMPLE1234', sessionId: `session-${day}`,
      startedAt, endedAt: startedAt + 1000, watchDurationMs: 1000,
      captionText: null, hashtags: [], audioName: null, authorHandle: null,
      category: day === 7 ? 'sad' : 'joyful', categoryConfidence: 1, subtags: [],
    };
  });
  const csv = join(directory, 'views.csv');
  writeFileSync(csv, reelEventsToCSV(events));
  const output = run('replay-detection', csv);
  expect(output).toMatch(/insufficient-window-sample\s+4\b/);
  expect(output).toMatch(/approximate/i);
});

it('excludes classifier inputs already in the development split and reports the exclusion', () => {
  const labels = join(directory, 'overlap.json');
  const report = join(directory, 'report.json');
  const row = { captionText: 'sad example', hashtags: '', audioName: '', goldCategory: 'sad' };
  writeFileSync(labels, JSON.stringify([
    { ...row, id: 'dev-repeat', split: 'dev' },
    { ...row, id: 'test-repeat', split: 'test' },
    { ...row, id: 'test-new', captionText: 'happy example', goldCategory: 'joyful', split: 'test' },
  ]));
  run('eval-classifier', 'freeze', labels, '--guideline', 'synthetic');
  run('eval-classifier', 'evaluate', labels, '--json', report);
  const result = JSON.parse(readFileSync(report, 'utf8'));
  expect(result.testItems).toBe(1);
  expect(result.developmentOverlapDropped).toBe(1);
});
