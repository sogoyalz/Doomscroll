import { describe, expect, it, vi } from 'vitest';
import { confidentText, keepNearWhite, readFrame } from '../src/shared/reading.ts';

const word = (text, confidence = 90) => ({ text, confidence });
const page = (...lines) => ({
  text: '', confidence: 0,
  blocks: [{ paragraphs: [{ lines: lines.map((line) => ({ words: line.map((w) => (typeof w === 'string' ? word(w) : w)) })) }] }],
});
const nothing = { text: '', confidence: 0, blocks: [] };

describe('words kept from a frame', () => {
  it('keeps confident words and drops the rest', () => {
    expect(confidentText(page(['easy', word('~|', 20), 'dal']), 'blocks')).toBe('easy dal');
    expect(confidentText(page(['ab'], ['1']), 'blocks')).toBe('');
    expect(confidentText({ text: 'exam tips', confidence: 80, blocks: null }, 'blocks')).toBe('exam tips');
    expect(confidentText({ text: 'exam tips', confidence: 40, blocks: null }, 'blocks')).toBe('');
  });

  it('drops a line that only asks for something, never a line that says more', () => {
    expect(confidentText(page(['easy', 'dal'], ['FOLLOW', 'for', 'more!'], ['Link', 'in', 'bio']), 'blocks')).toBe('easy dal');
    expect(confidentText(page(['Like', '&', 'share']), 'blocks')).toBe('');
    expect(confidentText(page(['Follow', 'your', 'dreams']), 'blocks')).toBe('Follow your dreams');
    expect(confidentText(page(['likely']), 'blocks')).toBe('likely');
    expect(confidentText(page(['परीक्षा', 'की', 'तैयारी']), 'blocks')).toBe('परीक्षा की तैयारी');
  });
});

it('asks for more certainty from a search for scattered words', () => {
  const unsure = page([word('easy', 79), word('dal', 85)]);
  expect(confidentText(unsure, 'blocks')).toBe('easy dal');
  expect(confidentText(unsure, 'scattered')).toBe('dal');
});

describe('looking at a frame', () => {
  it('looks for blocks first and stops when that finds words', async () => {
    const recognize = vi.fn(async () => page(['easy', 'dal']));
    expect(await readFrame(recognize)).toBe('easy dal');
    expect(recognize.mock.calls).toEqual([['blocks']]);
  });

  it('looks for scattered words only when there were none', async () => {
    const recognize = vi.fn(async (look) => (look === 'blocks' ? nothing : page(['easy', 'dal'])));
    expect(await readFrame(recognize)).toBe('easy dal');
    expect(recognize).toHaveBeenCalledTimes(2);
    expect(await readFrame(async () => nothing)).toBe('');
  });

  it('passes a failure on, so the reader is restarted', async () => {
    await expect(readFrame(async () => { throw new Error('stopped'); })).rejects.toThrow('stopped');
  });
});

it('keeps near-white pixels as ink and nothing else', () => {
  const pixels = Uint8ClampedArray.from([255, 250, 201, 255, 255, 255, 200, 255, 0, 0, 0, 255]);
  keepNearWhite(pixels);
  expect([...pixels]).toEqual([0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255]);
});
