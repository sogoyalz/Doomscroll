// Does a video frame look as if it has words on it?
//
// Reading words from a picture takes seconds, so only one frame per view is
// read. The first frame is often the wrong one: many Reels show their text a
// moment later. This cheap score lets the sampler keep the most promising
// frame instead. It recognises nothing and stores nothing.

/** Side of the squares that are judged one by one, in pixels. */
const TILE = 24;
/** Brightness step between neighbours that counts as an edge of a letter. */
const STEP = 70;
/** Letters turn dark-light-dark several times within a tile; an object's outline does it once or twice. */
const TURNS_PER_ROW = 3;

/**
 * How many tiles look like lettering, from RGBA pixels.
 *
 * A tile counts when at least a third of its rows change direction sharply
 * several times. Two tiles side by side are needed, because words are wide.
 */
export function textScore(pixels: Uint8ClampedArray, width: number, height: number): number {
  let score = 0;
  for (let top = 0; top + TILE <= height; top += TILE) {
    let before = false;
    for (let left = 0; left + TILE <= width; left += TILE) {
      let rows = 0;
      for (let y = top; y < top + TILE; y += 2) {
        let turns = 0;
        let direction = 0;
        let last = brightness(pixels, (y * width + left) * 4);
        for (let x = left + 2; x < left + TILE; x += 2) {
          const now = brightness(pixels, (y * width + x) * 4);
          const next = now - last > STEP ? 1 : last - now > STEP ? -1 : 0;
          if (next && next !== direction) {
            turns++;
            direction = next;
          }
          last = now;
        }
        if (turns >= TURNS_PER_ROW) rows++;
      }
      const lettered = rows >= TILE / 6;
      if (lettered && before) score++;
      before = lettered;
    }
  }
  return score;
}

function brightness(pixels: Uint8ClampedArray, i: number): number {
  return (pixels[i]! * 3 + pixels[i + 1]! * 6 + pixels[i + 2]!) / 10;
}

/** A later frame replaces the kept one only when it clearly has more lettering. */
export function isBetterFrame(score: number, kept: number | null): boolean {
  return kept === null || score > kept * 1.25 + 1;
}
