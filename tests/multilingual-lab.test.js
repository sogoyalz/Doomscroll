// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const { note, items } = JSON.parse(readFileSync('research/multilingual/captions.json', 'utf8'));

describe('the made-up caption set', () => {
  it('says it is made up, and has as many items for development as for the check', () => {
    expect(note).toContain('Fictional');
    const count = (split) => items.filter((i) => i.split === split).length;
    expect([count('development'), count('check')]).toEqual([22, 22]);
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
