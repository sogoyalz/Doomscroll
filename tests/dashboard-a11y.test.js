// Text alternatives for the colour-only parts of the dashboard (sprint 2).
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describeMix, describeRuns } from '../src/options/Sessions.tsx';
import { DayStacks } from '../src/options/DayStacks.tsx';
import { ReelReview } from '../src/options/ReelReview.tsx';

it('links captured 32-character reel identities while keeping pseudonyms private', () => {
  const shortcode = 'a'.repeat(32);
  const render = (reelShortcode) => renderToStaticMarkup(createElement(ReelReview, {
    reel: { reelShortcode, captionText: null, hashtags: [], audioName: null, authorHandle: null },
  }));
  expect(render(shortcode)).toContain(`https://www.instagram.com/reel/${shortcode}/`);
  expect(render('p:' + 'a'.repeat(22))).not.toContain('https://www.instagram.com/reel/');
  expect(render('abcde')).toContain('https://www.instagram.com/reel/abcde/');
});

it('keeps a review blind: an abstention is not hinted before the review is saved', () => {
  const render = (captionText) => renderToStaticMarkup(createElement(ReelReview, {
    reel: { id: 'r', reelShortcode: 'abcde', captionText, hashtags: [], audioName: null, authorHandle: null,
      captionCompleteness: 'truncated', subtags: [] },
  }));
  const html = render('Another look at the flat with the green door … more');
  expect(html).not.toMatch(/not enough|cut off|Uncertain|recognizes/);
});

it('gives each day of the chart a text equivalent of its colours', () => {
  const day = (date, totalReels) => ({ date, totalReels, thin: false, bands: [{ key: 'sad', count: totalReels, share: 1 }] });
  const html = renderToStaticMarkup(createElement(DayStacks, { days: [day('2026-12-01', 1), day('2026-12-02', 4), day('2026-12-03', 2)] }));
  expect(html.match(/role="img"/g)).toHaveLength(3);
  expect(html).toContain('aria-label="2026-12-02 — 4 reels, sad: 4 (100%)"');
});

const reel = (category) => ({ category });

describe('session strip as text', () => {
  it('reads the runs in viewing order, so a loop is audible', () => {
    const text = describeRuns([reel('sad'), reel('sad'), reel('sad'), reel('joyful'), reel(null), reel('sad')]);
    expect(text).toBe('6 reels in the order seen: sad ×3, joyful ×1, not classified ×1, sad ×1');
  });

  it('reads the person’s corrected label, as the coloured cells show it', () => {
    const corrected = { ...reel('sad'), review: { topic: 'food', tone: null, topicAbstention: 'unsure', toneAbstention: 'other' } };
    expect(describeRuns([reel('sad'), corrected, reel('food')])).toBe('3 reels in the order seen: sad ×1, food ×2');
  });

  it('stays bounded on a very long session', () => {
    const alternating = Array.from({ length: 200 }, (_, i) => reel(i % 2 ? 'sad' : 'joyful'));
    const text = describeRuns(alternating, 10);
    expect(text).toMatch(/and 190 more runs$/);
  });
});

describe('session mix as text', () => {
  it('names the largest bands with their counts', () => {
    expect(describeMix([{ key: 'sad', count: 3 }, { key: 'joyful', count: 9 }, { key: 'neutral', count: 1 }, { key: 'angry', count: 2 }]))
      .toBe('Mostly joyful (9), sad (3), angry (2)');
  });
  it('says nothing for an empty session', () => {
    expect(describeMix([])).toBe('');
  });
});
