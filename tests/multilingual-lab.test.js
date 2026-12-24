// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const { note, items } = JSON.parse(readFileSync('research/multilingual/captions.json', 'utf8'));

describe('the made-up caption set', () => {
  it('says it is made up, and has as many items for development as for the check', () => {
    expect(note).toContain('Fictional');
    const count = (split) => items.filter((i) => i.split === split).length;
    expect([count('development'), count('check')]).toEqual([23, 23]);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });
  it('gives every item three forms, rewrites and edits, in the right script', () => {
    for (const { id, en, hi, roman, same, changed } of items) {
      expect(hi, id).toMatch(/\p{Script=Devanagari}/u);
      for (const text of [en, roman, ...Object.values(same), ...Object.values(changed)]) expect(text, id).not.toMatch(/\p{Script=Devanagari}/u);
      expect(Object.keys(same)).toEqual(expect.arrayContaining(['spelling', 'mixed']));
      expect(Object.keys(changed)).toEqual(expect.arrayContaining(['subject', 'negation']));
    }
  });
  it('never repeats a caption', () => {
    const all = items.flatMap((i) => [i.en, i.hi, i.roman, ...Object.values(i.same), ...Object.values(i.changed)]);
    expect(new Set(all).size).toBe(all.length);
  });
});

import { twins, steadiness } from '../research/multilingual/lib/measure.mjs';
import { splitTags, noZeroWidth } from '../research/multilingual/lib/clean.mjs';

describe('multilingual lab safeguards', () => {
  it('rejects tied nearest neighbours in every direction', () => {
    expect(twins(items.slice(0, 2), () => [1]).mean).toBe(0);
    const first = new Set([items[0].en, items[0].hi, items[0].roman]);
    expect(twins(items.slice(0, 2), (text) => first.has(text) ? [1, 0] : [0, 1]).mean).toBe(100);
  });
  it('separates topic stability from semantic ordering', () => {
    const row = { roman: 'base', same: { spelling: 'rewrite' }, changed: { subject: 'edit' } };
    expect(steadiness([row], () => [1], () => 'same')).toMatchObject({ topicKept: 100, topicMoved: 0, orderRight: 0 });
  });
  it('keeps emoji joiners and uses complete hashtag segmentations', () => {
    expect(noZeroWidth('ka\u200bl 👩‍💻')).toBe('kal 👩‍💻');
    expect(splitTags('#matchday #matchzz', (word) => ({ match: 1, day: 1, matchday: 3 })[word])).toBe('match day matchzz');
  });
});
