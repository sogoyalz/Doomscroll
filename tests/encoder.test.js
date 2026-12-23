// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as N from '../scripts/lib/encoder.mjs';
import { TOPIC_IDS } from '../src/shared/content-contract.ts';

// Made-up vectors: a large shared part, as real sentence vectors have, and a small part per class.
const near = (axis, i) => [10, 0, 0, 0].map((x, k) => x + (k === axis ? 1 : 0) + ((i * 7 + k * 3) % 5) / 50);
const rows = (label, axis, n) => Array.from({ length: n }, (_, i) => ({ label, vector: near(axis, i) }));
const train = [...rows('food', 1, 8), ...rows('travel', 2, 8), ...rows('no-clear-subject', 3, 8)];

describe('learning from vectors', () => {
  it.each(['centroid', 'logreg'])('%s separates the classes, and keeps "no clear subject" silent', (method) => {
    const model = N.learn(method, train);
    expect(model.labels).toEqual(['food', 'no-clear-subject', 'travel']);
    expect(N.answer(model, near(1, 99), 0)).toMatchObject({ label: 'food' });
    expect(N.answer(model, near(2, 99), 0)).toMatchObject({ label: 'travel' });
    expect(N.answer(model, near(3, 99), 0)).toEqual({ reason: 'no-clear-subject' });
    for (const vector of [near(1, 5), near(2, 5)]) expect(model.shares(vector).reduce((a, b) => a + b)).toBeCloseTo(1);
  });
  it('learns the small difference, not the large part every vector shares', () => {
    expect(N.answer(N.learn('logreg', train), near(1, 99), 0).score).toBeGreaterThan(0.9);
  });
  it('gives the same model for the same rows', () => {
    expect(N.learn('logreg', train).weights).toEqual(N.learn('logreg', train).weights);
  });
  it('does not learn a label with too few examples, or an axis with fewer than two labels', () => {
    expect(N.learn('centroid', [...train, ...rows('news', 0, N.MIN_SUPPORT - 1)]).labels).not.toContain('news');
    expect(N.learn('centroid', [...train, ...rows('news', 0, N.MIN_SUPPORT)]).labels).toContain('news');
    expect(N.learn('logreg', [...rows('food', 1, 8), ...rows('news', 0, 1)])).toBeNull();
    expect(N.answer(null, near(1, 1), 0)).toEqual({ reason: 'not-measured' });
  });
  it('stays silent below the accept level', () => {
    const model = N.learn('centroid', train);
    const { score } = N.answer(model, near(1, 1), 0);
    expect(N.answer(model, near(1, 1), score + 0.001)).toEqual({ reason: 'weak-evidence' });
    expect(N.answer(model, near(1, 1), score)).toMatchObject({ label: 'food' });
  });
});

it('describes every topic except the leftover one', () => {
  expect(Object.keys(N.TOPIC_DESCRIPTIONS).sort()).toEqual(TOPIC_IDS.filter((id) => id !== 'other').sort());
});

it('refuses model files that are missing or not the pinned ones', () => {
  const dir = mkdtempSync(join(tmpdir(), 'encoder-'));
  try {
    writeFileSync(join(dir, 'a.json'), 'abc');
    const hash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    expect(() => N.checkFiles(dir, { 'a.json': hash })).not.toThrow();
    expect(() => N.checkFiles(dir, { 'a.json': hash.replace('b', 'c') })).toThrow('not the pinned version');
    expect(() => N.checkFiles(dir, { 'b.json': hash })).toThrow('missing');
    const run = spawnSync(process.execPath, ['scripts/predict-encoder.mjs', dir, '--split', 'dev', '--model', 'multilingual-e5-small', '--models', dir, '--method', 'describe'], { encoding: 'utf8' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('missing');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('pins every candidate by revision and hash, and states a licence', () => {
  for (const spec of Object.values(JSON.parse(readFileSync('scripts/encoder-models.json', 'utf8')))) {
    expect(spec.revision).toMatch(/^[0-9a-f]{40}$/);
    expect(Object.values(spec.files).every((h) => /^[0-9a-f]{64}$/.test(h))).toBe(true);
    expect(spec.license).toMatch(/^(MIT|Apache-2\.0)/);
  }
});

it('is not part of the extension', () => {
  expect(readFileSync('vite.config.ts', 'utf8')).not.toMatch(/encoder/);
});
