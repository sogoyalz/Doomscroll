// Supervised baseline infrastructure (Doomscroll 2.0, Phase 8).
import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  featureCounts,
  predict,
  softmax,
  validateModel,
  vectorize,
  LINEAR_MODEL_FORMAT,
  DEFAULT_FEATURES,
} from '../src/shared/linear-model.ts';

const tiny = () => ({
  format: LINEAR_MODEL_FORMAT,
  labels: ['food', 'tech'],
  features: DEFAULT_FEATURES,
  vocabulary: { 'w:recipe': 0, 'w:phone': 1, 't:food': 2 },
  idf: [1, 1, 1],
  weights: [
    [3, -3, 2],
    [-3, 3, -2],
  ],
  bias: [0, 0],
  temperature: 1,
});

describe('featureCounts', () => {
  it('uses words, bigrams, hashtags and character n-grams, never audio', () => {
    const counts = featureCounts({ captionText: 'Easy recipe #food', hashtags: ['dinner'] });
    expect(counts.get('w:recipe')).toBe(1);
    expect(counts.get('b:easy recipe')).toBe(1);
    expect(counts.get('t:food')).toBe(1);
    expect(counts.get('t:dinner')).toBe(1);
    expect(counts.get('c:<re')).toBe(1);
    expect([...counts.keys()].some((k) => k.includes('audio'))).toBe(false);
  });

  it('drops reach tags like any other classifier input', () => {
    expect(featureCounts({ captionText: null, hashtags: ['fyp', 'viral'] }).size).toBe(0);
  });
});

describe('predict', () => {
  it('scores with a sparse dot product and softmax', () => {
    const p = predict(tiny(), { captionText: 'quick recipe', hashtags: ['food'] });
    expect(p.label).toBe('food');
    expect(p.probability).toBeGreaterThan(0.9);
    expect(p.margin).toBeGreaterThan(0.8);
  });

  it('abstains below the acceptance threshold rather than guessing', () => {
    const p = predict(tiny(), { captionText: 'recipe phone', hashtags: [] }, 0.9);
    expect(p.label).toBeNull();
  });

  it('says when nothing in the input is known to the model', () => {
    expect(predict(tiny(), { captionText: 'zzz qqq', hashtags: [] })).toMatchObject({
      label: null,
      outOfVocabulary: true,
    });
  });

  it('normalises vectors and keeps softmax a distribution', () => {
    const v = vectorize(new Map([['w:recipe', 3], ['w:phone', 1]]), tiny().vocabulary, tiny().idf);
    expect([...v.values()].reduce((s, x) => s + x * x, 0)).toBeCloseTo(1, 10);
    expect(softmax([1, 2, 3]).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(softmax([1, 2], 1000)[0]).toBeCloseTo(0.5, 2);
  });
});

describe('validateModel', () => {
  it('accepts a well-formed model and refuses malformed ones', () => {
    expect(validateModel(tiny())).toBeTruthy();
    expect(() => validateModel({ ...tiny(), weights: [[1]] })).toThrow();
    expect(() => validateModel({ ...tiny(), vocabulary: { x: 99 } })).toThrow();
    expect(() => validateModel({ ...tiny(), temperature: 0 })).toThrow();
  });
});

describe('train-text-baseline', () => {
  const row = (id, split, captionText, goldCategory, extra = {}) => ({
    id, split, captionText, hashtags: '', audioName: '', goldCategory, annotator: 'test-synthetic', ...extra,
  });

  it('refuses a split where test rows duplicate training rows', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ds-train-'));
    const file = join(dir, 'leaky.json');
    writeFileSync(file, JSON.stringify([
      row('a', 'dev', 'easy pasta recipe tonight', 'food'),
      row('b', 'dev', 'new phone camera review', 'tech'),
      row('c', 'test', 'easy pasta recipe tonight', 'food'),
    ]));
    const result = spawnSync('node', ['scripts/train-text-baseline.mjs', file], { encoding: 'utf8' });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/Leakage/);
    expect(result.stderr).not.toMatch(/pasta/);
  });

  it('trains, compares with the rules and stamps synthetic data', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ds-train-'));
    const file = join(dir, 'clean.json');
    const out = join(dir, 'report.json');
    const model = join(dir, 'model.json');
    writeFileSync(file, JSON.stringify([
      row('a', 'dev', 'easy pasta recipe tonight', 'food'),
      row('b', 'dev', 'new phone camera review', 'tech'),
      row('c', 'dev', 'butter chicken recipe at home', 'food'),
      row('d', 'dev', 'laptop unboxing and review', 'tech'),
      row('e', 'test', 'quick recipe for dal', 'food'),
      row('f', 'test', 'best phone under budget review', 'tech'),
    ]));
    execFileSync('node', ['scripts/train-text-baseline.mjs', file, '--json', out, '--export', model]);
    const report = JSON.parse(readFileSync(out, 'utf8'));
    expect(report.stamp).toMatch(/^SYNTHETIC/);
    expect(Object.keys(report.results)).toEqual(['majorityClass', 'rules', 'logreg', 'svm', 'nb']);
    // Two classes, two words apart: a working linear SVM separates them. The
    // unregularised 1/(λt) bias step predicted one class for everything.
    expect(report.results.svm.accuracy).toBe(1);
    expect(report.support).toEqual({ food: { train: 2, test: 1 }, tech: { train: 2, test: 1 } });
    expect(report.notes.join(' ')).toMatch(/fewer than 20 training rows/);
    expect(report.results.logreg.n).toBe(2);
    expect(validateModel(JSON.parse(readFileSync(model, 'utf8'))).labels).toEqual(['food', 'tech']);
  });
});
