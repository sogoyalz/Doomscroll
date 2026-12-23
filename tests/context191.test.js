import { expect, it } from 'vitest';
import { resolveEvidence } from '../src/shared/evidence.ts';
import { describeEvent } from '../src/shared/analysis.ts';
import { hindiHint } from '../src/shared/fusion.ts';
import { diagnosticCSV } from '../src/options/Inspector.tsx';

const model = (topic) => ({
  category: topic,
  confidence: 0.91,
  subtags: [],
  details: { engine: 'deberta-nli-q8-v1', status: 'classified', topic, tone: null },
});
const page = (captionText, hashtags = []) => ({ captionText, hashtags, audioName: null });

it('disambiguates praise and animals without suppressing real farm content', () => {
  expect(resolveEvidence(page('my goat', ['comicverse']), model('pets')).category).toBe(
    'entertainment',
  );
  expect(resolveEvidence(page('he is the GOAT'), model('pets')).category).not.toBe('pets');
  expect(resolveEvidence(page('my goat on the farm'), model('pets')).category).toBe('pets');
});
it('keeps flirting as the topic beside romantic tone', () => {
  const input = page(
    'And he came to see me off till the boarding gate and airbus😭🥀 (airport flirting, airport romance, storytime, stranger flirting)',
  );
  const result = resolveEvidence(input, model('travel'));
  expect(
    describeEvent({
      ...input,
      category: result.category,
      classificationDetails: result.details,
    }),
  ).toMatchObject({ topic: 'relationships', tone: 'romantic' });
});
it('keeps decorative celebration separate from movie topics', () => {
  expect(resolveEvidence(page('Avengers Doomsday 🎉', ['thorodinson']), null).category).toBe(
    'entertainment',
  );
  expect(resolveEvidence(page('new drop 🎉'), model('music')).category).toBe('music');
});
it('recognizes short Hindi cues and written topics', () => {
  expect(hindiHint('ek galti?')).toBe(true);
  expect(hindiHint('ek')).toBe(false);
  expect(resolveEvidence(page('फिल्म का सीन'), null).category).toBe('entertainment');
});
it('exports variable diagnostic columns safely', () => {
  expect(
    diagnosticCSV(
      [
        { Speech: '=SUM(1)', OCR: 'a,b' },
        { Speech: 'एक गलती', language: 'hi' },
      ],
      true,
    ),
  ).toContain('"\'=SUM(1)","a,b",""');
});

it('uses a closed allowlist for redacted diagnostics even when fields are added', () => {
  const row = {
    observationId: 'view-1',
    Speech: 'private words',
    Caption: 'private',
    OCR: 'private',
    future: 'private',
    reelShortcode: 'private',
    Topic: 'travel',
  };
  expect(diagnosticCSV([row])).toBe('observationId,Topic\n"view-1","travel"');
  expect(diagnosticCSV([row], true)).toContain('private words');
});

it('keeps rejected model dimensions out of accepted topics', () => {
  const event = {
    ...page('a vague thought'),
    category: 'neutral',
    categoryConfidence: 0,
    classificationDetails: model('travel').details,
  };
  expect(describeEvent(event)).toMatchObject({
    topic: null,
    tone: null,
    toneStatus: 'unknown',
  });
});
