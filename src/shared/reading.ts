// What to read in a video frame, and what to keep of the words found.

export interface Reading {
  text: string;
  confidence: number;
  blocks?: { paragraphs: { lines: { words: { text: string; confidence: number }[] }[] }[] }[] | null;
}

/**
 * Words the recognizer is less sure of than this (0 to 100) are mostly patterns
 * in the picture. A search for scattered words sees many more of those.
 */
const SURE = { blocks: 65, scattered: 80 };

/** Asks for something instead of saying what the Reel is about. Only a line made of nothing else is dropped. */
const REQUEST = /^(?:(?:follow|like|likes|share|save|subscribe|comment|comments|link|bio|tap|swipe|up|in|for|more|and|the|now|us|me|please|dm|reply|send|message)\b[\s&+,.!|/]*)+$/i;

/** The words read with confidence, or empty when what is left is not worth keeping. */
export function confidentText(data: Reading, look: Look): string {
  const sure = SURE[look];
  const lines = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
  const text = lines.some((line) => line.words.length)
    ? lines
        .map((line) => line.words.filter((w) => w.confidence >= sure).map((w) => w.text).join(' '))
        .filter((line) => line && !REQUEST.test(line))
        .join(' ')
    : data.confidence >= sure
      ? data.text
      : '';
  return /(?:[a-z]{3}|[\u0900-\u097f]{3})/iu.test(text) ? text.trim().slice(0, 350) : '';
}

/**
 * Leaves only near-white pixels, as black on white. Words on Reels are mostly
 * white, and this removes the picture behind them. Changes `pixels` in place.
 */
export function keepNearWhite(pixels: Uint8ClampedArray): void {
  for (let i = 0; i < pixels.length; i += 4) {
    const ink = Math.min(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) > 200 ? 0 : 255;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = ink;
  }
}

/**
 * Two looks at a frame. `blocks` searches the frame as it is for whole blocks
 * of text and finds words on a solid box, which a search for scattered words
 * misses almost completely. `scattered` is for frames where that finds
 * nothing: it searches everywhere, on the near-white pixels only. Measured in
 * scripts/bench-reading.mjs.
 */
export type Look = 'blocks' | 'scattered';
/** Tesseract's page segmentation mode for each look. */
export const PAGE_MODE: Record<Look, '3' | '11'> = { blocks: '3', scattered: '11' };

export async function readFrame(recognize: (look: Look) => Promise<Reading>): Promise<string> {
  return confidentText(await recognize('blocks'), 'blocks') || confidentText(await recognize('scattered'), 'scattered');
}
