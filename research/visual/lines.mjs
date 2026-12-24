// What to do with the words read from several frames of one clip.

export const clean = (text) => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

/** Fewest single-letter changes that turn `a` into `b`. With `anywhere`, into the best-fitting stretch of `b`. */
export function edits(a, b, anywhere = false) {
  const s = [...a], t = [...b];
  let row = Array.from({ length: t.length + 1 }, (_, j) => (anywhere ? 0 : j));
  for (let i = 1; i <= s.length; i++) {
    const next = [i];
    for (let j = 1; j <= t.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
    row = next;
  }
  return anywhere ? Math.min(...row) : row[t.length];
}

/** 1 for the same letters, 0 for nothing in common. */
export function alike(a, b) {
  const x = clean(a), y = clean(b), longest = Math.max([...x].length, [...y].length);
  return longest ? 1 - edits(x, y) / longest : 1;
}

/**
 * Joins lines that say the same. `lines` are { text, frame, y, confidence },
 * y from 0 to 1. A line seen in the same place in most frames is `static`; one
 * that shares its place with other words is a `subtitle`.
 */
export function joinLines(lines, same) {
  const groups = [];
  for (const line of lines) {
    const group = groups.find((g) => alike(g.text, line.text) >= same);
    if (!group) { groups.push({ ...line, lines: [line] }); continue; }
    group.lines.push(line);
    if (line.confidence > group.confidence) Object.assign(group, { text: line.text, confidence: line.confidence });
  }
  const frames = new Set(lines.map((l) => l.frame)).size;
  return groups.map(({ text, y, confidence, lines: own }) => {
    const seen = new Set(own.map((l) => l.frame));
    const neighbours = groups.some((g) => g.lines !== own && Math.abs(g.y - y) < 0.04 && !g.lines.some((l) => seen.has(l.frame)));
    const role = frames < 2 ? 'unknown' : neighbours ? 'subtitle' : seen.size * 2 > frames ? 'static' : 'other';
    return { text, y, confidence, frames: seen.size, role, lines: own };
  });
}

/** Words of an app's own buttons and labels. Written before any clip was read. */
const BUTTON = new Set(('follow following followers like likes liked by and others comment comments share send message reply view all add a the original audio reels reel '
  + 'suggested for you sponsored see translation more less save saved home search profile watch again turn on sound off tap to unmute').split(' '));
const COUNT = /^[\d.,]+\s?[kmb]?$/i;
const HANDLE = /^@?[a-z0-9]+(?:[._][a-z0-9]+)+$/i;

/** Only a line made of nothing but button words, counts and account names is the app's own. */
export function isInterface(text) {
  const words = text.trim().split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}@]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
  return words.length > 0 && words.every((w) => BUTTON.has(w.toLowerCase()) || COUNT.test(w) || HANDLE.test(w));
}
