// Author-written regression probes. These are development examples, not
// evidence of accuracy on real feeds or an independent evaluation set.
import { describe, expect, it } from 'vitest';
import { classify, classifyDetailed } from '../src/shared/classifier.ts';

function input(captionText, screenText = null) {
  return { captionText, screenText, hashtags: [], audioName: null };
}

describe('Hindi and Hinglish, synthetic regression probes', () => {
  it.each([
    ['मैं खुश हूँ', 'joyful'],
    ['मैं उदास नहीं हूँ 😭', 'neutral'],
    ['nahi sad 😭', 'neutral'],
    ['pyar', 'romantic'],
    ['PYAAR?', 'romantic'],
    ['piyar', 'romantic'],
    ['देखो कितना प्यार', 'romantic'],
    ['bohot happy hoon', 'joyful'],
    ['बहुत प्यार', 'romantic'],
    ['bahut udas', 'sad'],
    ['bohot udaas', 'sad'],
    ['bohottt udaaaas!', 'sad'],
    ['मैं बहुत उदास हूँ', 'sad'],
    ['इतना गुस्सा', 'angry'],
    ['dil tut gaya', 'breakup'],
    ['dil toot gaya 😭', 'breakup'],
    ['मैं उदास नहीं हूँ', 'neutral'],
    ['मैं अब उदास नही हूँ', 'neutral'],
    ['मैं नहीं उदास हूँ', 'neutral'],
    ['नहीं गुस्सा', 'neutral'],
    ['गुस्सा नहीं है', 'neutral'],
    ['aaj main udas nahi hoon', 'neutral'],
    ['ab gussa nahin', 'neutral'],
    ['dil toot nahi gaya', 'neutral'],
    ['anxiety nahi hai', 'neutral'],
    ['breakup nahi hua, we are happy', 'joyful'],
    ['pyar nahi lekin happy', 'joyful'],
    ['aaj ka comedy meme 😂', 'comedy'],
    ['sad sale aaj 50% off', 'neutral'],
    ['आज की खबर news headlines', 'news'],
    ['learning math tutorial हिंदी', 'learning'],
    ['aaj cricket match hai', 'sports'],
    ['आलू पराठा recipe', 'food'],
    ['dill pickle', 'neutral'],
    ['kya scene hai', 'neutral'],
  ])('reads %s without tags', (caption, category) => {
    expect(classify(input(caption))?.category).toBe(category);
  });

  it('keeps screen-only subject tags as ordinary words', () => {
    expect(classify(input(null, '#music'))?.category).toBe('music');
  });

  it('retains subtitle-only evidence after normalization', () => {
    expect(classify(input(null, 'मैं बहुत उदास हूँ'))?.category).toBe('sad');
  });

  it('does not score an echoed caption twice', () => {
    const original = classifyDetailed(input('bohot udaas'));
    const echoed = classifyDetailed(input('bohot udaas', '  BOHOT   UDAAS  '));
    expect(echoed.scores).toEqual(original.scores);
    expect(echoed.result).toEqual(original.result);
  });
});
