// Chooses a few frames while a clip plays: skips near-duplicates, waits for
// movement to settle, and never holds more than its budget. Runs in a browser
// page or in Node.
import { findRegions, halfGray } from './regions.mjs';

const GRID = { cols: 18, rows: 32 };
const INK = 8;

/** What one look remembers of a frame: a tiny brightness grid, and the pattern inside each text region. */
export function lookAt(pixels, width, height) {
  const half = halfGray(pixels, width, height);
  const { gray, w, h } = half;
  const grid = new Float32Array(GRID.cols * GRID.rows);
  const count = new Uint16Array(grid.length);
  for (let y = 0; y < h; y += 2) {
    const row = Math.floor((y * GRID.rows) / h) * GRID.cols;
    for (let x = 0; x < w; x += 2) { const i = row + Math.floor((x * GRID.cols) / w); grid[i] += gray[y * w + x]; count[i]++; }
  }
  for (let i = 0; i < grid.length; i++) grid[i] /= count[i];
  const boxes = findRegions(half);
  // Bright or dark, for every fourth pixel inside the regions: the same words give the same pattern.
  const ink = new Map();
  for (const b of boxes) for (let y = b.y; y < b.y + b.h; y += INK) for (let x = b.x; x < b.x + b.w; x += INK) {
    ink.set((y / INK) * 4096 + x / INK, gray[(y >> 1) * w + (x >> 1)] > 128 ? 1 : 0);
  }
  return { grid, ink, boxes, lettering: boxes.reduce((s, b) => s + b.w * b.h, 0) };
}

export function sceneChange(a, b) {
  let sum = 0;
  for (let i = 0; i < a.grid.length; i++) sum += Math.abs(a.grid[i] - b.grid[i]);
  return sum / a.grid.length;
}

/** Share of the lettering of both looks that is not the same, 0 to 1. */
export function inkChange(a, b) {
  let same = 0;
  for (const [at, value] of a.ink) if (b.ink.get(at) === value) same++;
  const all = a.ink.size + b.ink.size - same;
  return all ? 1 - same / all : 0;
}

/** 1 or more means another scene or another text. */
export const change = (a, b, set) => Math.max(sceneChange(a, b) / set.scene, inkChange(a, b) / set.ink);

/**
 * Feed looks in order with `see(look, time)`. `kept()` gives the chosen ones at
 * any moment, because nobody knows when the viewer leaves.
 */
export function chooser(budget, set) {
  const kept = [];
  let before = null, waited = 0;
  return {
    see(look, time) {
      const moving = before !== null && change(look, before, set) >= set.settled;
      before = look;
      if (moving && kept.length && ++waited < set.patience) return;
      waited = 0;
      const item = { look, time };
      const twin = kept.findIndex((k) => change(k.look, look, set) < 1);
      if (twin >= 0) {
        // The same frame with clearly more lettering, such as words that have finished appearing.
        if (look.lettering > kept[twin].look.lettering * 1.25) kept[twin] = item;
        return;
      }
      kept.push(item);
      if (kept.length > budget) kept.splice(weakest(kept, set), 1);
    },
    kept: () => [...kept].sort((a, b) => a.time - b.time),
  };
}

/** A frame without lettering goes first, if others have some. Otherwise the poorer one of the two most alike. */
function weakest(kept, set) {
  const blank = kept.filter((k) => !k.look.lettering);
  const pool = blank.length && blank.length < kept.length ? blank : kept;
  if (pool.length === 1) return kept.indexOf(pool[0]);
  let worst = Infinity, out = pool[0];
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    const d = change(pool[i].look, pool[j].look, set);
    if (d < worst) { worst = d; out = pool[j].look.lettering > pool[i].look.lettering * 1.25 ? pool[i] : pool[j]; }
  }
  return kept.indexOf(out);
}
