import { describe, it, expect } from 'vitest';
import { classify, classifyDetailed, cleanCaption, hasSignal } from '../src/shared/classifier.ts';
import { LEXICON, TIE_BREAK_ORDER } from '../src/shared/lexicon.ts';
import { CATEGORIES } from '../src/shared/taxonomy.ts';

function input({ captionText = null, hashtags = [], audioName = null } = {}) {
  return { captionText, hashtags, audioName };
}

describe('the unclassified / neutral distinction', () => {
  it('returns null when there is no text at all', () => {
    // A dance clip with no caption: nothing looked, so nothing is claimed.
    expect(classify(input())).toBeNull();
  });

  it('treats whitespace-only text as no signal', () => {
    expect(classify(input({ captionText: '   \n  ' }))).toBeNull();
  });

  it('returns neutral when there was text but nothing charged in it', () => {
    // Looked and found nothing — a real finding, unlike having nothing to read.
    const result = classify(input({ captionText: 'the parcel arrived on tuesday afternoon' }));
    expect(result.category).toBe('neutral');
  });

  it('counts hashtags alone as signal', () => {
    expect(classify(input({ hashtags: ['cooking'] }))).not.toBeNull();
  });

  it('counts an audio name alone as signal', () => {
    expect(classify(input({ audioName: 'Some Artist · Some Song' }))).not.toBeNull();
  });
});

describe('clear-cut category cases', () => {
  it.each([
    ['joyful', 'so happy and grateful today, best day', ['blessed']],
    ['sad', 'crying again tonight, feeling so lonely', ['sad']],
    ['breakup', 'still not over the breakup, trying to move on', ['heartbreak']],
    ['anxious', 'my anxiety is spiraling, another panic attack', ['anxiety']],
    ['angry', 'absolutely furious about this, what an outrage', ['rant']],
    ['motivational', 'discipline over motivation, never give up', ['grindset']],
    ['romantic', 'my boyfriend surprised me on our anniversary', ['couplegoals']],
  ])('classifies %s content', (expected, captionText, hashtags) => {
    const result = classify(input({ captionText, hashtags }));
    expect(result.category).toBe(expected);
    expect(result.confidence).toBeGreaterThan(0.3);
  });

  it('reports the terms that drove the decision', () => {
    const result = classify(
      input({ captionText: 'so much anxiety', hashtags: ['overthinking'] }),
    );
    expect(result.subtags).toContain('anxiety');
    expect(result.subtags).toContain('#overthinking');
  });

  describe('topic tier keeps ordinary content out of neutral', () => {
    it.each([
      ['comedy', 'new standup skit, try not to laugh', ['meme']],
      ['food', 'easy paneer recipe for dinner', ['streetfood']],
      ['sports', 'what an over, cricket at its best', ['ipl']],
      ['music', 'acoustic guitar cover of this song', ['cover']],
      ['fitness', 'leg day at the gym, chasing those abs', ['gymmotivation']],
      ['tech', 'quick python coding tutorial', ['programming']],
      ['travel', 'weekend trip to the mountains', ['wanderlust']],
      ['pets', 'my puppy learned a new trick', ['dogsofinstagram']],
    ])(
      'names %s content that would otherwise be neutral',
      (expected, captionText, hashtags) => {
        expect(classify(input({ captionText, hashtags })).category).toBe(expected);
      },
    );

    it('leaves genuinely topic-less text as neutral', () => {
      expect(classify(input({ captionText: 'the meeting is at four tomorrow' })).category).toBe(
        'neutral',
      );
    });
  });

  describe('charged outranks topic on a tie', () => {
    it('reads a heartbreak song as breakup, not music', () => {
      // Both tiers match; the emotional register is what detection cares about.
      const result = classify(input({ captionText: 'heartbreak song, still not over you' }));
      expect(result.category).toBe('breakup');
    });

    it('reads a gym-motivation clip as motivational, not fitness, when motivation leads', () => {
      const result = classify(
        input({
          captionText: 'discipline over motivation, no excuses',
          hashtags: ['grindset'],
        }),
      );
      expect(result.category).toBe('motivational');
    });
  });

  it('caps subtags so one verbose caption cannot bloat a record', () => {
    const result = classify(
      input({
        captionText: 'sad crying tears lonely grief numb hopeless despair miserable',
      }),
    );
    expect(result.subtags.length).toBeLessThanOrEqual(5);
  });
});

