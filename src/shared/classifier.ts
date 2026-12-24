// Rules classifier: caption, hashtags, and audio name in, category out.
//
// Pure and synchronous. Text is the only signal available — dance clips,
// comedy skits, and pure-visual reels carry little or none, and no amount of
// lexicon tuning fixes that. Those reels come back unclassified, which is the
// honest answer; closing that gap needs vision or audio analysis, which is a
// different project.
//
// What this produces is a claim about the CONTENT the feed showed, never
// about how the viewer feels. Copy built on top of it has to preserve that.

import { AFTER_TONE, EVERYDAY_HINDI, LEXICON, ROMANISED_HINDI, TIE_BREAK_ORDER, type CategoryLexicon, type ClassifiableCategory } from './lexicon.js';
import {
  collapseElongation,
  elongationVariants,
  foldRomanised,
  matchText,
  segmentHashtag,
  stemCandidates,
  TAG_FILLERS,
} from './text-normalize.js';
import {
  TOPIC_CATEGORIES,
  CHARGED_CATEGORIES,
  LEGACY_TOPIC_COUNT,
  isCharged,
} from './taxonomy.js';
import type { ClassificationResult } from './types.js';
import { captionSignals } from './caption.js';
import { heartbreakEmoji, isWatchedTone, maskLiteralIdioms, maskLovedThings, toneIsSupported } from './tone-evidence.js';

export { cleanCaption } from './caption.js';

export interface ClassifierInput {
  captionText: string | null;
  hashtags: string[];
  audioName: string | null;
  /**
   * What the extractor could see of the caption. 'truncated' means Instagram
   * showed only the first line and a "… more" control; the hidden rest can
   * negate or reframe what is visible. Absent on older history: treated as
   * complete, which is how it was always classified.
   */
  captionCompleteness?: 'complete' | 'truncated' | 'missing';
  /**
   * Words shown in the video that the page exposed as text (see
   * extractScreenText). Authored by the creator, so read like the caption.
   * Absent on older history.
   */
  screenText?: string | null;
}

/**
 * Confidence multiplier for a label read from a truncated caption.
 *
 * The visible first line is a sample of the caption, not the caption. 0.75
 * keeps a strongly worded first line above MIN_CONFIDENCE while making every
 * truncated read rank below the same words read in full.
 */
export const TRUNCATED_CONFIDENCE = 0.75;

/**
 * Ceiling on confidence when nothing was authored: no caption words, no
 * hashtags, only the soundtrack's title. The creator did not write it and it
 * routinely mismatches the video.
 */
export const UNAUTHORED_CONFIDENCE_CAP = 0.4;

// A hashtag is a deliberate authorial label, so it outweighs a word that
// merely appears in prose. Audio sits between the two: song titles are a
// strong hint for breakup and sad content, but the user did not write them.
const WEIGHT_HASHTAG = 3;
const WEIGHT_PHRASE = 2;
const WEIGHT_WORD = 1;
const WEIGHT_EMOJI = 1;
const AUDIO_WEIGHT_FACTOR = 0.5;

/**
 * Score at which a match is considered as strong as it needs to be.
 *
 * Three, so that one unambiguous caption word clears MIN_CONFIDENCE on its
 * own — "so anxious right now" should read as anxious — while a single
 * audio-only hit (half weight) does not.
 */
const SATURATION_SCORE = 3;

/**
 * Below this, a match is too weak to name a category and the reel is called
 * neutral instead. Keeps a lone half-weight audio match, or a term that ties
 * with a competing category, from dragging a reel into a charged bucket.
 */
const MIN_CONFIDENCE = 0.25;

/** Neutral is the absence of a positive finding, so it never claims more. */
const NEUTRAL_CONFIDENCE = 0.5;

const MAX_SUBTAGS = 5;

/** Not emotional beside laughter: "crying 😂", "dead lol", "dying haha". */
const LAUGHTER_AMBIGUOUS = new Set(['crying', 'cry', 'dead', 'dying', 'tears']);
const LAUGHTER = /😂|🤣|💀|😹|\b(?:lol|lmao|lmfao|rofl|haha+|hehe+)\b/iu;

/**
 * Lexical evidence a charged label needs when its only support is ambiguous
 * words or the caption is promotional: two points, i.e. a second word, a
 * phrase, or a curated hashtag. One clear emotional word ("heartbroken",
 * "furious") is still enough on its own.
 */
const CORROBORATED_EVIDENCE = 2;

/**
 * Words that negate the emotional term after them ("not sad", "isn't
 * anxious", "nahi gussa"). `can't` / `cannot` are deliberately absent: "can't
 * stop crying" affirms the emotion.
 */
