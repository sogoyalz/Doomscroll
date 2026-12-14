// Text repetition without categories (Doomscroll 2.0, stage E).
import { describe, it, expect } from 'vitest';
import {
  cosine,
  NEAR_DUPLICATE,
  SIMILAR,
  summarizeSimilarity,
  textVector,
} from '../src/shared/similarity.ts';
import { describeUnderstanding } from '../src/options/Sessions.tsx';

const reel = (captionText, hashtags = []) => ({ captionText, hashtags });

describe('textVector', () => {
  it('returns null when there is too little text to compare', () => {
    expect(textVector(null, [])).toBeNull();
    expect(textVector('😂', [])).toBeNull();
    expect(textVector('#fyp #viral', [])).toBeNull();
  });

  it('is normalised', () => {
    const { vector } = textVector('celebrity feud gets worse after the interview', []);
    expect(cosine(vector, vector)).toBeCloseTo(1, 5);
  });

  it('scores a lightly edited caption as a near duplicate', () => {
    const a = textVector('Part 2 of the celebrity feud everyone is talking about', ['drama', 'feud']);
    const b = textVector('PART 2 of the celebrity feud everyone is talking about!!', ['drama', 'feud']);
    expect(cosine(a.vector, b.vector)).toBeGreaterThanOrEqual(NEAR_DUPLICATE);
  });

  it('keeps unrelated captions apart', () => {
    const a = textVector('easy pasta recipe with garlic and butter', ['recipe']);
    const b = textVector('my first marathon training week, long run done', ['running']);
    expect(cosine(a.vector, b.vector)).toBeLessThan(0.2);
  });

  it('partly matches spelling variants through character trigrams', () => {
    const a = textVector('pyaar dosti zindagi', []);
    const b = textVector('pyar dosti zindgi', []);
    const c = textVector('cricket match highlights today', []);
    expect(cosine(a.vector, b.vector)).toBeGreaterThan(cosine(a.vector, c.vector));
  });

  it('ignores the soundtrack entirely', () => {
    // textVector takes no audio argument: a trending song shared by unrelated
    // reels must not make them look alike.
    expect(textVector.length).toBe(2);
  });
});

describe('summarizeSimilarity', () => {
  it('finds a run of the same story told by different captions', () => {
    const feud = [
      reel('the celebrity feud just got worse, new interview drama', ['feud', 'drama']),
      reel('celebrity feud update: the interview drama explained', ['feud', 'drama']),
      reel('everyone is talking about the celebrity feud interview', ['feud']),
      reel('the feud drama continues after that interview', ['drama', 'feud']),
    ];
    const summary = summarizeSimilarity([reel('easy pasta recipe tonight', ['food']), ...feud]);
    expect(summary.longestSimilarRun).toBeGreaterThanOrEqual(3);
    expect(summary.currentSimilarRun).toBe(summary.longestSimilarRun);
  });

  it('does not invent repetition from a varied feed', () => {
    const varied = [
      reel('easy pasta recipe with garlic', ['recipe']),
      reel('marathon training long run', ['running']),
      reel('new phone camera review', ['tech']),
      reel('goa beach sunset trip', ['travel']),
      reel('cat knocks a glass off the table', ['cats']),
      reel('cricket world cup final highlights', ['cricket']),
    ];
    const summary = summarizeSimilarity(varied);
    expect(summary.longestSimilarRun).toBe(0);
    expect(summary.nearDuplicates).toBe(0);
    expect(summary.diversity).toBeGreaterThan(0.8);
  });

  it('never counts missing text as repetition, and long gaps end a run', () => {
    const same = reel('the celebrity feud interview drama explained', ['feud']);
    const gap = reel(null);
    const summary = summarizeSimilarity([same, same, gap, gap, gap, same]);
    expect(summary.unreadable).toBe(3);
    // Two before the gap; the third is compared with nothing after three unknowns.
    expect(summary.longestSimilarRun).toBe(2);
    expect(summary.currentSimilarRun).toBe(0);
  });

  it('reports diversity as unknown below five comparable reels', () => {
    expect(summarizeSimilarity([reel('a b c d'), reel('e f g h')]).diversity).toBeNull();
  });

  it('uses provisional thresholds that keep near-duplicate above similar', () => {
    expect(NEAR_DUPLICATE).toBeGreaterThan(SIMILAR);
  });
});

describe('describeUnderstanding', () => {
  const session = (over) => ({
    id: 's',
    startedAt: 0,
    endedAt: 1,
    reelCount: 10,
    totalDurationMs: 1,
    bands: [],
    longestRun: null,
    analysis: { classified: 6, 'no-recognized-topic': 3, 'missing-metadata': 1 },
    similarity: null,
    ...over,
  });

  it('states coverage and the reasons, with no neutral', () => {
    const text = describeUnderstanding(session());
    expect(text).toContain('Classified 6 of 10 reels.');
    expect(text).toContain('topic not recognized 3');
    expect(text).toContain('no text to analyze 1');
    expect(text).not.toMatch(/neutral/i);
    expect(text).toContain('not available');
  });

  it('labels text similarity as experimental', () => {
    const text = describeUnderstanding(
      session({ similarity: { readable: 8, unreadable: 2, nearDuplicates: 1, longestSimilarRun: 4, currentSimilarRun: 0, diversity: 0.5 } }),
    );
    expect(text).toContain('Up to 4 reels in a row had closely matching text (experimental).');
  });
});
