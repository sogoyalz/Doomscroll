// Finds places in a frame that look like lettering, without reading them.
// Runs in a browser page or in Node: it only needs RGBA pixels.

export const REGION = {
  cell: 8, // side of a cell, in half-size pixels
  contrast: 120, // brightness between the lightest and darkest pixel of a cell with a letter in it
  twoTone: 0.5, // share of a cell's pixels near its lightest or darkest: letters have two tones, leaves have many
  minCells: 4, // cells side by side that make a line
  maxHeight: 0.14, // taller than this part of the frame is texture, not a few lines of text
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
export function findRegions({ gray, w, h }, set = REGION) {
  const { cell } = set, cols = Math.floor(w / cell), rows = Math.floor(h / cell);
  const lines = [];
  for (let r = 0; r < rows; r++) {
    let from = -1, last = -1, hits = 0;
    for (let c = 0; c <= cols + 1; c++) {
      if (c < cols && lettered(gray, w, c * cell, r * cell, set)) {
        if (from < 0) { from = c; hits = 0; }
        last = c; hits++;
      } else if (from >= 0 && c - last > 1) { // One empty cell is a gap between words.
        if (hits >= set.minCells) lines.push({ x0: from, x1: last, y0: r, y1: r, hits });
        from = -1;
      }
    }
  }
  // Rows of cells above each other that share most of their width are one piece of text.
  const boxes = [];
  for (const line of lines) {
    const above = boxes.find((b) => line.y0 - b.y1 <= 1 && line.y0 > b.y1 && Math.min(b.x1, line.x1) - Math.max(b.x0, line.x0) + 1 >= 0.6 * Math.min(b.x1 - b.x0 + 1, line.x1 - line.x0 + 1));
    if (!above) { boxes.push({ ...line }); continue; }
    above.x0 = Math.min(above.x0, line.x0); above.x1 = Math.max(above.x1, line.x1); above.y1 = line.y1; above.hits += line.hits;
  }
  const size = cell * 2;
  return boxes.filter((b) => (b.y1 - b.y0 + 1) * cell <= set.maxHeight * h)
    .map((b) => ({ x: b.x0 * size, y: b.y0 * size, w: (b.x1 - b.x0 + 1) * size, h: (b.y1 - b.y0 + 1) * size, score: b.hits }))
    .sort((p, q) => q.score - p.score);
}

/** Two solid tones far apart, with light and dark taking turns along a row. */
function lettered(gray, w, x, y, { cell, contrast, twoTone }) {
  let low = 255, high = 0;
  for (let r = y; r < y + cell; r++) for (let i = r * w + x; i < r * w + x + cell; i++) { if (gray[i] < low) low = gray[i]; if (gray[i] > high) high = gray[i]; }
  if (high - low < contrast) return false;
  const near = (high - low) * 0.2;
  let light = 0, dark = 0, turns = 0;
  for (let r = y; r < y + cell; r++) {
    let tone = 0;
    for (let i = r * w + x; i < r * w + x + cell; i++) {
      const now = gray[i] >= high - near ? 1 : gray[i] <= low + near ? -1 : 0;
      if (now > 0) light++; else if (now < 0) dark++;
      if (now && tone && now !== tone) turns++;
      if (now) tone = now;
    }
  }
  return light >= 5 && dark >= 5 && light + dark >= twoTone * cell * cell && turns >= 5;
}
