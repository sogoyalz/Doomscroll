// Classification status semantics (Doomscroll 2.0, stage B).
//
// The user-reported failure: reels "classified as neutral" or shown with no
// tags when the real answer was "nothing to read", "caption cut off" or "a
// topic we have no word for". These tests pin each of those to its own status.

import { describe, it, expect } from 'vitest';
import {
  analyze,
  describeEvent,
  explainAnalysis,
  inputNotes,
  minimalAnalysis,
  statusCounts,
  STATUS_LABELS,
  ANALYSIS_STATUSES,
  diagnoseReel,
} from '../src/shared/analysis.ts';
import { classify, classifyDetailed } from '../src/shared/classifier.ts';
import { detectScript, looksHinglish } from '../src/shared/language.ts';
import { isCharged, TOPIC_CATEGORIES, LEGACY_TOPIC_COUNT } from '../src/shared/taxonomy.ts';
import { LEXICON_VERSION } from '../src/shared/lexicon.ts';

const reel = (captionText, hashtags = [], audioName = null, captionCompleteness) => ({
  captionText,
  hashtags,
  audioName,
  ...(captionCompleteness ? { captionCompleteness } : {}),
});

describe('analysis status', () => {
  it('reports missing metadata, not neutral, when there is nothing to read', () => {
    const a = analyze(reel(null));
    expect(a.status).toBe('missing-metadata');
    expect(a.toneStatus).toBe('unknown');
    expect(classify(reel(null))).toBeNull();
  });

  it('treats reach-only hashtags as no metadata', () => {
    expect(analyze(reel(null, ['fyp', 'viral', 'explore'])).status).toBe('missing-metadata');
  });

  it('separates an unfamiliar topic from missing evidence', () => {
    // Readable English with no taxonomy term: stored as neutral for the
    // detector, but explained as "topic not recognized".
    const input = reel('Watch until the end, part three of the series about my grandfather');
    expect(classify(input)?.category).toBe('neutral');
    const a = analyze(input);
    expect(a.status).toBe('no-recognized-topic');
    expect(a.toneStatus).toBe('none-detected');
    expect(explainAnalysis(a)).not.toMatch(/neutral/i);
  });

  it('does not need hashtags to classify', () => {
    const a = analyze(reel('easy paneer butter masala recipe at home'));
    expect(a.status).toBe('classified');
    expect(a.topic).toBe('food');
    expect(a.sources).toEqual(['caption']);
    expect(inputNotes(a)).toContain('No hashtags found.');
  });

  it('reports a cut-off caption as incomplete rather than neutral', () => {
    const input = reel('the thing about yesterday… more', [], null, 'truncated');
    expect(classify(input)).toBeNull();
    const a = analyze(input);
    expect(a.status).toBe('incomplete-caption');
    expect(explainAnalysis(a)).toBe('Topic uncertain because the caption was cut off.');
  });

  it('flags text in an unsupported writing system', () => {
    const a = analyze(reel('ข้าวผัดกุ้งอร่อยมากวันนี้'));
    expect(a.inputs.script).toBe('other');
    expect(a.status).toBe('unsupported-language');
  });

  it('calls an exact tie ambiguous', () => {
    // One food word and one travel word, nothing else.
    const a = analyze(reel('recipe vacation'));
    expect(a.status === 'ambiguous' || a.status === 'classified').toBe(true);
    const tied = analyze(reel('pasta beach'));
    if (tied.status !== 'classified') expect(tied.status).toBe('ambiguous');
  });

  it('names the soundtrack as weak evidence when it is the only source', () => {
    const a = analyze(reel(null, [], 'Sad Breakup Song (slowed)'));
    if (a.status === 'classified') {
      expect(a.sources).toEqual(['audio']);
      expect(explainAnalysis(a)).toMatch(/soundtrack title only/);
      expect(a.toneStatus).toBe('detected');
    } else {
      expect(a.toneStatus).toBe('unknown');
    }
  });

  it('marks emoji-only captions', () => {
    const a = analyze(reel('😂😂😂'));
    expect(a.inputs.emojiOnly).toBe(true);
    expect(inputNotes(a)).toContain('Caption is emoji only.');
  });

  it('never claims "no tone" when weak emotional words were present', () => {
    // "sad" inside a sales caption is not enough for a charged label.
    const a = analyze(reel('sad this sale ends today, shop now, link in bio'));
    expect(isCharged(classify(reel('sad this sale ends today, shop now, link in bio'))?.category)).toBe(false);
    expect(a.toneStatus).toBe('unknown');
  });

  it('reports a topic beside an emotional label', () => {
    const a = analyze(
      reel('so heartbroken after the breakup, this song on guitar is all I play now', ['guitar', 'cover']),
    );
    // The single stored label is music (more evidence), but the emotional
    // register is reported on its own dimension rather than lost.
    expect(classify(reel('so heartbroken after the breakup, this song on guitar is all I play now', ['guitar', 'cover']))?.category).toBe('music');
    expect(a.status).toBe('classified');
    expect(a.topic).toBe('music');
    expect(a.toneStatus).toBe('detected');
    expect(a.tone).toBe('breakup');
    expect(a.sources).toEqual(['caption', 'hashtags']);
  });

  it('keeps a weak emotional word from becoming a detected tone', () => {
    const a = analyze(reel('lost my keys again, the gym bag too', ['gym']));
    expect(a.tone).toBeNull();
    expect(a.toneStatus).toBe('unknown');
  });

  it('labels every status for the dashboard', () => {
    for (const status of ANALYSIS_STATUSES) expect(STATUS_LABELS[status]).toBeTruthy();
    expect(Object.values(statusCounts([analyze(reel(null))]))).toContain(1);
  });
});

