import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/shared/analysis.ts';
import { classify, classifyDetailed, classifyDimensions } from '../src/shared/classifier.ts';

const WATCHED = ['sad', 'breakup', 'anxious', 'angry'];
const input = (captionText, extra = {}) => ({ captionText, hashtags: [], audioName: null, ...extra });
const label = (caption, extra) => classify(input(caption, extra))?.category ?? null;
const load = (name) => JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'));

describe('literal use of emotional words', () => {
  it.each([
    ['The broken pipe under the sink', 'I feel broken without him', 'sad'],
    ['He left me the last slice', 'He left me and I still check my phone', 'breakup'],
    ['Closure of the main bridge announced', 'I never got closure from him', 'breakup'],
    ['Moving on to step three, add the flour', 'Trying to move on from him', 'breakup'],
    ['She cheated on the maths test', 'He cheated on me after four years', 'breakup'],
    ['Stress test on the new bridge', 'The stress is eating me alive', 'anxious'],
    ['Panic buying before the storm', 'Another panic attack on the train', 'anxious'],
    ['I hate how good this pasta is', 'I hate him for what he did', 'angry'],
    ['Crying at how cute this puppy is', 'Crying alone in my room', 'sad'],
    ['Kamar dard ke liye exercise', 'Dil mein bahut dard hai', 'sad'],
  ])('%s / %s', (literal, genuine, tone) => {
    expect(WATCHED).not.toContain(label(literal));
    expect(label(genuine)).toBe(tone);
  });

  it('keeps the topic when a literal word is set aside', () => {
    expect(label('Dumped the sand out of my shoes after the beach')).toBe('travel');
    expect(label('Home alone is still the best Christmas film')).toBe('entertainment');
    expect(label('Suna hai aaj match hai')).toBe('sports');
  });

  it('applies to every tone reading, and reports the tone as unknown rather than absent', () => {
    const literal = input('The broken pipe under the sink');
    expect(classifyDetailed(literal).tone).toBeNull();
    expect(classifyDimensions(literal).tone).toBeNull();
    expect(analyze(literal)).toMatchObject({ tone: null, toneStatus: 'unknown' });
    // The word that was seen stays visible to an explanation.
    expect(classifyDetailed(literal).scores.find((s) => s.category === 'sad').lexical).toBe(1);
  });

  it('does not let a song title or a decorative emoji take the place of a literal word', () => {
    const audioName = 'Breakup Heartbreak Betrayal';
    expect(label('', { audioName })).toBe('breakup');
    expect(WATCHED).not.toContain(label('Broken zip, fixed', { audioName }));
    expect(WATCHED).not.toContain(label('Lost my keys 😭'));
  });

  it('accepts a matching emoji, a curated tag or a second separate word', () => {
    expect(label('Broken 😔 again')).toBe('sad');
    expect(label('Broken', { hashtags: ['heartbroken'] })).toBe('breakup');
    expect(label('Hurt and alone')).toBe('sad');
    expect(label('Broken.')).toBe('sad');
  });

  it('counts an overlapping phrase once', () => {
    expect(WATCHED).not.toContain(label('He left me two tickets'));
  });

  it('still counts a clear emotional word on its own, even tied with a topic', () => {
    expect(label('Heartbroken')).toBe('breakup');
    expect(label('Anxious before my exam')).toBe('anxious');
  });
});

describe('Hindi "mat"', () => {
  it.each(['Tension mat lo', 'Udas mat ho', 'Gussa mat karo yaar', 'दुखी मत हो', 'Udas mat ho 😢'])(
    'negates in %s',
    (caption) => expect(WATCHED).not.toContain(label(caption)),
  );
  it('is an ordinary noun in English', () => {
    expect(label('Depressed, lying on the yoga mat')).toBe('sad');
    expect(label('On the mat depressed again')).toBe('sad');
  });
});

// Regression floors on synthetic captions. tone-unseen was hashed before the
// rules were written and scored once; do not tune the rules on its errors.
describe('paired caption sets', () => {
  it.each([
    ['tone-dev', 0, 25],
    ['tone-unseen', 3, 33],
  ])('%s stays at its recorded level', (name, maxFalse, minKept) => {
    const { literal, genuine } = load(name);
    expect(literal.filter((text) => WATCHED.includes(label(text))).length).toBeLessThanOrEqual(maxFalse);
    expect(genuine.filter(({ text, tone }) => label(text) === tone).length).toBeGreaterThanOrEqual(minKept);
  });
});
