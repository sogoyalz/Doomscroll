import { describe, expect, it } from 'vitest';
import { effectiveCategory, isPersonLabel } from '../src/shared/review.ts';
import { summarizeSession } from '../src/shared/insights.ts';
import { reelEventsToCSV } from '../src/shared/csv.ts';

const review = (over) => ({
  method: 'hidden-prediction',
  topic: null,
  tone: null,
  predictedTopic: null,
  predictedTone: null,
  version: 16,
  engine: 'local-rules',
  reviewedAt: 1,
  ...over,
});

describe('effectiveCategory', () => {
  it('maps a review onto one label the way classify() orders them', () => {
    expect(effectiveCategory({ category: 'comedy' })).toBe('comedy');
    expect(effectiveCategory({ category: 'comedy', review: review({ tone: 'sad', topic: 'music' }) })).toBe('sad');
    expect(effectiveCategory({ category: 'neutral', review: review({ topic: 'food' }) })).toBe('food');
    // "Unsure" is not a correction.
    expect(
      effectiveCategory({ category: 'comedy', review: review({ topicAbstention: 'unsure', toneAbstention: 'unsure' }) }),
    ).toBe('comedy');
    // Neither list fits: shown as unrecognised.
    expect(
      effectiveCategory({ category: 'comedy', review: review({ topicAbstention: 'other', toneAbstention: 'other' }) }),
    ).toBe('neutral');
  });

  it('marks only a label that differs from the automatic one as the person’s', () => {
    expect(isPersonLabel({ category: 'food', review: review({ topic: 'food' }) })).toBe(false);
    expect(isPersonLabel({ category: 'neutral', review: review({ topic: 'food' }) })).toBe(true);
    expect(isPersonLabel({ category: 'food' })).toBe(false);
  });

  it('survives a relabel of the automatic category', () => {
    const event = { category: 'neutral', review: review({ topic: 'travel' }) };
    expect(effectiveCategory({ ...event, category: 'learning' })).toBe('travel');
  });
});

describe('corrections in summaries and exports', () => {
  const base = {
    sessionId: 's', startedAt: 0, endedAt: 1, watchDurationMs: 1000, captionText: 'x', hashtags: [],
    audioName: null, authorHandle: null, categoryConfidence: 0.5, subtags: [], reelShortcode: 'Dbv6giIR-kt',
  };
  const events = [
    { ...base, id: 'a', category: 'neutral', review: review({ topic: 'food' }) },
    { ...base, id: 'b', category: 'food' },
  ];

  it('counts the person’s label in session composition', () => {
    const summary = summarizeSession({ id: 's', startedAt: 0, endedAt: 1, reelCount: 2, totalDurationMs: 2000, dominantCategory: null }, events);
    const total = summary.bands.reduce((sum, band) => sum + band.count, 0);
    expect(total).toBe(2);
    expect(summary.bands).toHaveLength(1);
  });

  it('exports the effective label beside the stored one', () => {
    const [header, row] = reelEventsToCSV([events[0]]).split('\n');
    expect(header.split(',').at(-1)).toBe('effectiveCategory');
    expect(row.endsWith(',"food"')).toBe(true);
    expect(row).toContain(',"neutral",');
  });
});