const NEGATORS = new Set([
  'नहीं', 'नही', 'not', 'no', 'never', "isn't", "don't", "doesn't", "didn't", "wasn't", "aren't",
  "weren't", "ain't", "won't", 'nahi', 'nahin', 'nah', 'nope', 'without',
]);

/** Tokens after a negator that it covers. */
const NEGATION_WINDOW = 3;

/** "never felt so", "never been this": intensifiers, not negation. */
const NEVER_INTENSIFIERS = new Set(['so', 'this', 'such', 'more']);

/**
 * "mat" negates only as a Hindi imperative ("tension mat lo", "gussa mat
 * karo"); elsewhere it is an English noun.
 */
const MAT_VERBS = new Set(['lo', 'le', 'lena', 'karo', 'kar', 'karna', 'ho', 'hona', 'ro', 'rona', 'kijiye', 'socho']);

/** Not having closure is the complaint, so a negator does not cancel it. */
const NEGATION_EXEMPT = new Set(['closure']);

/** Clause breaks end a negation's reach: "not sad, I'm angry". */
const CLAUSE_BREAK = /[.,!?;:\n\u2014\u2013|]+|\s(?:but|though|although|yet|however|par|lekin|magar)\s/giu;

/** Markers of a sales or promotional caption. Matched on whole words/phrases. */
const COMMERCIAL_MARKERS = [
  'sale', 'discount', 'shop now', 'link in bio', 'limited offer', 'grab yours', 'order now',
  'promo code', 'use code', 'buy now', 'giveaway', 'free shipping', 'off today',
];

function padded(text: string): string {
  return ` ${text.replace(/[^\p{L}\p{N}\p{M}']+/gu, ' ').trim()} `;
}

/**
 * The caption with negated emotional terms removed.
 *
 * Within each clause, the NEGATION_WINDOW tokens after a negator are dropped
 * before charged categories are scored. "not only" is not a negation ("not
 * only sad but also angry"), and "never" followed by an intensifier ("never
 * felt so alone") is not either. Topic scoring uses the unmasked text.
 */
