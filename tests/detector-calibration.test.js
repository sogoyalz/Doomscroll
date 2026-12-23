// Deterministic null and shift simulations for the shipped detector (DS-RES-002).
// Small versions of scripts/simulate-detector.mjs so a regression in the
// statistics fails CI. Synthetic feeds only — not a claim about real feeds.
import { describe, expect, it } from 'vitest';
import {
  betaBinomialTail,
  concentrationPValue,
  detectPattern,
  DETECTION_ALPHA,
} from '../src/shared/patterns.ts';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.ts';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const MIX = { sad: 0.3, joyful: 0.15, motivational: 0.2, romantic: 0.2, breakup: 0.05, anxious: 0.05, angry: 0.05 };
function feed(charged, sad = MIX.sad) {
  const readable = 0.76;
  const d = { unclassified: 0.24, neutral: readable * (1 - charged) * 0.4, comedy: readable * (1 - charged) * 0.3, music: readable * (1 - charged) * 0.3 };
  const rest = 1 - MIX.sad;
  for (const [c, p] of Object.entries(MIX)) d[c] = readable * charged * (c === 'sad' ? sad : ((1 - sad) * p) / rest);
  return d;
}
function draw(d, r) {
  let x = r() * Object.values(d).reduce((a, b) => a + b, 0);
  for (const [c, p] of Object.entries(d)) if ((x -= p) <= 0) return c;
  return 'neutral';
}
const NOW = Date.UTC(2026, 11, 13, 18);
function baseline(d, r) {
  return Array.from({ length: 14 }, (_, i) => {
    const breakdown = {};
    for (let j = 0; j < 120; j++) {
      const c = draw(d, r);
      breakdown[c] = (breakdown[c] ?? 0) + 1;
    }
    return { date: new Date(NOW - (i + 1) * 86_400_000).toISOString().slice(0, 10), totalReels: 120, totalMinutes: 30, avgReelsPerSec: 0, longestBingeMs: 0, categoryBreakdown: breakdown };
  });
}
const config = {
  windowSize: DEFAULT_SETTINGS.patternWindowSize,
  dominantThreshold: DEFAULT_SETTINGS.patternDominantThreshold,
  baselineMultiplier: DEFAULT_SETTINGS.patternBaselineMultiplier,
  watchedCategories: DEFAULT_SETTINGS.watchedCategories,
};
function sessionsAlarmed({ base, at, sessions, seed, shiftAt = Infinity }) {
  const r = rng(seed);
  let alarmed = 0;
  for (let s = 0; s < sessions; s++) {
    const days = baseline(base, r);
    const events = [];
    for (let i = 0; i < 100; i++) {
      const c = draw(i >= shiftAt ? at : base, r);
      events.unshift({ category: c === 'unclassified' ? null : c });
      const result = detectPattern(events, days, config, NOW);
      if (result.detected && i >= Math.min(shiftAt, 100) - (shiftAt === Infinity ? 100 : 0)) {
        alarmed++;
        break;
      }
    }
  }
  return alarmed / sessions;
}

describe('beta-binomial tail', () => {
  it('has the right edge cases', () => {
    expect(betaBinomialTail(0, 10, 2, 3)).toBe(1);
    expect(betaBinomialTail(11, 10, 2, 3)).toBe(0);
    // n = 1: P(X ≥ 1) is the prior mean a / (a + b).
    expect(betaBinomialTail(1, 1, 2, 6)).toBeCloseTo(0.25, 10);
  });

  it('approaches the binomial tail as the baseline grows', () => {
    // Binomial(10, 0.3): P(X ≥ 6) = 0.047349...
    expect(betaBinomialTail(6, 10, 0.3 * 1e6, 0.7 * 1e6)).toBeCloseTo(0.04735, 4);
  });

  it('is less surprised by a window when the baseline is thin', () => {
    const thin = concentrationPValue(6, 10, 0.3, 10, 1);
    const thick = concentrationPValue(6, 10, 0.3, 10_000, 1);
    expect(thin).toBeGreaterThan(thick);
  });

  it('multiplies by the number of watched categories, capped at 1', () => {
    const one = concentrationPValue(6, 10, 0.3, 1000, 1);
    expect(concentrationPValue(6, 10, 0.3, 1000, 4)).toBeCloseTo(Math.min(1, one * 4), 12);
    expect(concentrationPValue(1, 10, 0.3, 1000, 4)).toBe(1);
  });
});

// About a second each on an idle computer, several on a busy one.
describe('session-level false alarms on an unchanged feed', { timeout: 60_000 }, () => {
  it.each([
    [0.13, 0.05],
    [0.3, 0.08],
    [0.4, 0.08],
  ])('at %s charged, under %s of 100-reel sessions alarm (seeded)', (charged, limit) => {
    expect(sessionsAlarmed({ base: feed(charged), at: feed(charged), sessions: 200, seed: 7 })).toBeLessThan(limit);
  });

  it('when the significance gate is reached, detected is exactly pValue <= alpha', () => {
    const r = rng(3);
    const days = baseline(feed(0.3), r);
    for (const sad of [3, 5, 7, 9, 12]) {
      const window = Array.from({ length: 30 }, (_, i) => ({
        category: i < sad ? 'sad' : i < sad + 2 ? 'joyful' : 'comedy',
      }));
      const result = detectPattern(window, days, config, NOW);
      if (result.pValue === undefined) continue;
      expect(typeof result.pValue).toBe('number');
      expect(result.detected).toBe(result.pValue <= DETECTION_ALPHA);
      if (!result.detected) expect(result.reason).toBe('not-significant');
    }
  });
});

describe('sensitivity to a real shift', { timeout: 60_000 }, () => {
  it('detects a sudden 13% → 33% charged, sad-dominated shift in most sessions', () => {
    const rate = sessionsAlarmed({ base: feed(0.13), at: feed(0.33, 0.75), sessions: 150, seed: 11, shiftAt: 30 });
    expect(rate).toBeGreaterThan(0.8);
  });
});
