// @vitest-environment node
// Runs the live-audit script on a made-up export written by the real exporter.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildId } from '../scripts/lib/build-id.mjs';
import { reelEventsToCSV } from '../src/shared/csv.js';
import { LEXICON_VERSION } from '../src/shared/lexicon.js';
import { TAXONOMY_VERSION } from '../src/shared/taxonomy.js';

const { version } = JSON.parse(readFileSync('manifest.json', 'utf8'));
const { revision } = JSON.parse(readFileSync('scripts/model-assets.json', 'utf8'));
const build = buildId(version, true);
const START = Date.UTC(2027, 0, 5);
const CAPTION = 'A made-up caption about nothing real';
const code = (i) => (i ? `madeup${String(i).padStart(3, '0')}` : '-madeup000'); // a code may start with a dash

const event = (i, audit = {}, change = {}) => ({
  id: `event-${i}`, reelShortcode: code(i), sessionId: 's', startedAt: START + i * 1000, endedAt: START + i * 1000 + 900,
  watchDurationMs: 900, captionText: CAPTION, hashtags: [], audioName: null, authorHandle: null, subtags: [],
  contentBuild: build,
  audit: {
    worker: build, delivery: 'live', state: 'complete', at: START, classifier: LEXICON_VERSION, taxonomy: TAXONOMY_VERSION,
    topic: 'food', tone: null, category: 'food', caption: true, completeness: 'complete', tags: 0, media: 'off',
    semantic: 'ran', revision, ...audit,
  },
  ...change,
});

describe('live audit', () => {
  let dir;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'audit-live-'));
    for (const name of ['manifest.json', 'scripts', 'src', 'tsconfig.json']) symlinkSync(resolve(name), join(dir, name));
    const artifact = `doomscroll-${version}-model.zip`;
    writeFileSync(join(dir, artifact), 'not a real package');
    writeFileSync(join(dir, `${artifact}.sha256`), `${createHash('sha256').update('not a real package').digest('hex')}  ${artifact}\n`);
    writeFileSync(join(dir, 'before.csv'), reelEventsToCSV([event(90, {}, { startedAt: START - 9000 })]));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const audit = (events, topics) => {
    writeFileSync(join(dir, 'after.csv'), reelEventsToCSV(events));
    writeFileSync(join(dir, 'reference.csv'), ['reelShortcode,topic', ...topics.map(([i, topic]) => `${code(i)},${topic}`)].join('\n'));
    return spawnSync(process.execPath, [resolve('scripts/audit-live.mjs'), 'before.csv', 'after.csv', 'reference.csv', new Date(START).toISOString()],
      { cwd: dir, encoding: 'utf8' });
  };
  const range = (n) => [...Array(n).keys()];

  it('accepts records of this build and counts what each one shows', () => {
    const events = range(30).map((i) => event(i, i === 3 ? { topic: null, category: null } : i === 4 ? { state: 'partial' } : {}));
    const run = audit(events, range(30).map((i) => [i, i === 5 ? 'unsure' : i === 6 ? 'music' : 'food']));
    expect(run.stderr).toBe('');
    expect(run.stdout).toMatch(/total: 30,\s+matches: 27,\s+unknown: 1,\s+missing: 0,\s+mismatch: 0,\s+partial: 1,\s+unresolved: 1/);
    expect(run.status).toBe(0);
    expect(run.stdout).not.toContain(CAPTION);
    expect(run.stdout).not.toContain('madeup');
  }, 20_000);

  it('fails when a record came from another build or classifier, was replayed, or is missing', () => {
    const wrong = [{ worker: `${version}/model/capture-2/000000000000` }, { classifier: LEXICON_VERSION - 1 }, { delivery: 'replay' }, { revision: 'other' }];
    const run = audit(range(29).map((i) => event(i, wrong[i] ?? {})), range(30).map((i) => [i, 'food']));
    expect(run.stdout).toMatch(/matches: 25,\s+unknown: 0,\s+missing: 1,\s+mismatch: 4/);
    expect(run.status).toBe(1);
  }, 20_000);

  it('refuses a Reel already in the older history, and too few references', () => {
    expect(audit([event(90)], [[90, 'food'], ...range(29).map((i) => [i, 'food'])]).stderr).toContain('Repeated, historic or invalid ID');
    expect(audit([event(1)], [[1, 'food']]).stderr).toContain('Require 30 to 50');
  }, 20_000);
});