describe('word matching', () => {
  it('does not match a lexicon word inside a longer word', () => {
    // "ex" is a breakup term; it must not fire on "example" or "next".
    const result = classify(input({ captionText: 'for example, the next step is simple' }));
    expect(result.category).toBe('neutral');
  });

  it('matches a word regardless of surrounding punctuation', () => {
    expect(classify(input({ captionText: 'i am (angry)!' })).category).toBe('angry');
  });

  it('is case insensitive', () => {
    expect(classify(input({ captionText: 'SO ANXIOUS RIGHT NOW' })).category).toBe('anxious');
  });

  it('matches multi-word phrases', () => {
    expect(classify(input({ captionText: 'we broke up last week' })).category).toBe('breakup');
  });

  it('does not match a phrase split across unrelated words', () => {
    const result = classify(input({ captionText: 'broke the vase, then went up the stairs' }));
    expect(result.category).not.toBe('breakup');
  });

  it('matches emoji', () => {
    expect(classify(input({ captionText: 'no words 💔' })).category).toBe('breakup');
  });

  it('keeps non-Latin words whole when tokenizing', () => {
    // Regression: combining vowel marks are \p{M}, not \p{L}. Splitting on
    // them shattered Devanagari into single characters, so no term added in
    // such a script could ever match.
    const result = classify(input({ captionText: 'दिल टूट गया 💔' }));
    expect(result.category).toBe('breakup');
  });
});

describe('signal weighting', () => {
  it('lets a hashtag outweigh a single competing caption word', () => {
    // "love" is romantic; the deliberate #breakup tag should win.
    const result = classify(input({ captionText: 'i love this', hashtags: ['breakup'] }));
    expect(result.category).toBe('breakup');
  });

  it('weights audio below caption text', () => {
    const viaCaption = classify(input({ captionText: 'heartbreak breakup' }));
    const viaAudio = classify(input({ audioName: 'heartbreak breakup' }));
    expect(viaCaption.category).toBe('breakup');
    expect(viaAudio.category).toBe('breakup');
    expect(viaAudio.confidence).toBeLessThan(viaCaption.confidence);
  });

  it('counts two words of a sound title for one of the caption', () => {
    const title = classify(input({ audioName: 'heartbreak breakup' }));
    expect(title.confidence).toBeCloseTo(classify(input({ captionText: 'heartbreak' })).confidence);
  });

  it('will not classify on a single half-weight audio hit alone', () => {
    // Song titles routinely mismatch the content they play over — a sad track
    // on a comedy skit is a genre. One audio term is not enough.
    expect(classify(input({ audioName: 'Some Artist · Heartbreak' })).category).toBe('neutral');
  });

  it('still lets audio alone carry a classification', () => {
    const result = classify(input({ audioName: 'Some Artist · Breakup Song heartbreak' }));
    expect(result.category).toBe('breakup');
  });

  describe('charged recall is favoured over per-reel precision', () => {
    it('rescues a weak authored charged signal from neutral', () => {
      // Natural-language sadness with one term and no margin used to fall
      // below the confidence floor into neutral — a miss the detector can
      // never recover. The detection layer enforces precision instead.
      expect(
        classify(input({ captionText: 'why does it always hurt like this' })).category,
      ).toBe('sad');
    });

    it('rescues a charged reel that ties between two charged categories', () => {
      // 'naraz' (angry) + 😭 (sad) tie; it must land on some charged category,
      // not neutral, because for detection what matters is that it is emotional.
      const result = classify(input({ captionText: 'kya tum naraz ho 😭' }));
      expect(['angry', 'sad']).toContain(result.category);
    });

    it('does NOT rescue an audio-only charged hit', () => {
      // A song title is not authored by the poster and routinely mismatches
      // the content, so a lone half-weight audio match stays neutral.
      expect(classify(input({ audioName: 'Some Artist · Heartbreak' })).category).toBe(
        'neutral',
      );
    });

    it('does NOT rescue a weak TOPIC signal — topics keep the floor', () => {
      // Only charged content is favoured for recall; a lone weak topic match
      // must not flood the dashboard with low-confidence topic guesses.
      const result = classify(input({ audioName: 'Some Artist · Guitar' }));
      expect(result.category).toBe('neutral');
    });
  });
});

