import { describe, expect, it } from 'vitest';
import {
  collapseElongation,
  elongationVariants,
  foldRomanised,
  matchText,
  segmentHashtag,
  stemCandidates,
  unifyForms,
} from '../src/shared/text-normalize.ts';
import { classify, FOLD_EXCLUDED } from '../src/shared/classifier.ts';
import { looksHinglish } from '../src/shared/language.ts';

const label = (captionText, hashtags = []) =>
  classify({ captionText, hashtags, audioName: null })?.category ?? null;

describe('unifyForms', () => {
  it('treats nukta, chandrabindu and curly quotes as their plain forms', () => {
    expect(unifyForms('ज़िंदगी')).toBe(unifyForms('जिंदगी'));
    expect(unifyForms('हूँ')).toBe('हूं');
    expect(unifyForms('puppy’s')).toBe("puppy's");
  });
  it('composes decomposed text', () => {
    expect(matchText('Café')).toBe('café');
  });
});

describe('characters nobody can see', () => {
  const inside = (word, ch) => [...word].join(ch);
  it.each([
    ['soft hyphen', '\u00ad'], ['zero-width space', '\u200b'], ['non-joiner', '\u200c'], ['joiner', '\u200d'],
    ['left-to-right mark', '\u200e'], ['word joiner', '\u2060'], ['byte-order mark', '\ufeff'], ['direction isolate', '\u2068'],
  ])('a %s does not hide a word, in a caption or a hashtag', (_, ch) => {
    for (const word of ['cat', 'बिल्ली']) {
      expect(label(`my ${word} is asleep`)).toBe('pets');
      expect(label(`my ${inside(word, ch)} is asleep`)).toBe('pets');
      expect(label(`my ${word}${ch} is asleep`)).toBe('pets');
    }
    expect(label('look', [inside('cat', ch)])).toBe('pets');
    expect(label(`look #${inside('cat', ch)}`)).toBe('pets');
  });
  it('keep holding an emoji together', () => {
    for (const emoji of ['👩\u200d🍳', '❤\ufe0f\u200d🔥', '👨\u200d👩\u200d👧', '🏳\ufe0f\u200d🌈']) expect(matchText(`dinner ${emoji}`)).toBe(`dinner ${emoji}`);
  });
  it('are removed in one pass, however many there are', () => {
    const started = performance.now();
    expect(matchText(`क${'ि\u200d'.repeat(15_000)}`)).toHaveLength(15_001);
    expect(performance.now() - started).toBeLessThan(500);
  });
  it('do not join two words that have a space', () => {
    expect(matchText('sad \u200b song')).toBe('sad song');
  });
});

describe('elongation', () => {
  it('collapses runs of three or more letters to one and two', () => {
    expect(elongationVariants('saaad')).toEqual(['sad', 'saad']);
    expect(elongationVariants('goooood')).toEqual(['god', 'good']);
    expect(elongationVariants('happy')).toEqual([]);
    expect(collapseElongation(' sooo sad ', 1)).toBe(' so sad ');
  });
});

describe('stemCandidates', () => {
  it('proposes inflectional stems', () => {
    expect(stemCandidates('stressful')).toContain('stress');
    expect(stemCandidates('sadness')).toContain('sad');
    expect(stemCandidates('loneliness')).toContain('lonely');
    expect(stemCandidates('dancing')).toContain('dance');
    expect(stemCandidates('running')).toContain('run');
    expect(stemCandidates('puppies')).toContain('puppy');
    expect(stemCandidates('movies')).toContain('movie');
    expect(stemCandidates('watches')).toContain('watch');
    expect(stemCandidates("puppy's")).toContain('puppy');
  });
  it('does not strip -ly or -er, and leaves short words alone', () => {
    expect(stemCandidates('lovely')).not.toContain('love');
    expect(stemCandidates('player')).not.toContain('play');
    expect(stemCandidates('cats')).toEqual([]);
    expect(stemCandidates('glass')).not.toContain('glas');
  });
});

describe('foldRomanised', () => {
  it('gives common spellings of one word the same key', () => {
    for (const [a, b] of [
      ['udaas', 'udas'],
      ['udaaas', 'udaas'],
      ['gussa', 'ghussa'],
      ['akela', 'akelaa'],
      ['tanhai', 'tanhaai'],
      ['pyaar', 'pyar'],
      ['toot', 'tut'],
      ['dhoka', 'dhokha'],
    ]) {
      expect(foldRomanised(a)).toBe(foldRomanised(b));
    }
  });
});

describe('segmentHashtag', () => {
  const known = (part) => ['meal', 'prep', 'sad', 'status', 'dance', 'video'].includes(part);
  it('splits a compound only when every part is known', () => {
    expect(segmentHashtag('mealprep', known)).toEqual(['meal', 'prep']);
    expect(segmentHashtag('sadstatus', known)).toEqual(['sad', 'status']);
    expect(segmentHashtag('sadhguru', known)).toBeNull();
    expect(segmentHashtag('sadx', known)).toBeNull();
  });
});

describe('classification with normalised matching (lexicon v16)', () => {
  it('reads the Hindi and Hinglish probes that exact matching missed', () => {
    expect(label('udas')).toBe('sad');
    expect(label('udaaas')).toBe('sad');
    expect(label('ghussa')).toBe('angry');
    expect(label('akelaa')).toBe('sad');
    expect(label('tanhaai')).toBe('sad');
    expect(label('so saaad')).toBe('sad');
    expect(label('dil toot gaya')).toBe('breakup');
    expect(label('dil tut gaya')).toBe('breakup');
    expect(label('दिल टूट गया')).toBe('breakup');
    expect(label('ज़िंदगी बहुत उदास है')).toBe('sad');
  });

  it('reads inflected and possessive English forms', () => {
    expect(label('A stressful week waiting for results')).toBe('anxious');
    expect(label("A puppy's first walk")).toBe('pets');
    expect(label('Trailer for the new movies this week')).toBe('entertainment');
  });

  it('reads compound hashtags through known parts only', () => {
    expect(label('Sunday', ['mealprep'])).toBe('food');
    expect(label('Morning thoughts', ['sadhguru'])).toBe('neutral');
  });

  it('does not read English words as Hindi terms', () => {
    // Each of these folds onto a romanised term's key.
    for (const word of FOLD_EXCLUDED) expect(label(`A ${word} at the park`)).not.toMatch(/angry|sad|food/);
    expect(label('Feeding the goose at the lake')).not.toBe('angry');
    expect(label('What a lovely outfit')).toBe('fashion');
    expect(label('A good player never quits')).not.toBe('gaming');
  });

  it('keeps exact matches meaning what they did', () => {
    // "goals" is a motivational word; its stem must not add a sports vote.
    expect(label('Weekly goals check-in')).toBe('motivational');
  });
});

describe('looksHinglish', () => {
  it('needs two function words, or one beside a romanised Hindi word', () => {
    expect(looksHinglish('bahut udaas')).toBe(true);
    expect(looksHinglish('Bas aise hi, window ke paas')).toBe(true);
    expect(looksHinglish('ki')).toBe(false);
    expect(looksHinglish('udaas')).toBe(false);
    expect(looksHinglish('the main thing to me')).toBe(false);
  });
});
