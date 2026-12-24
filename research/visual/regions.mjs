// Finds places in a frame that look like lettering, without reading them.
// Runs in a browser page or in Node: it only needs RGBA pixels.

export const REGION = {
  step: 45, // brightness change that counts as the edge of a letter
  cell: 8, // side of a cell, in half-size pixels
  minEdges: 0.1, // share of a cell's pixels that must be edges
  minCells: 3, // cells side by side that make a line
  maxHeight: 0.14, // a "line" taller than this part of the frame is texture
  ink: 0.12, // share of the box in its brightest or darkest solid colour
};

/** Brightness at half size, by reading one pixel of every four. */
export function halfGray(pixels, width, height) {
  const w = width >> 1, h = height >> 1, gray = new Uint8Array(w * h);
  for (let y = 0, i = 0; y < h; y++) {
    let p = y * 2 * width * 4;
    for (let x = 0; x < w; x++, i++, p += 8) gray[i] = (pixels[p] * 3 + pixels[p + 1] * 6 + pixels[p + 2]) / 10;
  }
  return { gray, w, h };
}

/** Boxes that look like lines of text, in full-size pixels, best first. */
export function findRegions(half, set = REGION) {
  const { gray, w, h } = half;
  const { cell, step } = set;
  const cols = Math.floor(w / cell), rows = Math.floor(h / cell);
  const texty = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let up = 0, down = 0;
    for (let y = r * cell; y < (r + 1) * cell; y++) {
      const from = Math.max(1, c * cell), to = Math.min(w - 1, (c + 1) * cell);
      for (let i = y * w + from; i < y * w + to; i++) {
        const d = gray[i + 1] - gray[i - 1];
        if (d > step) up++; else if (d < -step) down++;
      }
    }
    // A letter has a left and a right side, so both directions must appear.
    if (up + down >= set.minEdges * cell * cell && Math.min(up, down) * 4 >= Math.max(up, down)) texty[r * cols + c] = 1;
  }
  // Close one-cell gaps between words, then join touching cells.
  for (let r = 0; r < rows; r++) for (let c = 1; c < cols - 1; c++) {
    const i = r * cols + c;
    if (!texty[i] && texty[i - 1] === 1 && texty[i + 1] === 1) texty[i] = 2;
  }
  const boxes = [], seen = new Uint8Array(cols * rows);
  for (let start = 0; start < texty.length; start++) {
    if (!texty[start] || seen[start]) continue;
    const queue = [start]; seen[start] = 1;
    let x0 = cols, x1 = 0, y0 = rows, y1 = 0, cells = 0;
    while (queue.length) {
      const i = queue.pop(), c = i % cols, r = (i - c) / cols;
      cells++; x0 = Math.min(x0, c); x1 = Math.max(x1, c); y0 = Math.min(y0, r); y1 = Math.max(y1, r);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const cc = c + dc, rr = r + dr, j = rr * cols + cc;
        if (cc >= 0 && rr >= 0 && cc < cols && rr < rows && texty[j] && !seen[j]) { seen[j] = 1; queue.push(j); }
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < set.minCells || bw < bh || bh * cell > set.maxHeight * h || cells < 0.4 * bw * bh) continue;
    const solid = solidInk(gray, w, x0 * cell, y0 * cell, bw * cell, bh * cell);
    if (solid < set.ink) continue;
    boxes.push({ x: x0 * cell * 2, y: y0 * cell * 2, w: bw * cell * 2, h: bh * cell * 2, score: cells * solid });
  }
  return boxes.sort((a, b) => b.score - a.score);
}

/** Share of the box in the solid colour at one end of its brightness range. Letters have one colour; leaves do not. */
function solidInk(gray, w, x, y, bw, bh) {
  const count = new Uint32Array(256);
  for (let r = y; r < y + bh; r++) for (let i = r * w + x; i < r * w + x + bw; i++) count[gray[i]]++;
  const total = bw * bh;
  let low = 0, high = 255, sum = 0;
  while (sum + count[low] < total * 0.02) sum += count[low++];
  sum = 0;
  while (sum + count[high] < total * 0.02) sum += count[high--];
  let dark = 0, light = 0;
  for (let i = 0; i <= 14; i++) { dark += count[Math.min(255, low + i)]; light += count[Math.max(0, high - i)]; }
  return Math.max(dark, light) / total;
}