describe('confidence', () => {
  it('rises as more of the same category matches', () => {
    const weak = classify(input({ captionText: 'a bit anxious' }));
    const strong = classify(
      input({ captionText: 'anxiety and panic, overthinking again', hashtags: ['anxiety'] }),
    );
    expect(strong.confidence).toBeGreaterThan(weak.confidence);
  });

  it('drops when two categories match equally', () => {
    const clean = classify(input({ hashtags: ['anxiety'] }));
    const ambiguous = classify(input({ hashtags: ['anxiety', 'motivation'] }));
    expect(ambiguous.confidence).toBeLessThan(clean.confidence);
  });

  it('never exceeds 1', () => {
    const result = classify(
      input({
        captionText: 'sad crying tears lonely grief despair, i miss you, feeling low',
        hashtags: ['sad', 'depression', 'lonely'],
      }),
    );
    expect(result.confidence).toBeLessThanOrEqual(1);
  });

  it('does not read ordinary enthusiasm as romantic', () => {
    // "love" is among the most overloaded tokens on the platform, so it is
    // deliberately not a romantic term on its own. ("recipe" now lands this
    // on the food topic, which is correct — the point is it is not romantic.)
    expect(
      classify(input({ captionText: 'i love this pasta recipe so much' })).category,
    ).not.toBe('romantic');
  });

  it('still reads an explicit romantic phrase', () => {
    expect(classify(input({ captionText: 'i am so in love with him' })).category).toBe(
      'romantic',
    );
  });
});

describe('tie-breaking', () => {
  it('is deterministic across repeated calls', () => {
    const args = input({ hashtags: ['sad', 'breakup'] });
    const first = classify(args).category;
    for (let i = 0; i < 5; i++) expect(classify(args).category).toBe(first);
  });

  it('prefers the more specific category on an exact tie', () => {
    // breakup precedes sad in TIE_BREAK_ORDER.
    expect(classify(input({ hashtags: ['sad', 'breakup'] })).category).toBe('breakup');
  });

  it('does not depend on the order signals are supplied in', () => {
    const a = classify(input({ hashtags: ['breakup', 'sad'] })).category;
    const b = classify(input({ hashtags: ['sad', 'breakup'] })).category;
    expect(a).toBe(b);
  });
});