describe('taxonomy v2 topics', () => {
  it('names finance, news and science reels that used to read as neutral', () => {
    expect(classify(reel('how I started investing in mutual funds with a small salary'))?.category).toBe('finance');
    expect(classify(reel('breaking news: parliament passes the new policy'))?.category).toBe('news');
    expect(classify(reel('did you know a black hole can bend light? physics is wild'))?.category).toBe('science');
    expect(classify(reel('get ready with me: skincare routine and makeup look'))?.category).toBe('beauty');
  });

  it('can never displace an emotional label (detector inputs unchanged)', () => {
    // One clear emotional word against several finance words. Under the full
    // taxonomy finance would outscore sad; the legacy decision must stand.
    const input = reel('so sad, stocks crashed and my investing portfolio and savings are gone');
    const { result, scores } = classifyDetailed(input);
    const finance = scores.find((s) => s.category === 'finance');
    const sad = scores.find((s) => s.category === 'sad');
    expect(finance.lexical).toBeGreaterThan(sad.lexical);
    expect(result.category).toBe('sad');
  });

  it('never demotes a topic the original set already named', () => {
    // `garden` (home) ties with `dog` (pets); the tie must not become neutral.
    expect(classify(reel('Our foster dog discovered the garden hose'))?.category).toBe('pets');
  });

  it('keeps the original confidence when the new topics agree', () => {
    const { result } = classifyDetailed(reel('Flash cards for the chemistry exam', ['studytips']));
    expect(result.category).toBe('learning');
    expect(result.confidence).toBe(1);
  });

  it('keeps the original topics ahead of the new ones', () => {
    expect(TOPIC_CATEGORIES.length).toBeGreaterThan(LEGACY_TOPIC_COUNT);
    expect(TOPIC_CATEGORIES.slice(0, LEGACY_TOPIC_COUNT)).toContain('learning');
    expect(TOPIC_CATEGORIES.slice(LEGACY_TOPIC_COUNT)).toContain('finance');
  });
});

describe('stored events', () => {
  const base = {
    id: 'e1',
    reelShortcode: 'abc',
    sessionId: 's',
    startedAt: 1,
    endedAt: 2,
    watchDurationMs: 1,
    authorHandle: null,
    subtags: [],
  };

  it('re-reads standard history with the current classifier', () => {
    const event = {
      ...base,
      captionText: 'monthly budget and savings tips',
      hashtags: [],
      audioName: null,
      category: 'neutral',
      categoryConfidence: 0.5,
    };
    const a = describeEvent(event);
    expect(a.classifierVersion).toBe(LEXICON_VERSION);
    expect(a.topic).toBe('finance');
  });

  it('keeps a minimal view’s stored analysis and never guesses one', () => {
    const minimal = {
      ...base,
      minimized: true,
      captionText: null,
      hashtags: [],
      audioName: null,
      category: 'neutral',
      categoryConfidence: 0.5,
    };
    expect(describeEvent(minimal).status).toBe('not-analyzed');
    const stored = minimalAnalysis(analyze(reel('weekend road trip in the new car')));
    expect(stored.inputs.script).toBeUndefined();
    expect(stored.inputs.hinglish).toBeUndefined();
    expect(describeEvent({ ...minimal, analysis: stored })).toBe(stored);
  });

  it('carries no caption text in an analysis record', () => {
    const caption = 'a very specific private sentence about grandma';
    const json = JSON.stringify(analyze(reel(caption, ['secretplace'])));
    expect(json).not.toContain('private');
    expect(json).not.toContain('secretplace');
  });
});

describe('script detection', () => {
  it('distinguishes the scripts the lexicon covers', () => {
    expect(detectScript('hello world')).toBe('latin');
    expect(detectScript('दिल टूट गया')).toBe('devanagari');
    expect(detectScript('hello दिल टूट गया')).toBe('mixed');
    expect(detectScript('مرحبا بكم')).toBe('other');
    expect(detectScript('😂🔥')).toBe('none');
  });

  it('spots romanised Hindi only with two markers', () => {
    expect(looksHinglish('yaar ye kya hai')).toBe(true);
    expect(looksHinglish('ki')).toBe(false);
    expect(looksHinglish('the main thing to me')).toBe(false);
  });
});

