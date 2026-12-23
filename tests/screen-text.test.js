import { describe, expect, it, vi } from 'vitest';
import {
  extractReel,
  extractScreenText,
  fillMissingFields,
  SCREEN_TEXT_MAX,
} from '../src/content/extractor.ts';
import { classify } from '../src/shared/classifier.ts';
import { analyze } from '../src/shared/analysis.ts';
import { clampNewReelEvent, isNewReelEvent, textlessCopy } from '../src/shared/pending-views.ts';
import { reelEventsToCSV } from '../src/shared/csv.ts';

vi.stubGlobal('chrome', { storage: { local: { get: vi.fn(), set: vi.fn() } } });

function container({ alt = [], tracks = null } = {}) {
  const root = document.createElement('div');
  for (const text of alt) {
    const img = document.createElement('img');
    img.setAttribute('alt', text);
    root.append(img);
  }
  const video = document.createElement('video');
  if (tracks) Object.defineProperty(video, 'textTracks', { value: tracks });
  root.append(video);
  return root;
}

const track = (kind, mode, cues) => ({ kind, mode, cues: cues && cues.map((text) => ({ text })) });
const list = (...items) => Object.assign([...items], { length: items.length });

describe('extractScreenText', () => {
  it('keeps only the quoted words of an Instagram image description', () => {
    const result = extractScreenText(
      container({
        alt: ["Photo by someone on May 1. May be an image of 2 people, smiling and text that says 'SO STRESSED BEFORE EXAMS'."],
      }),
    );
    expect(result).toEqual({ text: 'SO STRESSED BEFORE EXAMS', source: 'image-description' });
  });

  it('never keeps the description of people or objects', () => {
    const result = extractScreenText(container({ alt: ['May be an image of 2 people, smiling and outdoors'] }));
    expect(result).toEqual({ text: null, source: null });
  });

  it('skips profile pictures', () => {
    const result = extractScreenText(container({ alt: ["someone's profile picture"] }));
    expect(result.text).toBeNull();
  });

  it('reads cues of a subtitle track the page already loaded', () => {
    const tracks = list(track('subtitles', 'hidden', ['I cried <i>all</i> night', 'I cried <i>all</i> night', 'then I slept']));
    expect(extractScreenText(container({ tracks }))).toEqual({
      text: 'I cried  all  night then I slept',
      source: 'subtitles',
    });
  });

  it('drops non-adjacent repeated subtitle cues', () => {
    const tracks = list(track('subtitles', 'showing', ['first', 'second', 'first']));
    expect(extractScreenText(container({ tracks })).text).toBe('first second');
  });

  it('ignores disabled, unloaded and non-subtitle tracks, and never changes a mode', () => {
    const disabled = track('captions', 'disabled', ['should not be read']);
    const unloaded = track('subtitles', 'showing', null);
    const chapters = track('chapters', 'showing', ['Intro']);
    const tracks = list(disabled, unloaded, chapters);
    expect(extractScreenText(container({ tracks }))).toEqual({ text: null, source: null });
    expect(disabled.mode).toBe('disabled');
  });

  it('caps the length', () => {
    const long = 'x'.repeat(SCREEN_TEXT_MAX + 50);
    expect(extractScreenText(container({ alt: [`text that says '${long}'`] })).text).toHaveLength(SCREEN_TEXT_MAX);
  });

  it('is part of the extracted reel and filled in from a later read', () => {
    const early = extractReel(container());
    expect(early.screenText).toBeNull();
    const later = extractReel(container({ tracks: list(track('captions', 'showing', ['hello there'])) }));
    expect(fillMissingFields(early, later)).toMatchObject({ screenText: 'hello there', screenTextSource: 'subtitles' });
  });
});

describe('screen text downstream', () => {
  const view = {
    id: 'v1',
    reelShortcode: 'Dbv6giIR-kt',
    sessionId: 's1',
    startedAt: 1,
    endedAt: 2,
    watchDurationMs: 1,
    captionText: null,
    hashtags: [],
    audioName: null,
    authorHandle: 'someone',
    screenText: 'so stressed before exams',
  };

  it('classifies a reel whose only words are on screen', () => {
    expect(classify({ captionText: null, hashtags: [], audioName: null, screenText: 'so stressed before exams' }).category).toBe('anxious');
    const analysis = analyze({ captionText: null, hashtags: [], audioName: null, screenText: 'so stressed before exams' });
    expect(analysis.inputs.screenText).toBe(true);
    expect(analysis.sources).toContain('screen');
  });

  it('applies the sales guard to on-screen text', () => {
    expect(
      classify({ captionText: null, hashtags: [], audioName: null, screenText: 'sad this sale ends, shop now' }).category,
    ).not.toBe('sad');
  });

  it('is validated, clamped, and dropped from the minimal-mode copy', () => {
    expect(isNewReelEvent(view)).toBe(true);
    expect(isNewReelEvent({ ...view, screenText: 7 })).toBe(false);
    expect(clampNewReelEvent({ ...view, screenText: 'y'.repeat(5000) }).screenText).toHaveLength(2000);
    expect(textlessCopy(view).screenText).toBeNull();
    // Older views have no field at all and stay valid.
    const older = { ...view };
    delete older.screenText;
    expect(isNewReelEvent(older)).toBe(true);
  });

  it('is exported in an appended CSV column', () => {
    const csv = reelEventsToCSV([{ ...view, category: 'anxious', categoryConfidence: 0.5, subtags: [] }]);
    const [header, row] = csv.split('\n');
    const start = header.split(',').indexOf('screenText');
    expect(row.split(',').slice(start, start+2)).toEqual(['"so stressed before exams"', '"anxious"']);
  });
});
