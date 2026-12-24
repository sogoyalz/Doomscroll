// @vitest-environment node
import { describe, expect, it } from 'vitest';
import pictures from '../research/visual/pictures.json';
import { planClips } from '../research/visual/clips.mjs';
import { SAME_TEXT, SELECT, SEEDS } from '../research/visual/choices.mjs';
import { alike, edits, isInterface, joinLines } from '../research/visual/lines.mjs';
import { findRegions, halfGray } from '../research/visual/regions.mjs';
import { chooser, lookAt } from '../research/visual/select.mjs';

const W = 540, H = 960;
/** A flat frame of one brightness, with lines of upright strokes standing in for words. */
function frame(shade, words = []) {
  const data = new Uint8ClampedArray(W * H * 4).fill(shade);
  for (const { y, gap = 12 } of words) for (let r = y; r < y + 32; r++) for (let x = 40; x < 360; x++) if (x % gap < gap / 2) data.fill(shade > 128 ? 0 : 255, (r * W + x) * 4, (r * W + x) * 4 + 3);
  return data;
}
const regions = (pixels) => findRegions(halfGray(pixels, W, H));
const look = (pixels) => lookAt(pixels, W, H);

describe('text regions', () => {
  it('are found where the words are, and not on a flat frame or a single edge', () => {
    const [box, ...rest] = regions(frame(60, [{ y: 400 }]));
    expect(rest).toEqual([]);
    expect(box.y).toBeLessThanOrEqual(400);
    expect(box.y + box.h).toBeGreaterThanOrEqual(432);
    expect(regions(frame(60))).toEqual([]);
    const halves = frame(20);
    halves.fill(230, (W * H * 4) / 2);
    expect(regions(halves)).toEqual([]);
  });
});

describe('frames kept while a clip plays', () => {
  const play = (budget, frames) => {
    const c = chooser(budget, SELECT);
    frames.forEach((f, i) => c.see(look(f), i));
    return c.kept().map((k) => k.time);
  };
  const title = frame(60, [{ y: 400 }]), other = frame(200, [{ y: 700, gap: 20 }]), blank = frame(120);

  it('drop near-duplicates, also when a scene comes back', () => {
    expect(play(3, [title, title, title])).toEqual([0]);
    expect(play(3, [title, title, other, other, title, title])).toHaveLength(2);
  });
  it('never exceed the budget, and give up a frame without words first', () => {
    expect(play(2, [blank, blank, title, title, other, other])).not.toContain(0);
    expect(play(2, [blank, blank, title, title, other, other])).toHaveLength(2);
    expect(play(1, [title, other, blank, title, other])).toHaveLength(1);
  });
});

describe('lines from several frames', () => {
  const line = (text, frame, y = 0.8, confidence = 80) => ({ text, frame, y, confidence });

  it('are joined when they say the same, keeping the surest reading', () => {
    const groups = joinLines([line('My tltle', 1, 0.1, 60), line('My title', 2, 0.1, 95), line('first words', 1), line('something else', 2)], SAME_TEXT);
    expect(groups.map((g) => [g.text, g.role])).toEqual([['My title', 'static'], ['first words', 'subtitle'], ['something else', 'subtitle']]);
  });
  it('compare letters in any script', () => {
    expect(edits('kitten', 'sitting')).toBe(3);
    expect(edits('chai', 'garam chai time', true)).toBe(0);
    expect(alike('गरम चाय', 'गरम चाय!')).toBe(1);
  });
  it('lose only what an app puts there', () => {
    for (const own of ['Follow', 'Liked by moss_and_fern and others', '1,204', '@quiet.lane', 'Send message']) expect(isInterface(own)).toBe(true);
    for (const real of ['Follow your own path', 'Share your lunch', 'घर का खाना', '']) expect(isInterface(real)).toBe(false);
  });
});

describe('controlled visual fixtures', () => {
  it('keeps original photographs and their derivatives in one split', () => {
    for (const key of ['sha1OfOriginal', 'sha256', 'file']) {
      expect(new Set(pictures.map((p) => p[key])).size).toBe(pictures.length);
    }
    for (const p of pictures) {
      expect(p.half in SEEDS).toBe(true);
      if (p.background) expect(p.background).toBe(p.half);
    }
  });

  it('uses available backgrounds and unique clip identifiers for every seed', () => {
    const ids = new Set();
    for (const [split, seeds] of Object.entries(SEEDS)) {
      const files = pictures.filter((p) => p.background === split).map((p) => p.file);
      expect(files.length).toBeGreaterThan(0);
      for (const seed of seeds) for (const clip of planClips(split, seed, files)) {
        expect(ids.has(clip.id)).toBe(false);
        ids.add(clip.id);
        for (const scene of clip.scenes) expect(files).toContain(scene.photo);
      }
    }
  });
});
