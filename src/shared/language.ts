// Writing-system detection for reel text.
//
// Not language identification: the lexicon covers English, romanised Hindi
// (Hinglish) and Devanagari, and the question this answers is whether the
// classifier had any chance of reading the text. Script is cheap, exact and
// cannot be fooled by a short caption the way statistical language ID can.

import { ROMANISED_HINDI } from './lexicon.js';
import { foldRomanised } from './text-normalize.js';

export type Script = 'latin' | 'devanagari' | 'mixed' | 'other' | 'none';

/** Fewer letters than this says nothing about the script. */
const MIN_LETTERS = 3;

/** A second script needs this share of the letters to make the text mixed. */
const MIXED_SHARE = 0.2;

const LATIN = /[A-Za-zÀ-ɏ]/u;
const DEVANAGARI = /[ऀ-ॿ]/u;
const LETTER = /\p{L}/u;

export function detectScript(text: string | null | undefined): Script {
  if (!text) return 'none';
  let latin = 0;
  let devanagari = 0;
  let other = 0;
  for (const char of text) {
    if (LATIN.test(char)) latin++;
    else if (DEVANAGARI.test(char)) devanagari++;
    else if (LETTER.test(char)) other++;
  }
  const total = latin + devanagari + other;
  if (total < MIN_LETTERS) return 'none';
  const present = [latin, devanagari, other].filter((n) => n / total >= MIXED_SHARE).length;
  if (present > 1) return 'mixed';
  if (latin >= devanagari && latin >= other) return 'latin';
  if (devanagari >= other) return 'devanagari';
  return 'other';
}

/**
 * Common romanised-Hindi function words that are not also English words.
 * ("main", "to", "me", "the" are excluded for that reason.)
 */
const HINGLISH_MARKERS = new Set([
  'hai', 'hain', 'nahi', 'nahin', 'kya', 'kyu', 'kyun', 'mein', 'mai', 'ke', 'ki', 'ka',
  'ko', 'se', 'yaar', 'bhai', 'aur', 'bhi', 'toh', 'tum', 'tera', 'teri', 'mera', 'meri',
  'apna', 'apni', 'kuch', 'sab', 'abhi', 'jab', 'wala', 'wali', 'hum', 'humko', 'mujhe',
  'tujhe', 'kaise', 'kaisa', 'accha', 'acha', 'bahut', 'bohot', 'thoda', 'kar', 'karo',
  'raha', 'rahi', 'gaya', 'gayi', 'hoga', 'tha', 'thi', 'woh', 'yeh', 'ye', 'wo',
  'ek', 'galti', 'galati', 'maaf', 'samay', 'liye', 'shayad', 'mujhse', 'tumse',
  'aise', 'waise', 'paas', 'kab', 'kahan', 'yahan', 'wahan', 'kyunki', 'lekin', 'magar',
]);

/** Two distinct markers: one alone ("ki", "ka") occurs in names and other languages. */
const HINGLISH_MIN_MARKERS = 2;

let romanisedFolds: Set<string> | null = null;

/** Folded forms of the lexicon's romanised Hindi words (built on first use). */
function isRomanisedTerm(token: string): boolean {
  romanisedFolds ??= new Set(
    [...ROMANISED_HINDI].filter((term) => !term.includes(' ')).map(foldRomanised),
  );
  return /^[a-z]+$/.test(token) && romanisedFolds.has(foldRomanised(token));
}

/**
 * Whether Latin text reads as romanised Hindi: two distinct function words,
 * or one function word beside a romanised Hindi content word ("bahut udaas",
 * "dil toot gaya yaar"). A single function word alone is not enough.
 */
export function looksHinglish(text: string | null | undefined): boolean {
  if (!text) return false;
  const seen = new Set<string>();
  let content = false;
  for (const token of text.toLowerCase().split(/[^\p{L}\p{M}']+/u)) {
    if (HINGLISH_MARKERS.has(token)) seen.add(token);
    else if (!content && isRomanisedTerm(token)) content = true;
    if (seen.size >= HINGLISH_MIN_MARKERS || (seen.size >= 1 && content)) return true;
  }
  return false;
}

/**
 * Whether the lexicon has vocabulary for this script. Mixed text usually
 * carries some Latin or Devanagari, so it is given the benefit of the doubt.
 */
export function isSupportedScript(script: Script): boolean {
  return script !== 'other';
}
