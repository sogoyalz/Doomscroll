// Incomplete metadata must not produce confident labels (sprint 2).
//
// Instagram collapses long captions to a first line and a "… more" control.
// What the extension read is then a sample of the caption, and the hidden
// rest can negate or reframe it. A song title alone was not written by the
// creator at all.
import { describe, expect, it } from 'vitest';
import {
  classify,
  TRUNCATED_CONFIDENCE,
  UNAUTHORED_CONFIDENCE_CAP,
} from '../src/shared/classifier.ts';
import { classifyReel } from '../src/background/classify.ts';
import { detectPattern, MIN_BASELINE_DAYS } from '../src/shared/patterns.ts';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.ts';
import { localDateKey, startOfLocalDayBefore } from '../src/shared/time.ts';

const read = (captionText, captionCompleteness, extra = {}) =>
  classify({ captionText, hashtags: [], audioName: null, captionCompleteness, ...extra });

describe('truncated captions', () => {
  it('does not take an emotional label from a weak first line', () => {
    expect(read('feeling so sad today', 'complete')?.category).toBe('sad');
    // "…that the sale ends Sunday" could follow. Unknown, not sad, not neutral.
    expect(read('feeling so sad today', 'truncated')).toBeNull();
  });

  it('does not rescue a below-floor emotional read', () => {
    expect(read('so heartbroken and lonely tonight', 'complete')?.category).toBe('breakup');
    expect(read('so heartbroken and lonely tonight', 'truncated')).toBeNull();
  });

  it('falls back to a visible topic rather than an emotion', () => {
    const result = read('quick dal recipe so sad', 'truncated');
    expect(result.category).toBe('food');
  });

  it('calls a first line with nothing recognisable unknown, not neutral', () => {
    expect(read('watch till the end', 'complete')).toMatchObject({ category: 'neutral' });
    expect(read('watch till the end', 'truncated')).toBeNull();
  });

  it('keeps a corroborated label but at reduced confidence', () => {
    const full = classify({ captionText: 'new video', hashtags: ['sad'], audioName: null });
    const cut = classify({
      captionText: 'new video',
      hashtags: ['sad'],
      audioName: null,
      captionCompleteness: 'truncated',
    });
    expect(cut.category).toBe('sad');
    expect(cut.confidence).toBeCloseTo(full.confidence * TRUNCATED_CONFIDENCE);
  });

  it('treats older history with no completeness field exactly as before', () => {
    for (const caption of ['feeling so sad today', 'watch till the end', 'quick dal recipe so sad']) {
      expect(read(caption, undefined)).toEqual(read(caption, 'complete'));
    }
  });

  it('applies when classifying a stored or delivered event', async () => {
    const event = {
      captionText: 'feeling so sad today',
      hashtags: [],
      audioName: null,
      captionCompleteness: 'truncated',
    };
    expect(await classifyReel(event)).toBeNull();
    expect((await classifyReel({ ...event, captionCompleteness: 'complete' }))?.category).toBe('sad');
  });
});

describe('nothing authored', () => {
  it('caps a label that rests on the soundtrack title alone', () => {
    const result = classify({
      captionText: null,
      hashtags: [],
      audioName: 'Lonely Heartbreak Sad Crying Tears',
      captionCompleteness: 'missing',
    });
    expect(result.confidence).toBeLessThanOrEqual(UNAUTHORED_CONFIDENCE_CAP);
  });

  it('does not cap a label the creator wrote', () => {
    const result = classify({ captionText: 'new video', hashtags: ['sad'], audioName: null });
    expect(result.confidence).toBeGreaterThan(UNAUTHORED_CONFIDENCE_CAP);
  });
});

describe('effect on detection', () => {
  it('leaves unknown truncated reels out of the window instead of counting them as sad', () => {
    const now = new Date(2026, 7, 20, 15).getTime();
    const baseline = Array.from({ length: MIN_BASELINE_DAYS }, (_, i) => ({
      date: localDateKey(startOfLocalDayBefore(now, i + 1)),
      totalReels: 60,
      categoryBreakdown: { joyful: 40, sad: 8, motivational: 12 },
    }));
    const config = {
      windowSize: DEFAULT_SETTINGS.patternWindowSize,
      dominantThreshold: DEFAULT_SETTINGS.patternDominantThreshold,
      baselineMultiplier: DEFAULT_SETTINGS.patternBaselineMultiplier,
      watchedCategories: DEFAULT_SETTINGS.watchedCategories,
    };
    // Ten reels whose visible first line says "so sad", hidden rest unknown.
    const window = Array.from({ length: 10 }, (_, i) => ({
      id: `t${i}`,
      category: read('feeling so sad today', 'truncated')?.category ?? null,
    }));
    const result = detectPattern(window, baseline, config, now);
    expect(result.detected).toBe(false);
    expect(result.reason).toBe('insufficient-window-sample');
  });
});