describe('lexicon integrity', () => {
  it('covers every category except neutral', () => {
    const classifiable = CATEGORIES.filter((c) => c !== 'neutral');
    expect(Object.keys(LEXICON).sort()).toEqual([...classifiable].sort());
  });

  it('tie-break order lists every classifiable category exactly once', () => {
    expect([...TIE_BREAK_ORDER].sort()).toEqual(Object.keys(LEXICON).sort());
    expect(new Set(TIE_BREAK_ORDER).size).toBe(TIE_BREAK_ORDER.length);
  });

  it('has only lowercase terms, since matching normalizes to lowercase', () => {
    for (const [category, table] of Object.entries(LEXICON)) {
      for (const term of [...table.words, ...table.phrases, ...table.hashtags]) {
        expect(term, `${category}: "${term}"`).toBe(term.toLowerCase());
      }
    }
  });

  it('has no multi-word entries in the whole-word list', () => {
    for (const [category, table] of Object.entries(LEXICON)) {
      for (const word of table.words) {
        expect(word.includes(' '), `${category}: "${word}"`).toBe(false);
      }
    }
  });

  it('has no single-word entries in the phrase list', () => {
    for (const [category, table] of Object.entries(LEXICON)) {
      for (const phrase of table.phrases) {
        expect(phrase.includes(' '), `${category}: "${phrase}"`).toBe(true);
      }
    }
  });

  it('has no hashtag containing a "#" or space', () => {
    for (const table of Object.values(LEXICON)) {
      for (const tag of table.hashtags) {
        expect(tag).not.toMatch(/[#\s]/);
      }
    }
  });
});

describe('hasSignal', () => {
  it.each(['#fyp', '@creator', 'https://example.com'])('abstains on %s alone', (captionText) => {
    expect(classify(input({ captionText }))).toBeNull();
  });
  it('is false for a fully empty reel', () => {
    expect(hasSignal(input())).toBe(false);
  });

  it('is true when any one field has content', () => {
    expect(hasSignal(input({ captionText: 'hi' }))).toBe(true);
    expect(hasSignal(input({ hashtags: ['x'] }))).toBe(true);
    expect(hasSignal(input({ audioName: 'x' }))).toBe(true);
  });
});

describe('the general vocabulary applies to hashtags, not just the curated list', () => {
  it('reads a lexicon word written as a hashtag', () => {
    // Before this, the highest-weighted channel had the smallest dictionary:
    // only the curated hashtag list was ever consulted for tags, so a word the
    // lexicon knows scored nothing when it arrived with a '#'.
    expect(classify(input({ hashtags: ['दर्द'] })).category).toBe('sad');
    expect(classify(input({ hashtags: ['बेवफा'] })).category).toBe('breakup');
  });

  it('gives the same verdict whether a term is a caption word or a hashtag', () => {
    const asCaption = classify(input({ captionText: 'दर्द' }));
    const asHashtag = classify(input({ hashtags: ['दर्द'] }));
    expect(asHashtag.category).toBe(asCaption.category);
  });

  it('matches whole tokens, never substrings', () => {
    // #sadhguru is not sad content. Substring matching would say otherwise,
    // which is why compound tags like #sadstatus are left unmatched instead.
    expect(classify(input({ hashtags: ['sadhguru'] })).category).toBe('neutral');
  });

  it('still pays the premium for a curated hashtag', () => {
    // A term someone deliberately added to the hashtag lexicon outranks an
    // incidental vocabulary hit, and must not lose that weight.
    const curated = classify(input({ hashtags: ['sad'] }));
    const incidental = classify(input({ hashtags: ['दर्द'] }));
    expect(curated.confidence).toBeGreaterThan(incidental.confidence);
  });

  it('does not count a curated hashtag twice', () => {
    // The tag is in the hashtag list; scoring it again as text would inflate
    // the score and, through it, the reported confidence.
    expect(classify(input({ hashtags: ['sad'] })).confidence).toBeLessThanOrEqual(1);
  });

  it('ignores decorative emoji inside hashtags', () => {
    // Reach tags routinely carry hearts that mean nothing about the content.
    // Measured: reading these as romantic was worse than ignoring them.
    expect(classify(input({ hashtags: ['trendingsongs❤️'] })).category).toBe('neutral');
    expect(classify(input({ hashtags: ['reelindia❤️'] })).category).toBe('neutral');
  });

  it('still reads emoji in a caption, where they are meant', () => {
    const result = classify(input({ captionText: 'miss you ❤️' }));
    expect(result.category).not.toBe('neutral');
  });

  it('does not let decorative hearts turn a music caption romantic', () => {
    expect(
      classify(
        input({
          captionText: 'acoustic cover ❤️❤️',
          hashtags: ['cover'],
          audioName: 'Some Artist · Love You',
        }),
      ).category,
    ).toBe('music');
  });

  it('does not let a romantic song title replace a clothing caption', () => {
    expect(
      classify(
        input({
          captionText: 'outfit of the day, this lehenga',
          hashtags: ['ootd'],
          audioName: 'Arijit Singh · Pyaar Mohabbat Ishq',
        }),
      ).category,
    ).toBe('fashion');
  });

  it('does not read the plain red heart as romance', () => {
    // ❤️ is Instagram's general "like" heart. On music reels it was the most
    // common reason a song was labelled romantic.
    expect(classify(input({ captionText: '❤️' })).category).toBe('neutral');
    expect(
      classify(input({ captionText: '#fyp #viral ❤️', hashtags: ['fyp', 'viral'] })).category,
    ).toBe('neutral');
    expect(classify(input({ captionText: 'my love 😍' })).category).toBe('romantic');
  });

  it('still uses the song title when the caption names no category', () => {
    expect(
      classify(
        input({
          captionText: 'posted just now',
          audioName: 'Some Artist · Breakup Song heartbreak',
        }),
      ).category,
    ).toBe('breakup');
  });
});

describe('love songs, cut-off captions, and study content', () => {
  it('calls a caption about a love song music, not romantic', () => {
    expect(
      classify(input({ captionText: 'the song that reminds you of your crush 🎧' })).category,
    ).toBe('music');
    expect(
      classify(
        input({ captionText: 'Singing my favourite love song 🎤❤️', hashtags: ['cover'] }),
      ).category,
    ).toBe('music');
  });
  it('still calls a caption about a partner romantic', () => {
    expect(classify(input({ captionText: 'date night with my girlfriend 😍' })).category).toBe(
      'romantic',
    );
    expect(classify(input({ captionText: 'He proposed!!! I said yes 💍' })).category).toBe(
      'romantic',
    );
  });
  it('keeps a heartbreak reading charged even with a song in it', () => {
    expect(
      classify(
        input({
          captionText: 'we broke up and this song is all I play',
          hashtags: ['breakup'],
        }),
      ).category,
    ).toBe('breakup');
  });
  it('ignores the "… more" that Instagram adds to cut-off captions', () => {
    expect(cleanCaption('The drawer is empty … more')).toBe('The drawer is empty');
    expect(cleanCaption('Some caption... more')).toBe('Some caption');
    expect(cleanCaption('… more')).toBeNull();
    expect(cleanCaption('tell me more')).toBe('tell me more');
    expect(classify(input({ captionText: '… more' }))).toBeNull();
  });
  it('names study and career advice as learning', () => {
    expect(
      classify(
        input({ captionText: 'A professor marked up this cold email at our career fair' }),
      ).category,
    ).toBe('learning');
    expect(
      classify(input({ captionText: 'resume mistakes', hashtags: ['resumetips'] })).category,
    ).toBe('learning');
  });
  it('names shows and films from their hashtags', () => {
    expect(
      classify(input({ captionText: 'coming this fall', hashtags: ['dcu', 'superman'] }))
        .category,
    ).toBe('entertainment');
  });
});

describe('the love-song rule and the soundtrack', () => {
  it('never promotes a weak soundtrack-only match into a label', () => {
    const result = classify({
      captionText: 'Trying on three different dresses for tonight',
      hashtags: [],
      audioName: 'Romantic love song',
    });
    // The soundtrack must not label the reel. Since lexicon v16 the caption's
    // own topic is read ("dresses" reaches "dress"), which was neutral before.
    expect(result.category).not.toBe('romantic');
    expect(result.category).toBe('fashion');
  });
});

it('does not read a personal "series" of videos as a TV show', () => {
  expect(
    classify({
      captionText: 'the second in my series about organizing a bookshelf',
      hashtags: [],
      audioName: null,
    }).category,
  ).not.toBe('entertainment');
  expect(
    classify({ captionText: 'best web series of the year', hashtags: [], audioName: null })
      .category,
  ).toBe('entertainment');
});

describe('topic evidence in captions', () => {
  it.each([

    ['A parody of the weather forecast #explore', ['explore'], 'comedy'],
    ['Let us explore the new software.', [], 'tech'],
    ['Packing for a flight back to my hometown. #explore', ['explore'], 'travel'],
    ['Finally back in my home country!', [], 'travel'],
    ['Changes to the syllabus for next semester.', [], 'learning'],
  ])('classifies %s', (captionText, hashtags, category) => {
    expect(classify(input({ captionText, hashtags })).category).toBe(category);
  });

  it('scores a caption hashtag once even when Instagram also supplies it as a link', () => {
    const tagsOnly = classify(input({ hashtags: ['singer'] }));
    expect(classify(input({ captionText: '#singer', hashtags: ['Singer'] }))).toEqual(tagsOnly);
    expect(classify(input({ captionText: '#singer' }))).toEqual(tagsOnly);
  });
});

describe('looking terms up by the words of a text', () => {
  const matched = (captionText, category) =>
    [...classifyDetailed(input({ captionText })).scores.find((score) => score.category === category).matched];

  // Left out: terms that begin with a negation, which cancels them.
  const unreachable = /\b(not|never|no)\b/;

  it('finds every reachable lexicon word and phrase written in a caption', () => {
    const missed = Object.entries(LEXICON).flatMap(([category, { words, phrases }]) =>
      [...words, ...phrases].filter((term) => !unreachable.test(term.normalize('NFD')) &&
        !matched(`so ${term} today`, category).includes(term)));
    expect(missed).toEqual([]);
  });

  it.each([
    ['sad', 'आँसू', 'ग़म'], ['breakup', 'बेवफ़ा'], ['angry', 'नाराज़'], ['romantic', 'इश्क़'], ['comedy', 'मज़ाक'],
    ['dance', 'भांगड़ा'], ['sports', 'खिलाड़ी'], ['fashion', 'साड़ी', 'कपड़े'], ['travel', 'पहाड़ों'],
    ['entertainment', 'फ़िल्म'], ['learning', 'पढ़ाई'], ['news', 'बड़ी खबर'], ['family', 'माँ के हाथ'],
    ['vehicles', 'नई गाड़ी', 'पुरानी गाड़ी', 'गाड़ी की सर्विस'],
  ])('reads %s terms with and without their Hindi dots, once', (category, ...terms) => {
    for (const term of terms) {
      const plain = term.normalize('NFD').replace(/\u093c/g, '').replace(/\u0901/g, '\u0902').normalize('NFC');
      for (const written of [term.normalize('NFC'), term.normalize('NFD'), plain]) {
        expect(matched(`आज ${written} है`, category), written).toEqual([plain]);
      }
    }
  });

  it('reads a Hindi tag like the same word in a caption, and still respects "not"', () => {
    expect(classify(input({ hashtags: ['साड़ी'] }))?.category).toBe('fashion');
    expect(classify(input({ captionText: 'मैं नाराज़ हूँ' }))?.category).toBe('angry');
    expect(classify(input({ captionText: 'नाराज़ मत हो' }))?.category).toBe('neutral');
  });

  it('finds phrases whose first word is stretched or spelled another way', () => {
    expect(matched('miiiss you so much', 'sad')).toEqual(matched('miss you so much', 'sad'));
    expect(matched('dil tut gaya', 'breakup')).toEqual(matched('dil toot gaya', 'breakup'));
  });

  it('gives the same answer whatever was classified before', () => {
    const captions = ['crying again tonight', 'easy pasta recipe', 'not crying, just pasta', 'crying again tonight'];
    const plain = (captionText) => JSON.stringify(classifyDetailed(input({ captionText })), (_, value) =>
      value instanceof Set ? [...value] : value);
    const first = captions.map(plain);
    for (let i = 0; i < 700; i++) classify(input({ captionText: `caption ${i}`, hashtags: [`tag${i}`] }));
    expect(captions.toReversed().map(plain)).toEqual(first.toReversed());
    expect(first[0]).toBe(first[3]);
  });
});
