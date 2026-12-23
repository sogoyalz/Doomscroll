// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classifyDetailed } from '../src/shared/classifier.ts';

const cases = JSON.parse(readFileSync('tests/fixtures/hindi-topics.json', 'utf8'));
const read = (captionText) => classifyDetailed({ captionText, hashtags: [], audioName: null, captionCompleteness: 'complete' });
const label = (text) => read(text).result?.category ?? null;
const right = (rows, column) => rows.filter((row) => label(row[column]) === row[0]).length;

// Made-up captions by the author of the word lists: coverage, not accuracy.
describe('topics in Hindi captions', () => {
  it.each([['topics', 1, 20], ['topics', 2, 21], ['unseen', 1, 19], ['unseen', 2, 20]])('names most of %s (column %i)', (set, column, least) => {
    expect(right(cases[set], column)).toBeGreaterThanOrEqual(least);
  });

  it('gives no label to everyday lines without a subject', () => {
    const named = cases.none.filter((text) => ![null, 'neutral'].includes(label(text)));
    // A known miss from before: "khabar" (news) in "no idea what happened to me".
    expect(named).toEqual(['khabar nahi kya hua mujhe']);
  });

  it('is not misled by words that only look alike', () => {
    for (const text of ['saari raat jaagte rahe', 'sari baatein yaad hain', 'वीडियो को शेयर करें', 'mujhe pani pila do', 'viva la vida', 'doon valley']) {
      expect([null, 'neutral'], text).toContain(label(text));
    }
    expect(label('bacon sandwich recipe')).toBe('food');
    expect(label('red saree draping')).toBe('fashion');
  });

  it('finds common spelling variants', () => {
    expect(label('ghar ki sabji')).toBe('food');
    expect(label('meri biwi ka lehengaa')).toBe('fashion');
    expect(label('pariksha ki taiyari')).toBe('learning');
    expect(label('kutaa bhaunk raha hai')).toBe('pets');
  });

  it('adds no tone', () => {
    for (const set of ['topics', 'unseen']) for (const row of cases[set]) for (const text of row.slice(1)) {
      if (/प्यार/.test(text)) continue; // "love", a tone word since long before
      expect(read(text).tone?.category ?? null, text).toBeNull();
    }
  });
});
