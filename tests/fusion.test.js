import { expect, it } from 'vitest';
import { balanceText, cleanSpeech, fuseText, hindiHint } from '../src/shared/fusion.ts';

it('recognizes Hindi hints and suppresses stock speech', () => {
  expect(hindiHint('आज हम घर पर खाना बनाएंगे')).toBe(true);
  expect(cleanSpeech('धन्यवाद।')).toBe('');
  expect(cleanSpeech('आज gym में workout करेंगे')).toContain('workout');
});
it('keeps complementary evidence once', () => {
  const input = { captionText: 'Food today', hashtags: [], screenText: 'FOOD TODAY!' };
  expect(fuseText(input, 'A quick meal for TWO!', 'a quick meal for two')).toEqual({
    screenText: 'a quick meal for two',
    sources: ['speech'],
  });
  expect(fuseText(input, 'गरम नाश्ता', 'easy meal').sources).toEqual(['speech', 'ocr']);
  const text = balanceText(['x'.repeat(900), 'easy meal', 'नाश्ता']);
  expect(text.length).toBe(600);
  expect(text).toContain('easy meal नाश्ता');
});

import { resolveEvidence } from '../src/shared/evidence.ts';
import { classifyDetailed } from '../src/shared/classifier.ts';
import { describeEvent } from '../src/shared/analysis.ts';

it('keeps movie genre ahead of emotional dialogue and a competing model topic', () => {
  const input = {
    captionText: 'Back again 😭',
    hashtags: ['movieedit'],
    audioName: null,
    screenText: 'My mother and father, sister and family are sad and crying',
  };
  const model = {
    category: 'family',
    confidence: 0.86,
    subtags: [],
    details: { engine: 'deberta-nli-q8-v1', topic: 'family', tone: null, status: 'classified' },
  };
  const result = resolveEvidence(input, model, true);
  expect(result.category).toBe('entertainment');
  expect(
    describeEvent({
      ...input,
      category: result.category,
      classificationDetails: result.details,
      mediaReport: { speech: 'read', ocr: 'empty' },
    }).topic,
  ).toBe('entertainment');
});
it('isolated weak speech cannot invent food, even after a subtitle echo', () => {
  const input = {
    captionText: 'What do you think?',
    hashtags: [],
    audioName: null,
    screenText: 'eat now\neat again',
  };
  expect(classifyDetailed(input).scores.find((c) => c.category === 'food').score).toBe(1);
  expect(resolveEvidence(input, null, true).category).toBe('neutral');
  expect(fuseText({ ...input, screenText: null }, 'eat', '').sources).toEqual([]);
});
it('retains specific event and genre cues, including Hindi and romanized captions', () => {
  for (const [captionText, category] of [
    ['Weekend hackathon', 'tech'],
    ['#animatedcomedy', 'comedy'],
    ['आज नाश्ता बनाएंगे', 'food'],
    ['aaj ghar ka khana hai', 'food'],
  ]) {
    expect(
      classifyDetailed({ captionText, hashtags: [], audioName: null }).result?.category,
    ).toBe(category);
  }
});
