import { describe, expect, it } from 'vitest';
import * as classifier from '../src/shared/classifier';
import * as taxonomy from '../src/shared/taxonomy';
import { cut, phraseTopic } from '../research/lab/lib/partial.mjs';

const source = { classifier, taxonomy };
const sample = (captionText) => ({ input: { captionText, hashtags: ['last'], audioName: null } });
const topic = (captionText) => phraseTopic({ captionText, hashtags: [], audioName: null, captionCompleteness: 'truncated' }, source);

describe('partial-caption experiment', () => {
  it('keeps the first words, drops tags that are gone, and marks the caption as cut off', () => {
    const whole = sample('one two three four five six #seven #last');
    expect(cut(whole, 50).input).toEqual({ captionText: 'one two three four', hashtags: [], audioName: null, captionCompleteness: 'truncated' });
    expect(cut(whole, 100).input).toMatchObject({ captionText: whole.input.captionText, hashtags: ['last'], captionCompleteness: 'complete' });
    expect(cut(sample('one'), 25).input.captionText).toBe('one');
  });

  it('accepts a phrase only when nothing else has evidence', () => {
    expect(topic('skin care routine')).toBe('beauty');
    expect(topic('protein every day')).toBeNull();
    expect(topic('plain words about nothing')).toBeNull();
    expect(topic('skin care before the football match')).toBeNull();
    expect(topic('skin care, still heartbroken')).toBeNull();
  });
});