export function maskNegated(normalized: string): string {
  return normalized
    .replace(/[\u2018\u2019]/g, "'")
    .split(CLAUSE_BREAK)
    .map((clause) => {
      const tokens = clause.split(/[^\p{L}\p{N}\p{M}']+/u).filter(Boolean);
      const keep = tokens.map(() => true);
      tokens.forEach((token, index) => {
        const mat = token === 'मत' || (token === 'mat' && MAT_VERBS.has(tokens[index + 1] ?? ''));
        if (!mat && !NEGATORS.has(token)) return;
        // Hindi often places the negator after the predicate (udas nahi).
        if (index && (mat || ['नहीं', 'नही', 'nahi', 'nahin'].includes(token))) keep[index - 1] = false;
        const next = tokens.slice(index + 1, index + 1 + NEGATION_WINDOW);
        if (next[0] === 'only') return;
        if (token === 'never' && next.some((word) => NEVER_INTENSIFIERS.has(word))) return;
        for (let offset = 1; offset <= NEGATION_WINDOW && index + offset < tokens.length; offset++) {
          if (!NEGATION_EXEMPT.has(tokens[index + offset]!)) keep[index + offset] = false;
        }
      });
      return tokens.filter((_, index) => keep[index]).join(' ');
    })
    .join(' . ');
}

/** True when the caption reads as a sales or promotional post. */
export function isCommercial(captionText: string | null, hashtags: readonly string[]): boolean {
  const text = padded(normalize(`${captionText ?? ''} ${hashtags.join(' ')}`));
  if (/\d+\s*%\s*off\b/i.test(captionText ?? '')) return true;
  return COMMERCIAL_MARKERS.some((marker) => text.includes(` ${marker} `));
}

/**
 * Every category reads the same few texts, so each is prepared once. Bounded:
 * only the Reel being read needs it.
 */
function remember<T>(prepare: (text: string) => T): (text: string) => T {
  const seen = new Map<string, T>();
  return (text) => {
    let value = seen.get(text);
    if (value === undefined) {
      value = prepare(text);
      if (seen.size >= 64) seen.clear();
      seen.set(text, value);
    }
    return value;
  };
}

const normalize = remember(matchText);

function tokenList(normalized: string): string[] {
  // \p{M} keeps combining marks attached. In Devanagari, Arabic, Thai and
  // others the vowel signs are marks rather than letters, so omitting it
  // splits every word into single characters and no term can ever match.
  return normalized.split(/[^\p{L}\p{N}\p{M}']+/u).filter(Boolean);
}

/**
 * English words whose romanised-Hindi fold equals a Hindi term's fold, so
 * folding them would read English as Hindi ("dill" → "dil"). Kept exact.
 * scripts/fold-collisions.mjs fails when a collision is missing from here.
 */
export const FOLD_EXCLUDED: ReadonlySet<string> = new Set<string>([
  'goose', 'dook', 'kana', 'bacon', 'bache', 'doon', 'dhoon', 'dun', 'viva', 'bhili', 'qurti',
]);

interface Vocabulary {
  /** Every single-word lexicon term, any category. */
  words: Set<string>;
  /** Folded form → romanised single-word term. */
  folded: Map<string, string>;
}

let vocabulary: Vocabulary | null = null;

function vocab(): Vocabulary {
  if (vocabulary) return vocabulary;
  const words = new Set<string>();
  for (const lexicon of Object.values(LEXICON)) for (const word of lexicon.words) words.add(word);
  const folded = new Map<string, string>();
  for (const term of ROMANISED_HINDI) {
    if (!term.includes(' ')) folded.set(foldRomanised(term), term);
  }
  vocabulary = { words, folded };
  return vocabulary;
}

/** Whether a lowercase word is a single-word term of any category's lexicon. */
export function isLexiconWord(word: string): boolean {
  return vocab().words.has(word);
}

/**
 * The forms of a text that lexicon terms are matched against.
 *
 * `tokens` holds each written token plus what it may stand for: the token
 * with letter runs collapsed, its inflectional stem, and the romanised-Hindi
 * term it folds onto. A derived form is added only when the written token is
 * not itself a lexicon word, so an exact match always means what it did.
 * `padded` holds the space-padded text and its elongation-collapsed forms;
 * `folded` the same text with every token folded, for romanised phrases.
 */
interface MatchForms {
  tokens: Set<string>;
  padded: string[];
  folded: string;
  /** Space-separated words of `padded` and of `folded`: where a phrase can begin. */
  starts: Set<string>;
  foldedStarts: Set<string>;
}

const formsCache = new Map<string, MatchForms>();

function matchForms(normalized: string): MatchForms {
  const cached = formsCache.get(normalized);
  if (cached) return cached;
  const { words, folded: foldIndex } = vocab();
  const list = tokenList(normalized);
  const tokens = new Set<string>();
  for (const token of list) {
    tokens.add(token);
    if (words.has(token)) continue;
    const variants = [token, ...elongationVariants(token)];
    for (const variant of variants) {
      tokens.add(variant);
      for (const stem of stemCandidates(variant)) if (words.has(stem)) tokens.add(stem);
      if (/^[a-z]+$/.test(variant) && !FOLD_EXCLUDED.has(variant)) {
        const term = foldIndex.get(foldRomanised(variant));
        if (term) tokens.add(term);
      }
    }
  }
  const plain = ` ${normalized.replace(/[^\p{L}\p{N}\p{M}']+/gu, ' ').trim()} `;
  const padded = [...new Set([plain, collapseElongation(plain, 1), collapseElongation(plain, 2)])];
  const folded = ` ${list.map((t) => (FOLD_EXCLUDED.has(t) ? t : foldRomanised(t))).join(' ')} `;
  const forms = { tokens, padded, folded,
    starts: new Set(padded.flatMap((text) => text.split(' '))), foldedStarts: new Set(folded.split(' ')) };
  if (formsCache.size > 512) formsCache.clear();
  formsCache.set(normalized, forms);
  return forms;
}

const foldedPhrases = new Map<string, string>();
function foldPhrase(phrase: string): string {
  let folded = foldedPhrases.get(phrase);
  if (folded === undefined) {
    folded = ` ${phrase.split(' ').map(foldRomanised).join(' ')} `;
    foldedPhrases.set(phrase, folded);
  }
  return folded;
}

/** Where each term sits in its list, so a text's few words are looked up instead of trying every term. */
interface TermIndex {
  words: Map<string, number[]>;
  /** Phrases by first word, as written and (romanised ones) as folded. */
  phrases: Map<string, number[]>;
  foldedPhrases: Map<string, number[]>;
}

const termIndexes = new Map<CategoryLexicon, TermIndex>();

function termIndex(lexicon: CategoryLexicon): TermIndex {
  let index = termIndexes.get(lexicon);
  if (index) return index;
  index = { words: new Map(), phrases: new Map(), foldedPhrases: new Map() };
  const add = (to: Map<string, number[]>, key: string, position: number) => {
    const positions = to.get(key);
    if (positions) positions.push(position);
    else to.set(key, [position]);
  };
  for (const [i, word] of lexicon.words.entries()) add(index.words, word, i);
  for (const [i, phrase] of lexicon.phrases.entries()) {
    add(index.phrases, phrase.split(' ')[0]!, i);
    if (ROMANISED_HINDI.has(phrase)) add(index.foldedPhrases, foldPhrase(phrase).split(' ')[1]!, i);
  }
  termIndexes.set(lexicon, index);
  return index;
}

/** Terms of `list` that some key points at, in list order. */
function termsAt(list: string[], found: [Map<string, number[]>, Set<string>][]): string[] {
  const positions = new Set<number>();
  for (const [index, keys] of found) {
    for (const key of keys) for (const position of index.get(key) ?? []) positions.add(position);
  }
  return [...positions].sort((a, b) => a - b).map((position) => list[position]!);
}

/** The text an uncurated tag is read as: its parts when every part is known vocabulary, at least one a lexicon word. */
const hashtagText = remember((tag) => {
  const { words } = vocab();
  if (words.has(tag)) return tag;
  const parts = segmentHashtag(tag, (part) => words.has(part) || TAG_FILLERS.has(part));
  return parts && parts.some((part) => words.has(part)) ? parts.join(' ') : tag;
});

interface Score {
  score: number;
  /**
   * Points from words, phrases, and hashtags the creator wrote.
   *
   * Hearts and song titles are excluded. A decorative ❤️ or a romantic track
   * name was outranking a caption that was actually about the outfit or the
   * song, because a tie prefers a charged category.
   */
  lexical: number;
  /** The part of `lexical` from terms read only after the emotional decision. */
  late: number;
  matched: Set<string>;
  /** The matched words, phrases and tags the creator wrote. No emoji, no audio. */
  terms: Set<string>;
  /**
   * True when a caption or hashtag matched — i.e. the creator *wrote* about
   * this category. Audio-only matches do not set it, because a song title
   * routinely mismatches the content it plays over.
   */
  authored: boolean;
  /** Channels that contributed points: what a user-facing explanation can cite. */
  sources: Set<EvidenceSource>;
}

/** Where a piece of evidence came from. Channel names only, never text. */
export type EvidenceSource = 'caption' | 'hashtags' | 'audio' | 'emoji' | 'screen';

function scoreText(
  lexicon: (typeof LEXICON)[ClassifiableCategory],
  raw: string,
  weightFactor: number,
  authored: boolean,
  into: Score,
  /**
   * Emoji are scored everywhere except inside hashtags, where they are
   * decoration rather than sentiment: `#trendingsongs❤️` and `#fypシ❤️💞❤️`
   * are reach tags that happen to carry hearts, and reading them as romantic
   * was measurably worse than ignoring them.
   */
  scoreEmoji = true,
  source: EvidenceSource = 'caption',
  late?: ReadonlySet<string>,
): void {
  const normalized = normalize(raw);
  if (!normalized) return;

  const mark = () => {
    if (authored) into.authored = true;
    into.sources.add(source);
  };

  const forms = matchForms(normalized);
  const index = termIndex(lexicon);
  for (const word of termsAt(lexicon.words, [[index.words, forms.tokens]])) {
    if (!(source === 'screen' && into.matched.has(word))) {
      const points = WEIGHT_WORD * weightFactor;
      into.score += points;
      if (authored) into.lexical += points;
      if (authored && late?.has(word)) into.late += points;
      into.matched.add(word);
      if (authored) into.terms.add(word);
      mark();
    }
  }

  // Padding lets a plain includes() act as a word-boundary check without
  // relying on \b, which behaves poorly outside ASCII. Elongated text
  // ("sooo sad") is tried collapsed as well, and a romanised phrase is also
  // matched on folded spelling ("dil tut gaya").
  for (const phrase of termsAt(lexicon.phrases, [
    [index.phrases, forms.starts],
    [index.foldedPhrases, forms.foldedStarts],
  ])) {
    const hit =
      forms.padded.some((padded) => padded.includes(` ${phrase} `)) ||
      (ROMANISED_HINDI.has(phrase) && forms.folded.includes(foldPhrase(phrase)));
    if (hit && !(source === 'screen' && into.matched.has(phrase))) {
      const points = WEIGHT_PHRASE * weightFactor;
      into.score += points;
      if (authored) into.lexical += points;
      if (authored && late?.has(phrase)) into.late += points;
      into.matched.add(phrase);
      if (authored) into.terms.add(phrase);
      mark();
    }
  }

  if (!scoreEmoji) return;

  for (const emoji of lexicon.emoji) {
    if (raw.includes(emoji)) {
      into.score += WEIGHT_EMOJI * weightFactor;
      into.matched.add(emoji);
      if (authored) into.authored = true;
      into.sources.add(source === 'audio' ? 'audio' : 'emoji');
    }
  }
}

function scoreEmojiOnly(
  lexicon: (typeof LEXICON)[ClassifiableCategory],
  raw: string,
  into: Score,
): void {
  for (const emoji of lexicon.emoji) {
    if (raw.includes(emoji)) {
      into.score += WEIGHT_EMOJI;
      into.matched.add(emoji);
      into.authored = true;
      into.sources.add('emoji');
    }
  }
}

const romanticText = remember((text) => maskNegated(maskLovedThings(normalize(text))));
const watchedText = remember((text) => maskNegated(maskLiteralIdioms(normalize(text))));
const otherText = remember((text) => maskNegated(normalize(text)));

/** Text a charged category is scored on: negated terms and literal idioms removed. */
function chargedText(category: ClassifiableCategory, text: string): string {
  if (category === 'romantic') return romanticText(text);
  return isWatchedTone(category) ? watchedText(text) : otherText(text);
}

/**
 * Withdraws a watched tone that rests only on words used literally, and a
 * topic that rests on one everyday word ("khana kha liya?" is not about food).
 *
 * Applied to what is decided, not to the reported scores, so an explanation
 * can still show the word that was seen and set aside.
 */
function withdrawUnsupported<T extends Score & { category: ClassifiableCategory }>(
  candidate: T,
  input: ClassifierInput,
): T {
  const { category, matched, sources } = candidate;
  if (matched.size === 1 && !sources.has('hashtags') && EVERYDAY_HINDI.has([...matched][0]!)) {
    return { ...candidate, score: 0, lexical: 0, late: 0 };
  }
  if (!isWatchedTone(category) || candidate.terms.size === 0) return candidate;
  const raw = [input.captionText, input.screenText, ...input.hashtags].filter(Boolean).join('\n');
  const supported = toneIsSupported(
    category,
    candidate.terms,
    chargedText(category, raw),
    raw,
    LEXICON[category],
  );
  return supported ? candidate : { ...candidate, score: 0, lexical: 0 };
}

function scoreCategory(category: ClassifiableCategory, input: ClassifierInput): Score {
  const lexicon = LEXICON[category];
  const late = AFTER_TONE.get(category);
  const result: Score = {
    score: 0,
    lexical: 0,
    late: 0,
    matched: new Set(),
    terms: new Set(),
    authored: false,
    sources: new Set(),
  };

  // Charged categories score the caption with negated terms removed: "I'm not
  // sad" must not count as sad. Emoji are matched on the raw caption either way.
  if (input.captionText) {
    const caption = isCharged(category) ? chargedText(category, input.captionText) : input.captionText;
    scoreText(lexicon, caption, 1, true, result, false, 'caption', late);
    // An ambiguous emoji cannot undo explicit Hindi negation.
    if (!isCharged(category) || !/(?:^|\s)(?:nahi|nahin|नहीं|नही|मत|mat (?:lo|karo|ho|ro))(?=$|[^\p{L}\p{M}])/u.test(normalize(input.captionText))) {
      scoreEmojiOnly(lexicon, input.captionText, result);
    }
  }
  // Words in the video itself, read the same way as the caption.
  if (input.screenText) {
    for (const line of input.screenText.split('\n')) {
      const screen = isCharged(category) ? chargedText(category, line) : line;
      scoreText(lexicon, screen, 1, true, result, false, 'screen', late);
    }
  }
  // Audio matches count toward the score but not toward `authored`: the user
  // did not choose the song, and its title routinely mismatches the content.
  if (input.audioName) {
    scoreText(lexicon, input.audioName, AUDIO_WEIGHT_FACTOR, false, result, true, 'audio');
  }

  const tags = new Set(input.hashtags.map((t) => t.toLowerCase()));
  const curated = new Set<string>();
  for (const tag of lexicon.hashtags) {
    if (tags.has(tag)) {
      result.score += WEIGHT_HASHTAG;
      result.lexical += WEIGHT_HASHTAG;
      if (late?.has(`#${tag}`)) result.late += WEIGHT_HASHTAG;
      result.matched.add(`#${tag}`);
      result.terms.add(`#${tag}`);
      result.authored = true;
      result.sources.add('hashtags');
      curated.add(tag);
    }
  }

  // A hashtag not on the curated list is still authored text, and the general
  // vocabulary applies to it. Without this the highest-weighted channel has by
  // far the smallest dictionary: `दर्द` in a caption reads as sad, while the
  // same word written `#दर्द` scored nothing at all, because only the
  // hashtag list was ever consulted for tags.
  //
  // Scored at caption weight rather than WEIGHT_HASHTAG: three is the premium
  // for a term someone curated into the lexicon as a deliberate label, and an
  // incidental vocabulary hit has not earned it. Tags already matched above
  // are skipped so nothing is counted twice.
  //
  // Token matching, not substring: `#sadhguru` tokenizes to one token that is
  // not `sad`, so it stays unmatched. Substring matching would classify it as
  // sad, and compound tags like `#sadstatus` are not worth that risk.
  //
  // A compound tag nobody curated ("#mealprep", "#sadstatus") is read as its
  // parts when every part is known vocabulary (see hashtagText).
  for (const tag of tags) {
    if (curated.has(tag)) continue;
    scoreText(lexicon, hashtagText(tag), 1, true, result, false, 'hashtags', late);
  }

  return result;
}

function cleanInput(input: ClassifierInput): ClassifierInput {
  const authored = captionSignals(input.captionText, input.hashtags);
  // Screen descriptions and subtitle cues can repeat the caption verbatim.
  const screenText = input.screenText?.split('\n').map(line => {
    const screen = captionSignals(line, []);
    const echo = matchText(screen.captionText ?? '') === matchText(authored.captionText ?? '');
    return [echo ? null : screen.captionText, ...screen.hashtags.filter(tag => !authored.hashtags.includes(tag))]
      .filter(Boolean).join(' ');
  }).filter(Boolean).join('\n') || null;
  return { ...input, ...authored, screenText };
}

/**
 * Topics where a romantic word usually describes the song, not the reel.
 *
 * A cover of a love song, a playlist of romantic tracks, or a dance to one is
 * music or dance content. Calling it romantic was the most visible mistake in
 * real feeds. Sad and breakup songs are left charged on purpose: a run of
 * heartbreak tracks is exactly the narrowing the detector looks for.
 */
const SONG_TOPICS: readonly ClassifiableCategory[] = ['music', 'dance'];

/** True when there is nothing at all for the classifier to read. */
export function hasSignal(input: ClassifierInput): boolean {
  return hasCleanSignal(cleanInput(input));
}

function hasCleanSignal(signals: ClassifierInput): boolean {
  return Boolean(
    signals.captionText ||
      normalize(signals.screenText ?? '') ||
      normalize(signals.audioName ?? '') ||
      signals.hashtags.length,
  );
}

/**
 * Classifies one reel.
 *
 * Returns `null` when there was no text to read — deliberately distinct from
 * 'neutral', which means the classifier did read something and found nothing
 * it could name. Storage keeps null as an unclassified event so a day of
 * unreadable reels can never pass as a calm one. Why a reel came back null or
 * neutral is answered by analyze() in analysis.ts, not by this label.
 */
export function classify(raw: ClassifierInput): ClassificationResult | null {
  return classifyDetailed(raw).result;
}

/** Topics that existed before taxonomy v2, plus every emotional category. */
const LEGACY_CATEGORIES = new Set<ClassifiableCategory>([
  ...CHARGED_CATEGORIES,
  ...TOPIC_CATEGORIES.slice(0, LEGACY_TOPIC_COUNT),
]);

export type ScoredCategory = Score & { category: ClassifiableCategory };

export interface DetailedClassification {
  result: ClassificationResult | null;
  /** Every category's score, in TIE_BREAK_ORDER. Empty when there was no signal. */
  scores: ScoredCategory[];
  /** Whether the creator wrote any category term (caption or hashtag). */
  written: boolean;
  /** Caption and subject hashtags after cleanup (see captionSignals). */
  input: ClassifierInput;
  hasSignal: boolean;
  /**
   * The emotional register on its own, under the same guards (negation,
   * sales captions, ambiguity, truncation), whatever won the single label.
   * Descriptive only: pattern detection reads `result`, never this.
   */
  tone: ClassificationResult | null;
  /** The best topic on its own, under the same confidence floor. */
  topic: ClassificationResult | null;
}

/**
 * classify(), with the evidence behind its answer.
 *
 * The emotional decision — whether a reel is charged, readable-but-not, or
 * unknown — is made against the pre-v2 category set and is final. The full
 * taxonomy may then only rename a non-emotional answer: `neutral` becomes
 * `finance` when the caption is about money. Pattern detection reads only
 * that emotional structure (charged shares, readable counts, runs of a
 * charged category), so adding topics cannot change what it measures, and
 * history labelled before v2 stays comparable with history labelled after.
 */
export function classifyDetailed(raw: ClassifierInput): DetailedClassification {
  const input = cleanInput(raw);
  if (!hasCleanSignal(input)) {
    return { result: null, scores: [], written: false, input, hasSignal: false, tone: null, topic: null };
  }
  const scores: ScoredCategory[] = TIE_BREAK_ORDER.map((category) => ({
    category,
    ...scoreCategory(category, input),
  }));
  const written = scores.some((candidate) => candidate.lexical > 0);
  const decisive = scores.map((candidate) => withdrawUnsupported(candidate, input));
  const isLegacy = (candidate: ScoredCategory) => LEGACY_CATEGORIES.has(candidate.category);
  // Whether the creator wrote something is settled before a literal word is
  // withdrawn: a song title must not step in to replace it.
  const wrote = (candidates: ScoredCategory[]) => candidates.some((candidate) => candidate.lexical > 0);
  // Later topic terms are left out here, so they cannot outscore a feeling:
  // "anxious about my college application" is decided as it always was.
  const withoutLate = decisive.map((candidate) => ({
    ...candidate,
    score: candidate.score - candidate.late,
    lexical: candidate.lexical - candidate.late,
  }));
  const legacy = decide(withoutLate.filter(isLegacy), raw, input, wrote(scores.filter(isLegacy)));
  let result = legacy;
  if (legacy && !isCharged(legacy.category)) {
    const full = decide(decisive, raw, input, written);
    // A v2 topic may rename `neutral` or win outright with a different topic.
    // It may not demote a topic the legacy set already named (a stray `garden`
    // turning a dog video into a tie and then into neutral), and when both
    // agree the legacy confidence stands, so stored history does not drift.
    if (
      full &&
      !isCharged(full.category) &&
      full.category !== 'neutral' &&
      full.category !== legacy.category
    ) {
      result = full;
    }
  }
  const named = (of: (c: ScoredCategory) => boolean, keep: (category: string) => boolean, from = decisive) => {
    const decided = decide(from.filter(of), raw, input, wrote(scores.filter(of)));
    return decided && keep(decided.category) ? decided : null;
  };
  const tone = named((c) => isCharged(c.category), isCharged);
  const isTopic = (c: ScoredCategory) => !isCharged(c.category);
  const isNamed = (category: string) => category !== 'neutral';
  // A tie with a later term must not erase a topic the earlier terms settle.
  const topic = named(isTopic, isNamed) ?? named(isTopic, isNamed, withoutLate);
  return { result, scores, written, input, hasSignal: true, tone, topic };
}

function decide(
  scores: ScoredCategory[],
  raw: ClassifierInput,
  input: ClassifierInput,
  // When the creator wrote a category word, that decides the reel. A song
  // title and a decorative heart still score, but they cannot replace a
  // written category or win a tie against one.
  written: boolean,
): ClassificationResult | null {
  const metric = (candidate: (typeof scores)[number]) =>
    written ? candidate.lexical : candidate.score;

  // TIE_BREAK_ORDER drives the iteration, and a strict `>` means the first
  // category in that order keeps the lead on an exact tie.
  let best = scores[0]!;
  let runnerUp = 0;
  for (const candidate of scores) {
    const value = metric(candidate);
    const lead = metric(best);
    if (value > lead) {
      runnerUp = lead;
      best = candidate;
    } else if (candidate !== best && value > runnerUp) {
      runnerUp = value;
    }
  }

  let confidence = confidenceFor(metric(best), runnerUp);

  // Heartbreak captions borrow romance words ("couple goals", #relationship).
  // When the creator wrote about a breakup and added 💔 or 🥀, those emoji say
  // which of the two it is, so here they count, on both sides.
  if (best.category === 'romantic') {
    const breakup = scores.find((candidate) => candidate.category === 'breakup');
    const hearts = breakup ? heartbreakEmoji(breakup.matched) : 0;
    if (breakup && hearts && breakup.lexical > 0) {
      const romance = best.lexical + LEXICON.romantic.emoji.filter((emoji) => best.matched.has(emoji)).length;
      if (breakup.lexical + hearts >= romance) {
        best = breakup;
        confidence = confidenceFor(breakup.lexical + hearts, romance);
      }
    }
  }

  // Weak emotional evidence yields to the best topic, or to neutral. A charged
  // label that rests only on ambiguous words, or appears in a sales caption,
  // needs corroboration. "Sad that this sale ends" is an advert; "your ex sees
  // you thriving" is not a breakup reel.
  const shown = [input.captionText, input.screenText].filter(Boolean).join(' ') || null;
  const commercial = isCommercial(shown, input.hashtags);
  // A cut-off caption is read like an ambiguous one: an emotional label from
  // its first line alone needs corroboration, because "so sad…" may continue
  // "…that this sale ends Sunday".
  const truncated = raw.captionCompleteness === 'truncated';
  const laughing = LAUGHTER.test(shown ?? '');
  const onlyAmbiguous =
    laughing &&
    best.matched.size > 0 &&
    [...best.matched].every((term) => LAUGHTER_AMBIGUOUS.has(term));
  if (
    isCharged(best.category) &&
    (commercial || onlyAmbiguous || truncated) &&
    metric(best) < CORROBORATED_EVIDENCE
  ) {
    const topic = scores
      .filter((candidate) => !isCharged(candidate.category) && metric(candidate) > 0)
      .sort((a, b) => metric(b) - metric(a))[0];
    const topicConfidence = topic ? confidenceFor(metric(topic), 0) : 0;
    if (!topic || topicConfidence < MIN_CONFIDENCE) {
      // Neutral is a claim that the reel has no emotional register. For a
      // caption we could only partly read, that is not known: say so, and
      // the detector leaves the reel out rather than counting it either way.
      if (truncated) return null;
      return { category: 'neutral', confidence: NEUTRAL_CONFIDENCE, subtags: [] };
    }
    return adjustConfidence(
      {
        category: topic.category,
        confidence: topicConfidence,
        subtags: [...topic.matched].sort().slice(0, MAX_SUBTAGS),
      },
      raw,
      topic.authored,
    );
  }

  // Words with common literal uses never reach here on their own (see
  // withdrawUnsupported), so only a clear emotional term can be rescued.
  // A below-floor result is rescued from neutral only when it is charged AND
  // the signal was authored (caption/hashtag, not audio alone). The rescue no
  // longer assumes the detector supplies precision (DS-RES-002); the guards
  // above and negation masking now remove the reproduced false positives.
  // Never for a truncated caption: the rescue trusts a weak authored signal,
  // and a cut-off first line is exactly where that trust is least earned.
  const belowFloor = confidence < MIN_CONFIDENCE;
  const rescueCharged = belowFloor && isCharged(best.category) && best.authored && !truncated;
  if (metric(best) <= 0 || (belowFloor && !rescueCharged)) {
    // Nothing recognisable in a visible first line says nothing about the
    // rest of the caption: unknown, not neutral.
    if (truncated) return null;
    return { category: 'neutral', confidence: NEUTRAL_CONFIDENCE, subtags: [] };
  }

  // A love song is music. When the caption is about a song or a dance at
  // least as much as it is about romance, the topic names the reel. Applied
  // after the floor, so a weak soundtrack match can never be promoted by it.
  if (best.category === 'romantic') {
    const song = scores
      .filter((candidate) => SONG_TOPICS.includes(candidate.category))
      .sort((a, b) => metric(b) - metric(a))[0];
    if (song && metric(song) > 0 && metric(song) >= metric(best)) {
      return adjustConfidence(
        {
          category: song.category,
          confidence,
          subtags: [...song.matched].sort().slice(0, MAX_SUBTAGS),
        },
        raw,
        song.authored,
      );
    }
  }

  return adjustConfidence(
    {
      category: best.category,
      confidence,
      subtags: [...best.matched].sort().slice(0, MAX_SUBTAGS),
    },
    raw,
    best.authored,
  );
}

/**
 * Lowers a label's confidence for what could not be read.
 *
 * Confidence is stored, shown in review and exported. Pattern detection does
 * not read it — only the category — so this is a statement about the label,
 * not a change to what counts as evidence. What changes detection for a
 * truncated caption is the corroboration rule in classify().
 *
 * Exported so the experimental model path applies the same discount: the
 * model sees the same partial caption.
 */
export function adjustConfidence(
  result: ClassificationResult,
  raw: ClassifierInput,
  authored: boolean,
): ClassificationResult {
  let { confidence } = result;
  if (raw.captionCompleteness === 'truncated') confidence *= TRUNCATED_CONFIDENCE;
  if (!authored) confidence = Math.min(confidence, UNAUTHORED_CONFIDENCE_CAP);
  return confidence === result.confidence ? result : { ...result, confidence };
}

/**
 * Confidence combines how strong the winning score is with how far clear of
 * the runner-up it sits. A reel matching two categories equally is genuinely
 * ambiguous and should not be reported as a confident read of either.
 */
function confidenceFor(top: number, second: number): number {
  if (top <= 0) return 0;
  const strength = Math.min(1, top / SATURATION_SCORE);
  const separation = (top - second) / top;
  return strength * (0.5 + 0.5 * separation);
}

/** Independent, conservative labels for review. Unknown is not neutral. */
export function classifyDimensions(raw: ClassifierInput): {
  topic: string | null;
  tone: string | null;
} {
  const authored = { ...cleanInput(raw), audioName: null };
  const choose = (categories: readonly ClassifiableCategory[]) => {
    const ranked = categories
      .map((category) => ({
        category,
        score: withdrawUnsupported(
          { category, ...scoreCategory(category, authored) },
          authored,
        ).lexical,
      }))
      .sort((a, b) => b.score - a.score);
    const first = ranked[0]!;
    const second = ranked[1]?.score ?? 0;
    // A tied or weak reading is unresolved, not an arbitrary emotional label.
    return first.score > second && confidenceFor(first.score, second) >= MIN_CONFIDENCE
      ? first.category
      : null;
  };
  return { topic: choose(TOPIC_CATEGORIES), tone: choose(CHARGED_CATEGORIES) };
}
