// Text cleaning, one change at a time. General rules only: no word lists.
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;
const HAS_HINDI = /\p{Script=Devanagari}/u;

export const nfc = (text) => text.normalize('NFC');
/** Also turns styled letters (𝗯𝗼𝗹𝗱, ｗｉｄｅ) into plain ones. */
export const nfkc = (text) => text.normalize('NFKC');
export const noNukta = (text) => text.normalize('NFD').replace(/\u093C/g, '').normalize('NFC');
/** A joiner between emoji is part of the emoji and stays. */
export const noZeroWidth = (text) => text.replace(ZERO_WIDTH, (mark, at) => (mark === '\u200D' && /\p{Emoji}\uFE0F?$/u.test(text.slice(0, at)) ? mark : ''));

/** Spelling variants of Hindi in Latin letters, folded by sound. The same rules as `foldRomanised` in the extension. */
export const foldWord = (word) => word.toLowerCase().replace(/a{2,}/g, 'a').replace(/(?:ee|ii)+/g, 'i').replace(/(?:oo|uu)+/g, 'u').replace(/ph/g, 'f')
  .replace(/([gkdtcbj])h/g, '$1').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k').replace(/([b-df-hj-np-tv-z])\1+/g, '$1').replace(/([aeiou])h$/, '$1');

/** Changes each word in Latin letters that `wanted` accepts. Hashtags are left alone unless `tags`. */
export const eachWord = (text, change, wanted = () => true) => text.replace(/[\p{L}\p{M}]+/gu, (word, at) => (/^[A-Za-z]+$/.test(word) && wanted(word, at, text) ? change(word) : word));

/**
 * Cuts a joined hashtag into the likeliest words. `cost` gives the cost of a
 * word (a tokenizer's own piece scores will do) or undefined for an unknown one.
 */
