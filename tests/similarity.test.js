// Text repetition without categories (Doomscroll 2.0, stage E).
import { describe, it, expect } from 'vitest';
import {
  cosine,
  NEAR_DUPLICATE,
  SIMILAR,
  similarity,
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

  it('computes exactly the dense cosine from the non-zero entries alone', () => {
    const texts = [
      ['Part 2 of the celebrity feud everyone is talking about', ['drama']],
      ['easy pasta recipe with garlic and butter', ['recipe']],
      ['pyaar dosti zindagi', []],
      ['dil toot gaya yaar', ['sad']],
      ['my first marathon training week', ['running', 'fitness']],
    ].map(([text, tags]) => textVector(text, tags));
    for (const a of texts) {
      expect(a.nonZero.length).toBeLessThan(200);
      for (const b of texts) expect(similarity(a, b)).toBe(cosine(a.vector, b.vector));
    }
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

describe('clusterReels', () => {
  it('names a group of reels sharing a hashtag and ignores unrelated ones', async () => {
    const { clusterReels } = await import('../src/shared/similarity.ts');
    const themes = clusterReels([
      reel('Last over drama in the IPL final', ['cricket', 'ipl']),
      reel('IPL final last over: six to win', ['cricket', 'ipl']),
      reel('That IPL final last over again', ['cricket', 'ipl']),
      reel('Making pasta from scratch tonight', ['recipe']),
      reel('My cat ignoring me again', ['cats']),
      reel(null, []),
    ]);
    expect(themes).toEqual([{ label: '#cricket', size: 3 }]);
  });

  it('names an untagged group by a word the classifier knows when shared words tie', async () => {
    const { clusterReels } = await import('../src/shared/similarity.ts');
    const same = (text) => [reel(text), reel(text), reel(text)];
    // Alphabetical order alone would name these "again" and "easy".
    expect(clusterReels(same('crying again tonight, feeling so lonely'))).toEqual([{ label: 'crying', size: 3 }]);
    expect(clusterReels(same('easy paneer recipe at home'))).toEqual([{ label: 'paneer', size: 3 }]);
  });

  it('reports nothing below three alike reels, and null without comparable text', async () => {
    const { clusterReels } = await import('../src/shared/similarity.ts');
    expect(clusterReels([reel('exam stress again tonight', ['exams']), reel('exam stress before results', ['exams'])])).toEqual([]);
    expect(clusterReels([reel(null, []), reel('😂', [])])).toBeNull();
  });
});

describe('concentrationOf', () => {
  it('reports the top label and the effective number of kinds, leaving neutral out', async () => {
    const { concentrationOf } = await import('../src/shared/insights.ts');
    const result = concentrationOf(['sad', 'sad', 'sad', 'comedy', 'comedy', 'comedy', null, 'neutral']);
    expect(result).toMatchObject({ topCategory: 'comedy', topShare: 0.5, classified: 6 });
    expect(result.effectiveCategories).toBeCloseTo(2, 10);
    expect(concentrationOf(['sad', 'sad', 'sad', 'sad', 'sad']).effectiveCategories).toBeCloseTo(1, 10);
    expect(concentrationOf(['sad', 'sad', null, 'neutral'])).toBeNull();
  });

  it('is described in plain words with its sample size', () => {
    const text = describeUnderstanding({
      id: 's', startedAt: 0, endedAt: 1, reelCount: 10, totalDurationMs: 1, bands: [], longestRun: null,
      analysis: { classified: 8 }, similarity: null,
      themes: [{ label: '#cricket', size: 4 }],
      concentration: { topCategory: 'sports', topShare: 0.625, effectiveCategories: 2.4, classified: 8 },
    });
    expect(text).toContain('Repeated themes: #cricket (4 reels) (experimental).');
    expect(text).toContain('Most common label: sports, 63% of 8 reels with a recognised label; about 2 kinds of content in all.');
  });
});