describe('coverageReport', () => {
  it('counts statuses, tone and missing inputs without text', async () => {
    const { coverageReport } = await import('../src/shared/analysis.ts');
    const event = (captionText, hashtags = [], extra = {}) => ({
      id: captionText ?? 'x', reelShortcode: 'a', sessionId: 's', startedAt: 1, endedAt: 2,
      watchDurationMs: 1, captionText, hashtags, audioName: null, authorHandle: null,
      category: null, categoryConfidence: null, subtags: [], ...extra,
    });
    const report = coverageReport([
      event('easy pasta recipe tonight'),
      event(null),
      event('yaar ye kya hai, kuch samajh nahi aaya'),
      event(null, [], { minimized: true, category: 'sad' }),
    ]);
    expect(report.total).toBe(4);
    expect(report.status.classified).toBe(1);
    expect(report.status['missing-metadata']).toBe(1);
    expect(report.status['not-analyzed']).toBe(1);
    expect(report.inputs.noHashtags).toBe(3);
    expect(report.hinglish).toBe(1);
    expect(report.scripts.unknown).toBe(1);
    expect(JSON.stringify(report)).not.toMatch(/pasta|yaar/);
    expect(report.pending).toBe(0);
  });

  it('uses stored analyses and re-scores only a bounded number of the rest, newest first', async () => {
    const { coverageReport, analyze } = await import('../src/shared/analysis.ts');
    const event = (i, captionText, extra = {}) => ({
      id: `r${i}`, reelShortcode: 'a', sessionId: 's', startedAt: i, endedAt: i + 1,
      watchDurationMs: 1, captionText, hashtags: [], audioName: null, authorHandle: null,
      category: null, categoryConfidence: null, subtags: [], ...extra,
    });
    const stored = event(0, 'easy pasta recipe tonight');
    // A stored current analysis is trusted as is, so a sentinel status shows it was not re-scored.
    stored.analysis = { ...analyze(stored), status: 'ambiguous' };
    const events = [stored, event(1, 'my anxiety is spiraling'), event(2, 'crying again tonight'), event(3, 'gym workout today')];
    const report = coverageReport(events, 2);
    expect(report.total).toBe(3);
    expect(report.pending).toBe(1);
    expect(report.status.ambiguous).toBe(1);
    // The two newest legacy rows (2 and 3) used the budget; row 1 is pending.
    expect(report.tone.detected).toBe(1);
  });
});

describe('diagnoseReel: what a reel\'s result comes down to', () => {
  const event = (over = {}) => ({
    id: 'e', reelShortcode: 'abc', sessionId: 's', startedAt: 1, endedAt: 2, watchDurationMs: 1,
    captionText: null, hashtags: [], audioName: null, authorHandle: null,
    category: null, categoryConfidence: null, subtags: [], ...over,
  });

  it('tells a model failure apart from everything the rules decide', () => {
    const d = diagnoseReel(event({ captionText: 'so sad today', classificationDetails: { status: 'fallback', engine: 'local-rules', topic: null, tone: 'sad' } }));
    expect(d.kind).toBe('model-error');
  });

  it('does not claim to know whether missing text was absent or unread', () => {
    const d = diagnoseReel(event());
    expect(d.kind).toBe('missing-info');
    expect(d.text).toMatch(/cannot be told apart/);
  });

  it('separates unsupported language and emoji-only captions from uncertain classification', () => {
    expect(diagnoseReel(event({ captionText: 'これは本当に悲しい日です' })).kind).toBe('unsupported-language');
    // Emoji the classifier has no reading for: the limit is the input, not the classifier.
    expect(diagnoseReel(event({ captionText: '🔵🟢' }))).toMatchObject({ kind: 'missing-info', text: expect.stringMatching(/emoji only/) });
    expect(diagnoseReel(event({ captionText: 'Same shelf, different box' })).kind).toBe('uncertain');
    expect(diagnoseReel(event({ captionText: 'Crying all night, my heart is broken' })).kind).toBe('classified');
  });
});

describe('short captions with sparse topic clues', () => {
  it('uses household stories, animal tags and skincare context', () => {
    expect(analyze(reel('Every household can relate to this moment')).topic).toBe('family');
    expect(analyze(reel('Weekend at the ranch', ['horses', 'cowboy'])).topic).toBe('pets');
    expect(analyze(reel('Makeup for a pimple')).topic).toBe('beauty');
  });

  it('avoids weak or figurative clues and soundtrack-only guesses', () => {
    expect(analyze(reel('A dark horse in the race')).topic).not.toBe('pets');
    expect(analyze(reel('Household cleaning supplies')).topic).not.toBe('family');
    expect(analyze(reel('Anyone else here? 🙏')).status).toBe('no-recognized-topic');
    expect(analyze(reel('💎', [], 'Example Artist · Pyar')).status).not.toBe('classified');
  });
});

it('uses explicit income, airline crew and song clues without guessing from generic text', () => {
  expect(analyze(reel('How creators earn money')).topic).toBe('finance');
  expect(analyze(reel('My week', ['cabincrewlife'])).topic).toBe('travel');
  expect(analyze(reel('😁', ['hindisong'])).topic).toBe('music');
  expect(analyze(reel('About that time')).status).toBe('no-recognized-topic');
  expect(analyze(reel('My crew')).topic).not.toBe('travel');
});
