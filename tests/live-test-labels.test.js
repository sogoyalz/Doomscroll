// Labels found wrong in a live test. All captions here are fictional.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classify, classifyDetailed } from '../src/shared/classifier.ts';
import { evidenceCategory } from '../src/shared/reminder-evidence.ts';

const cases = JSON.parse(readFileSync('tests/fixtures/label-fixes.json', 'utf8'));
const input = (captionText) => ({
  captionText, hashtags: [...captionText.matchAll(/#(\w+)/g)].map((m) => m[1]), audioName: null,
});
const label = (text) => classify(input(text))?.category;

describe('live test labels', () => {
  it.each([...cases.dev, ...cases.unseen])('$text', (c) => {
    if (c.not) expect(label(c.text)).not.toBe(c.not);
    else expect(label(c.text)).toBe(c.is);
  });

  it('a black heart gives no tone, beside a topic either', () => {
    const { tone, topic } = classifyDetailed(input('airport outfit 🖤 #aesthetic'));
    expect(tone).toBeNull();
    expect(topic.category).toBe('fashion');
  });

  it('keeps other romantic words when the loved thing is a place', () => {
    expect(label('in love with paris, date night with my person #couple')).toBe('romantic');
  });

  it('needs written breakup words, not only the emoji', () => {
    expect(label('he ate my fries 💔🥀 #relationship')).toBe('romantic');
    expect(label('my person ate my fries 💔🥀')).toBe('romantic');
  });

  it('does not let a stray breakup word beat a love story', () => {
    expect(label('he cheated at cards 💔 our love story 💍 #couple')).toBe('romantic');
  });

  it('a breakup only just ahead of romance is too uncertain for a reminder', () => {
    const { category, confidence } = classify(input('breakup, relatable, couple goals 💔🥀 #breakup #relationship'));
    expect(category).toBe('breakup');
    expect(evidenceCategory({ category, categoryConfidence: confidence })).toBeNull();
  });
});
