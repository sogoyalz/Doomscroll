import { describe, expect, it } from 'vitest';
import { ABSTAIN, bootstrapCI, classificationReport, cohensKappa, wilson } from '../scripts/lib/metrics.mjs';

const rep = (pairs, opts) => classificationReport(pairs.map(([gold, predicted]) => ({ gold, predicted })), opts);

describe('evaluation metrics', () => {
  it('Wilson interval matches the audit figure for 42/48', () => {
    const [lo, hi] = wilson(42, 48);
    expect(lo).toBeCloseTo(0.753, 3);
    expect(hi).toBeCloseTo(0.9414, 3);
    expect(wilson(0, 0)).toBeNull();
  });

  it('computes per-class precision/recall/F1 and macro/micro averages', () => {
    const r = rep([['a', 'a'], ['a', 'a'], ['a', 'b'], ['b', 'b'], ['b', 'a'], ['c', 'c']]);
    expect(r.accuracy).toBeCloseTo(4 / 6);
    expect(r.perClass.a).toMatchObject({ tp: 2, fp: 1, fn: 1, support: 3 });
    expect(r.perClass.a.precision).toBeCloseTo(2 / 3);
    expect(r.perClass.b.recall).toBeCloseTo(1 / 2);
    expect(r.macroF1).toBeCloseTo((2 / 3 + 1 / 2 + 1) / 3);
    expect(r.microF1).toBeCloseTo(4 / 6); // single-label: micro-F1 = accuracy
    expect(r.balancedAccuracy).toBeCloseTo((2 / 3 + 1 / 2 + 1) / 3);
  });

  it('separates abstentions and reports coverage', () => {
    const r = rep([['a', 'a'], ['a', ABSTAIN], ['b', ABSTAIN], ['b', 'b']]);
    expect(r.coverage).toBe(0.5);
    expect(r.abstentionRate).toBe(0.5);
    expect(r.accuracy).toBe(0.5);
    expect(r.perClass[ABSTAIN]).toBeUndefined();
  });

  it('reports the charged/not-charged binary question', () => {
    const r = rep([['sad', 'sad'], ['sad', 'neutral'], ['neutral', 'sad'], ['neutral', 'neutral'], ['food', 'food']], { charged: ['sad'] });
    expect(r.charged.precision).toBeCloseTo(0.5);
    expect(r.charged.recall).toBeCloseTo(0.5);
    expect(r.charged.falsePositiveRate).toBeCloseTo(1 / 3);
    expect(r.charged.support).toBe(2);
  });

  it('defines empty input instead of producing NaN', () => {
    const r = rep([]);
    expect(r.accuracy).toBeNull();
    expect(r.macroF1).toBeNull();
    expect(bootstrapCI([], () => 1)).toBeNull();
  });

  it("Cohen's kappa matches a textbook example and excludes blanks", () => {
    // 20 yes/yes, 5 yes/no, 10 no/yes, 15 no/no → po 0.7, pe 0.5, κ 0.4
    const a = [...Array(20).fill('y'), ...Array(5).fill('y'), ...Array(10).fill('n'), ...Array(15).fill('n'), 'y'];
    const b = [...Array(20).fill('y'), ...Array(5).fill('n'), ...Array(10).fill('y'), ...Array(15).fill('n'), ''];
    const k = cohensKappa(a, b);
    expect(k.kappa).toBeCloseTo(0.4, 10);
    expect(k.n).toBe(50);
    expect(k.excluded).toBe(1);
  });

  it('bootstrap CI is seeded and brackets the point estimate', () => {
    const pairs = Array.from({ length: 60 }, (_, i) => ({ gold: 'a', predicted: i % 4 ? 'a' : 'b' }));
    const stat = (s) => classificationReport(s).accuracy;
    const one = bootstrapCI(pairs, stat, { iterations: 500, seed: 3 });
    expect(bootstrapCI(pairs, stat, { iterations: 500, seed: 3 })).toEqual(one);
    expect(one[0]).toBeLessThan(0.75);
    expect(one[1]).toBeGreaterThan(0.75);
  });
});