export function splitTag(tag, cost) {
  const best = [{ cost: 0, cut: 0 }];
  for (let end = 1; end <= tag.length; end++) {
    best[end] = { cost: Infinity, cut: 0 };
    for (let start = Math.max(0, end - 16); start < end; start++) {
      const c = cost(tag.slice(start, end));
      if (c !== undefined && best[start].cost + c < best[end].cost) best[end] = { cost: best[start].cost + c, cut: start };
    }
  }
  if (best[tag.length].cost === Infinity) return [tag];
  const out = [];
  for (let end = tag.length; end > 0; end = best[end].cut) out.unshift(tag.slice(best[end].cut, end));
  return out;
}
export const splitTags = (text, cost) => text.replace(/#([A-Za-z]{4,})/g, (_, tag) => splitTag(tag.toLowerCase(), cost).join(' '));
/** Costs from how often people used each word: [word, times English, times Hindi]. Rare words cost more, unknown ones cannot be used. */
export function countCosts(rows) {
  const total = rows.reduce((s, [, en, hi]) => s + en + hi, 0);
  const costs = new Map(rows.filter(([w]) => w.length > 1).map(([w, en, hi]) => [w, Math.log(total / (en + hi))]));
  return (word) => costs.get(word);
}
/** Costs from a sentence model's tokenizer: pieces that begin a word. Single letters are not words here. */
export function pieceCosts(tokenizer) {
  const costs = new Map(tokenizer.model.vocab.filter(([piece]) => /^▁[a-z]{2,}$/.test(piece)).map(([piece, score]) => [piece.slice(1), -score]));
  return (word) => costs.get(word);
}

const VOWELS = { aa: ['आ', 'ा'], a: ['अ', ''], ee: ['ई', 'ी'], ii: ['ई', 'ी'], i: ['इ', 'ि'], oo: ['ऊ', 'ू'], uu: ['ऊ', 'ू'], u: ['उ', 'ु'], e: ['ए', 'े'], ai: ['ऐ', 'ै'], o: ['ओ', 'ो'], au: ['औ', 'ौ'], ei: ['ए', 'े'], ou: ['औ', 'ौ'] };
const CONSONANTS = { cch: 'च्छ', chh: 'छ', kh: 'ख', gh: 'घ', ch: 'च', jh: 'झ', th: 'थ', dh: 'ध', ph: 'फ', bh: 'भ', sh: 'श', gy: 'ज्ञ', ksh: 'क्ष', k: 'क', g: 'ग', c: 'क', j: 'ज', t: 'त', d: 'द', n: 'न', p: 'प', b: 'ब', m: 'म', y: 'य', r: 'र', l: 'ल', v: 'व', w: 'व', s: 'स', h: 'ह', f: 'फ', z: 'ज', q: 'क', x: 'क्स' };
const take = (word, at, table) => { for (let n = 3; n > 0; n--) { const part = word.slice(at, at + n); if (part.length === n && Object.hasOwn(table, part)) return part; } return null; };

/** One Hindi word in Latin letters → Devanagari, by rule. Retroflex and dental letters cannot be told apart, so dental is used. */
export function toDevanagari(word) {
  const w = word.toLowerCase();
  let out = ''; let last = null; // the consonant just written, still without a vowel
  for (let at = 0; at < w.length;) {
    const vowel = take(w, at, VOWELS);
    if (vowel) {
      const end = at + vowel.length === w.length;
      const [alone, mark] = VOWELS[end && last ? { a: 'aa', i: 'ee', u: 'oo' }[vowel] ?? vowel : vowel];
      out += last ? mark : alone;
      last = null; at += vowel.length;
      continue;
    }
    const cons = take(w, at, CONSONANTS);
    if (!cons) { out += w[at++]; last = null; continue; }
    const next = at + cons.length;
    const nasal = cons === 'n' && out && !last && (next === w.length ? /(?:[eiu]|oo|aa)$/.test(w.slice(0, at)) && w.length > 3 : /^(?:[kgcjtdpb])/.test(w.slice(next)));
    if (nasal) { out += 'ं'; at = next; continue; }
    // Letters that join: doubled, before y, after s, and any pair that starts a word. Otherwise an unwritten "a" lies between.
    if (last && (last === cons || cons === 'y' || /^sh?$/.test(last) && /^[tkpm]/.test(cons) || [...out].length === 1)) out += '्';
    out += CONSONANTS[cons]; last = cons; at = next;
  }
  return out;
}

const LETTERS = { क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h' };
const MARKS = { 'ा': 'aa', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e' };
const ALONE = { अ: 'a', आ: 'aa', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o' };

/** One Devanagari word → everyday Latin letters. The unspoken "a" is dropped at the end of a word and between single consonants. */
export function toLatin(word) {
  const parts = []; // [consonants, vowel or null when unwritten]
  for (const c of noNukta(word)) {
    const last = parts.at(-1);
    if (LETTERS[c]) parts.push([LETTERS[c], null]);
    else if (MARKS[c] && last) last[1] = MARKS[c];
    else if (c === '्' && last) last[1] = '';
    else if (c === 'ं' || c === 'ँ') { if (last && last[1] === null) last[1] = 'a'; if (last?.[1] === 'e') last[1] = 'ei'; parts.push(['n', '']); }
    else if (ALONE[c]) parts.push(['', ALONE[c]]);
    else if (c !== 'ः') parts.push([c, '']);
  }
  for (let i = parts.length - 1; i > 0; i--) if (parts[i][1] === null) {
    const [before, after] = [parts[i - 1], parts[i + 1]];
    const free = !after || (before[1] !== '' && after[0] && after[1] !== '' && after[1] !== null);
    parts[i][1] = free ? '' : 'a';
  }
  return parts.map(([c, v]) => c + (v ?? 'a')).join('').replace(/aa$/, 'a');
}
export const latinText = (text) => (HAS_HINDI.test(text) ? noZeroWidth(text).replace(/\p{Script=Devanagari}+/gu, toLatin) : text);
