import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FRAME_TIMES_MS, samplePlayer } from '../src/content/media.ts';
import { isBetterFrame, textScore } from '../src/content/frame-text.ts';

const W = 240, H = 240;
/** `ink(x, y)` true paints a dark pixel on white. */
const picture = (ink) => {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ink(x, y)) data.fill(0, (y * W + x) * 4, (y * W + x) * 4 + 3);
  return data;
};
/** Upright strokes four pixels apart in one band, like a line of letters. */
const line = (x, y) => y >= 96 && y < 144 && x >= 24 && x < 200 && x % 8 < 4;

describe('textScore', () => {
  it('finds a line of lettering and nothing on a flat or two-tone picture', () => {
    expect(textScore(picture(line), W, H)).toBeGreaterThan(4);
    expect(textScore(picture(() => false), W, H)).toBe(0);
    expect(textScore(picture((x) => x > 120), W, H)).toBe(0);
    expect(textScore(picture((x, y) => (x - 120) ** 2 + (y - 120) ** 2 < 3600), W, H)).toBe(0);
  });
  it('copes with a picture smaller than one tile', () => {
    expect(textScore(new Uint8ClampedArray(10 * 10 * 4), 10, 10)).toBe(0);
  });
  it('replaces the kept frame only for clearly more lettering', () => {
    expect(isBetterFrame(0, null)).toBe(true);
    expect(isBetterFrame(1, 0)).toBe(false);
    expect(isBetterFrame(12, 10)).toBe(false);
    expect(isBetterFrame(14, 10)).toBe(true);
  });
});

describe('the frame that is kept', () => {
  let shown, drawn, video;
  beforeEach(() => {
    vi.useFakeTimers();
    shown = []; drawn = 0;
    video = Object.assign(document.createElement('video'), { captureStream: () => { throw new Error('no sound'); } });
    Object.defineProperties(video, { readyState: { value: 4 }, videoWidth: { value: W }, videoHeight: { value: H }, currentSrc: { value: 'blob:a', writable: true } });
    document.body.append(video);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
      drawImage: () => { drawn++; }, getImageData: () => ({ data: picture(shown[drawn - 1] ?? (() => false)) }),
    }));
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => `data:image/jpeg;base64,look${drawn}`);
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); video.remove(); });
  const none = () => false;

  it('is a later one when words appear later', () => {
    shown = [none, line, none];
    const finish = samplePlayer(video, () => true);
    vi.advanceTimersByTime(5000);
    expect(drawn).toBe(FRAME_TIMES_MS.length);
    expect(finish().frame).toMatch(/look2$/);
  });
  it('is the first one when nothing looks like text, or the view ends early', () => {
    const finish = samplePlayer(video, () => true);
    vi.advanceTimersByTime(500);
    expect(finish().frame).toMatch(/look1$/);
    vi.advanceTimersByTime(9000);
    expect(drawn).toBe(1);
  });
  it('is never taken from the next Reel in a reused player', () => {
    shown = [none, line, line];
    const finish = samplePlayer(video, () => true);
    vi.advanceTimersByTime(500);
    video.currentSrc = 'blob:b';
    vi.advanceTimersByTime(5000);
    expect(drawn).toBe(1);
    expect(finish().frame).toMatch(/look1$/);
  });
});
