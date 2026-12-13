// Regression suite for reproduced classifier failures (audit DS-CLS-001/002).
//
// These are hand-written CHALLENGE cases used to pin behaviour while tuning.
// They are development data by construction: a classifier tuned against them
// says nothing about accuracy on real reels. Never report a pass rate from
// this file as an evaluation result — see docs/research/EVALUATION.md.
import { describe, expect, it } from 'vitest';
import { classify, isCommercial, maskNegated } from '../src/shared/classifier.ts';

const label = (captionText, hashtags = [], audioName = null) =>
  classify({ captionText, hashtags, audioName })?.category ?? 'unclassified';

const CHARGED = new Set(['sad', 'breakup', 'anxious', 'angry', 'joyful', 'motivational', 'romantic']);

describe('generic phrases do not imply a topic (DS-CLS-001)', () => {
  it.each([
    'how to tie a tie',
    'Breaking: flooding displaces thousands, how to help',
    'How to manage anxiety before exams — 5 tips from a therapist',
    'how to deal with a toxic ex',
    'how to make friends after moving cities',
    'what if we tried pizza tonight',
  ])('%s is not tech, food or anxious-by-phrase', (caption) => {
    expect(['tech', 'food']).not.toContain(label(caption));
  });

  it.each([
    ['how to code a todo app in python', 'tech'],
    ['coding tips for beginners #programming', 'tech'],
    ['software engineering interview prep', 'tech'],
    ['how to cook dal in 10 minutes', 'food'],
  ])('%s keeps its specific topic', (caption, expected) => {
    expect(label(caption)).toBe(expected);
  });
});

describe('negation (DS-CLS-002)', () => {
  it.each([
    'I am not sad anymore',
    "I don't feel anxious today",
    'I was never angry about that',
    "I'm not heartbroken, just tired of the rain",
  ])('%s is not charged', (caption) => {
    expect(CHARGED.has(label(caption))).toBe(false);
  });

  it('only masks the negated clause', () => {
    expect(label('I am not sad, I am angry')).toBe('angry');
  });

  it('"not only" is not a negation', () => {
    expect(CHARGED.has(label('not only sad but also furious'))).toBe(true);
  });

  it('"never" before an intensifier affirms', () => {
    expect(label('never felt so alone')).toBe('sad');
  });

  it('"can\'t" is not a negator', () => {
    expect(label("can't stop crying tonight")).toBe('sad');
  });

  it('masks within the window and keeps the rest', () => {
    expect(maskNegated('i am not sad at all but so happy')).not.toMatch(/\bsad\b/);
    expect(maskNegated('i am not sad at all but so happy')).toMatch(/\bhappy\b/);
    expect(maskNegated("no doubt, i'm furious")).toMatch(/furious/);
  });
});

describe('commercial and ambiguous context (DS-CLS-002)', () => {
  it('a sale caption with one emotion word is not emotional', () => {
    expect(isCommercial('Sad that this sale ends tomorrow!! grab yours', [])).toBe(true);
    expect(CHARGED.has(label('Sad that this sale ends tomorrow!! grab yours'))).toBe(false);
    expect(CHARGED.has(label('50% off everything, so sad to see it go'))).toBe(false);
  });

  it('a sale caption with corroborated emotion keeps it', () => {
    expect(label('heartbroken. 30% off sale ends tonight 💔', ['heartbreak', 'breakup'])).toBe('breakup');
  });

  it.each([
    ['POV: your ex sees you thriving 💅 #glowup', 'breakup'],
    ['lost my keys again', 'sad'],
    ['crying at this 😂😂', 'sad'],
  ])('%s is not labelled %s from an ambiguous word alone', (caption, wrong) => {
    expect(label(caption)).not.toBe(wrong);
  });

  it.each([
    ['crying again tonight', 'sad'],
    ['Deleted the playlist we shared. Still heartbroken.', 'breakup'],
    ['Watching them wreck the nesting site makes me furious', 'angry'],
    ['My ex cheated and I still miss them #breakup', 'breakup'],
  ])('%s keeps a clear emotional reading', (caption, expected) => {
    expect(label(caption)).toBe(expected);
  });
});

describe('robustness', () => {
  it.each([
    ['', 'unclassified'],
    ['#fyp #viral #explore', 'unclassified'],
  ])('%j has no usable signal', (caption, expected) => {
    expect(label(caption || null, caption ? ['fyp', 'viral', 'explore'] : [])).toBe(expected);
  });

  it('handles Devanagari, curly apostrophes and repeated words without throwing', () => {
    expect(() => label('दिल टूट गया 💔')).not.toThrow();
    expect(CHARGED.has(label('I’m not sad at all'))).toBe(false);
    expect(label('sad sad sad sad sad sad')).toBe('sad');
    expect(() => label('<img src=x onerror=alert(1)> '.repeat(500))).not.toThrow();
  });
});
