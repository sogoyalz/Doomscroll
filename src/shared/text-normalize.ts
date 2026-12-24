// Text normalisation for lexicon matching.
//
// The rules classifier matches whole tokens against curated terms. Exact
// matching misses text a reader would recognise at once: "saaad", "udas" for
// "udaas", "stressful" for "stress", "puppy's" for "puppy", "#mealprep" for
// "meal prep". Adding every variant to the lexicon does not scale and makes
// the lexicon unmaintainable. This module generalises the matching instead.
//
// Every expansion here is conservative and one-directional:
//   - Unicode forms are unified (NFC, nukta, chandrabindu, curly quotes) and
//     characters nobody can see are dropped.
//   - Letter runs of three or more are collapsed. English never repeats a
//     letter three times, so this cannot merge two real English words.
//   - Inflection is folded only when the stem is itself a lexicon word, and
//     only for -s/-es/-ies, -ed, -ing, -ful and -ness. Not -ly ("lovely" is
//     not romance) and not -er ("player" is not "play").
//   - Romanised Hindi spelling variants are folded only onto the explicit list
//     of romanised lexicon terms, never onto English ones, and an English word
//     that folds onto one of them is excluded (scripts/fold-collisions.mjs).
//   - A compound hashtag is split only when every part is known vocabulary.
//
// None of this adds vocabulary. It changes which written forms reach the
// vocabulary that already exists.

/** Soft hyphen, zero-width space, word joiner, byte-order mark and direction marks: never part of a word. */
const INVISIBLE = /[\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
/**
 * A letter with its vowel signs and joiners, which some Hindi keyboards add. The joiners
 * inside an emoji (👩‍🍳) follow a picture, not a letter, and hold it together.
 */
const LETTER_WITH_JOINERS = /\p{L}[\u0300-\u036f\u0900-\u0903\u093a-\u094f\u200c\u200d]+/gu;

/** Text without the characters nobody can see. Runs before words or hashtags are cut out. */
export function dropInvisible(text: string): string {
  return text.replace(INVISIBLE, '').replace(LETTER_WITH_JOINERS, (part) => part.replace(/[\u200c\u200d]/g, ''));
}

/** Unicode forms that must compare equal before anything else runs. */
export function unifyForms(text: string): string {
  return (
    dropInvisible(text)
      .normalize('NFC')
      // Nukta: क़ and क are spelled interchangeably in practice.
      .replace(/़/g, '')
      // Chandrabindu and anusvara are used interchangeably (हूँ / हूं).
      .replace(/ँ/g, 'ं')
      .replace(/[‘’ʼ]/g, "'")
  );
}

/** Lower-cased, unified, whitespace-squeezed text ready for matching. */
export function matchText(text: string): string {
  return unifyForms(text).toLowerCase().replace(/\s+/g, ' ').trim();
}

const LONG_RUN = /(\p{L})\1{2,}/gu;

/**
 * A token with every run of three or more identical letters collapsed to one
 * letter, and to two. "saaad" → sad / saad, "goooood" → god / good. Empty when
 * the token has no such run.
 */
const HAS_LONG_RUN = /(\p{L})\1{2,}/u;

export function elongationVariants(token: string): string[] {
  if (!HAS_LONG_RUN.test(token)) return [];
  const one = token.replace(LONG_RUN, '$1');
  const two = token.replace(LONG_RUN, '$1$1');
  return one === two ? [one] : [one, two];
}

/** Whole text with letter runs collapsed (for phrase matching). */
export function collapseElongation(text: string, keep: 1 | 2): string {
  return text.replace(LONG_RUN, keep === 1 ? '$1' : '$1$1');
}

const LATIN_WORD = /^[a-z']+$/;
const DOUBLE_CONSONANT_END = /([b-df-hj-np-tv-z])\1$/;

/**
 * Candidate lexicon forms of an inflected English token. The caller keeps a
 * candidate only when it is a lexicon word, so a wrong guess costs nothing.
 */
export function stemCandidates(token: string): string[] {
  let word = token;
  const out: string[] = [];
  // Possessive: "puppy's", "creators'".
  if (word.endsWith("'s")) {
    word = word.slice(0, -2);
    out.push(word);
  } else if (word.endsWith("'")) {
    word = word.slice(0, -1);
    out.push(word);
  }
  if (!LATIN_WORD.test(word) || word.length < 5) return out;
  const add = (stem: string) => {
    if (stem.length >= 3) out.push(stem);
  };
  const undouble = (stem: string) => {
    add(stem);
    add(`${stem}e`);
    if (DOUBLE_CONSONANT_END.test(stem)) add(stem.slice(0, -1));
  };
  if (word.endsWith('iness')) add(`${word.slice(0, -5)}y`);
  if (word.endsWith('ness')) add(word.slice(0, -4));
  if (word.endsWith('ful')) add(word.slice(0, -3));
  if (word.endsWith('ing')) undouble(word.slice(0, -3));
  if (word.endsWith('ied')) add(`${word.slice(0, -3)}y`);
  else if (word.endsWith('ed')) undouble(word.slice(0, -2));
  if (word.endsWith('ies')) {
    // "puppies" → puppy, but "movies" → movie.
    add(`${word.slice(0, -3)}y`);
    add(word.slice(0, -1));
  } else if (/(?:s|x|z|ch|sh)es$/.test(word)) add(word.slice(0, -2));
  else if (word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) add(word.slice(0, -1));
  return out;
}

/**
 * Romanised Hindi spelled the way it sounds has many spellings: udaas / udas
 * / udaaas, gussa / ghussa, pyaar / pyar, toot / tut. Folding maps them to one
 * key. Applied only to compare a token with the explicit romanised terms.
 */
export function foldRomanised(token: string): string {
  if (token.toLowerCase() === 'piyar') return 'pyar';
  return token
    .toLowerCase()
    .replace(/a{2,}/g, 'a')
    .replace(/(?:ee|ii)+/g, 'i')
    .replace(/(?:oo|uu)+/g, 'u')
    .replace(/ph/g, 'f')
    .replace(/([gkdtcbj])h/g, '$1')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/q/g, 'k')
    .replace(/([b-df-hj-np-tv-z])\1+/g, '$1')
    .replace(/([aeiou])h$/, '$1');
}

/**
 * Splits an uncurated compound hashtag into two known parts: "mealprep" →
 * ["meal", "prep"], "sadstatus" → ["sad", "status"]. Every character must be
 * covered by known vocabulary, so "sadhguru" stays whole. Null when no split
 * qualifies; the first (longest-left) qualifying split wins.
 */
export function segmentHashtag(tag: string, known: (part: string) => boolean): string[] | null {
  if (!/^[a-z]{6,}$/.test(tag)) return null;
  for (let cut = tag.length - 3; cut >= 3; cut--) {
    const left = tag.slice(0, cut);
    const right = tag.slice(cut);
    if (known(left) && known(right)) return [left, right];
  }
  return null;
}

/**
 * Common tag words that carry no category of their own. A compound with one
 * of these ("sadstatus", "dancevideo") is about its other part.
 */
export const TAG_FILLERS: ReadonlySet<string> = new Set([
  'status', 'quotes', 'quote', 'video', 'videos', 'reel', 'reels', 'edit', 'edits', 'vibes',
  'life', 'daily', 'lover', 'lovers', 'prep', 'tips', 'post', 'page', 'time', 'day', 'gram',
  'clips', 'clip', 'shorts', 'trend', 'trending', 'viral', 'world', 'club', 'mood',
]);
