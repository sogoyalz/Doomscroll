// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www.instagram.com/reels/start/"}
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findReelContainers } from '../src/content/dom.ts';
import { extractAuthorHandle, extractReel, fillMissingFields, isIncomplete } from '../src/content/extractor.ts';
import { captionCompleteness, cleanCaption } from '../src/shared/caption.ts';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

/** A reel as a non-English interface might render it: no English labels, `depth` wrappers. */
function reel(handle, { depth = 2, height = 0, authorLink = `/${handle}/reels/` } = {}) {
  const section = document.createElement('section');
  section.dataset.reel = handle;
  let inner = section;
  for (let i = 0; i < depth; i++) inner = inner.appendChild(document.createElement('div'));
  inner.innerHTML = `<video src="https://cdn.example.invalid/${handle}.mp4"></video>`;
  section.insertAdjacentHTML('beforeend',
    `<a href="${authorLink}" aria-label="${handle} की रील्स">x</a><div dir="auto">caption ${handle}</div>`);
  Object.defineProperty(section, 'clientHeight', { value: height || innerHeight * 1.3 });
  return section;
}
function feed(...reels) {
  const main = document.createElement('main');
  main.append(...reels);
  document.body.append(main);
}

describe('interface language', () => {
  it('finds each reel by its author link when no label is in English', () => {
    const reels = [reel('asha_k'), reel('ravi.films')];
    feed(...reels);
    expect(findReelContainers()).toEqual(reels);
    expect(reels.map(extractAuthorHandle)).toEqual(['asha_k', 'ravi.films']);
  });

  it('reaches the container from a bare video nested deeper than a labelled player', () => {
    const reels = [reel('asha_k', { depth: 15 }), reel('ravi.films', { depth: 15 })];
    feed(...reels);
    expect(findReelContainers()).toEqual(reels);
  });

  it('does not take a navigation link for an author', () => {
    feed(reel('nobody', { authorLink: '/reels/' }), reel('other', { authorLink: '/explore/reels/' }));
    expect(findReelContainers()).toEqual([]);
    expect(extractAuthorHandle(document.querySelector('[data-reel="other"]'))).toBeNull();
  });

  it.each(['पहली लाइन… और', 'पहली लाइन… और देखें', 'First line... more'])('reads %s as cut off', (raw) => {
    expect(captionCompleteness(raw)).toBe('truncated');
    expect(cleanCaption(raw)).toBe(raw.replace(/\s*(…|\.\.\.).*$/u, ''));
  });
  it('keeps a complete Hindi caption that contains the word', () => {
    expect(captionCompleteness('चाय और समोसा')).toBe('complete');
    expect(cleanCaption('चाय… और समोसा')).toBe('चाय… और समोसा');
  });
});

describe('one unreadable field', () => {
  function withBrokenTracks() {
    const el = reel('asha_k');
    feed(el);
    Object.defineProperty(el.querySelector('video'), 'textTracks', { configurable: true, get() { throw new Error('gone'); } });
    return el;
  }
  it('costs that field only, and is reported', () => {
    const read = extractReel(withBrokenTracks());
    expect(read).toMatchObject({ authorHandle: 'asha_k', captionText: 'caption asha_k', screenText: null, failed: ['screenText'] });
    expect(read.identity).toBe('asha_k|asha_k.mp4');
  });
  it('does not mark a clean read', () => {
    const el = reel('asha_k');
    feed(el);
    expect(extractReel(el)).not.toHaveProperty('failed');
  });
  it('is retried, and cleared once a later read succeeds', () => {
    const el = withBrokenTracks();
    const first = extractReel(el);
    expect(isIncomplete(first)).toBe(true);
    delete el.querySelector('video').textTracks;
    expect(fillMissingFields(first, extractReel(el))).not.toHaveProperty('failed');
    expect(fillMissingFields(first, first).failed).toEqual(['screenText']);
  });
});
