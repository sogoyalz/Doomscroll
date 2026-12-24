// Content repetition without categories.
//
// The category detector can only see repetition the taxonomy has a word for.
// Ten reels about the same celebrity feud, or the same meme format, read as
// ten different things (or ten `neutral`s) to it. This measures repetition
// directly: how similar each reel's text is to the ones just before it.
//
// Representation: hashed bag of words, hashtags and character trigrams,
// L2-normalised, compared by cosine similarity. Deliberately not a neural
// embedding: it needs no model download, runs in microseconds, works the
// same for English, Hinglish and Devanagari, and its failure modes are easy
// to reason about (it sees shared vocabulary, not shared meaning). A
// multilingual sentence-embedding model is the documented next step
// (docs/doomscroll-2/08_SEMANTIC_SIMILARITY.md) once labelled pairs exist to
// choose its thresholds on.
//
// Session summaries are EXPERIMENTAL and REPORT-ONLY. The thresholds below are provisional
// and were not fitted on real data, because none is available. The opt-in repetition window adds stricter evidence gates. A cosine similarity is not a probability.
//
// Privacy: vectors are computed in memory from text that is already stored,
// and are never persisted. Minimal-mode history has no text and therefore no
// similarity at all, which is reported as unavailable rather than as zero.

import { captionSignals } from './caption.js';
import { isLexiconWord } from './classifier.js';

/** Hash space. Collisions at this size are rare for caption-length text. */
export const DIMENSIONS = 1024;

/**
 * Provisional cut-offs (see the header). NEAR_DUPLICATE is the same caption
 * with trivial edits; SIMILAR is substantial shared vocabulary.
 */
export const NEAR_DUPLICATE = 0.9;
export const SIMILAR = 0.5;

/** How many earlier readable reels a reel is compared with. */
export const LOOKBACK = 3;

/** Below this many tokens a text says too little to compare. */
const MIN_TOKENS = 2;

/** Unreadable reels in a row that end a similar run (missing data is not repetition). */
const MAX_GAP = 2;

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'for', 'with', 'is', 'it',
  'this', 'that', 'my', 'your', 'i', 'you', 'me', 'we', 'be', 'are', 'was', 'at', 'so',
  'just', 'like', 'follow', 'share', 'comment', 'save', 'tag', 'link', 'bio', 'more',
  'literally', 'real', 'watch', 'until', 'till', 'end', 'wait', 'part', 'what', 'do', 'think',
  'double', 'tap', 'if', 'agree', 'drop', 'comments', 'below', 'let', 'know', 'swipe', 'right', 'content',
  'hai', 'ke', 'ki', 'ka', 'ko', 'se', 'aur', 'bhi',
]);

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function add(vector: Float32Array, feature: string, weight: number): void {
  const hash = fnv1a(feature);
  // The top bit picks a sign, so unrelated collisions tend to cancel.
  vector[hash % DIMENSIONS]! += hash & 0x80000000 ? -weight : weight;
}

export interface TextVector {
  vector: Float32Array;
  /** Indices of the vector's non-zero entries, ascending: a caption fills about 50 of 1024. */
  nonZero: Uint16Array;
  tokens: number;
}

/**
 * The vector for one reel's caption and hashtags, or null when there is too
 * little text to compare. The soundtrack is excluded: a trending song is
 * shared by unrelated reels and would make them look alike.
 */
export function textVector(captionText: string | null, hashtags: readonly string[]): TextVector | null {
  const { captionText: prose, hashtags: tags } = captionSignals(captionText, [...hashtags]);
  const words = meaningfulWords(prose ?? '');
  if (words.length + tags.length < MIN_TOKENS) return null;
  return vectorFor(words, tags);
}

export function meaningfulWords(prose: string): string[] {
  return prose
    .toLowerCase()
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter((word) => word.length > 1 && !STOPWORDS.has(word));
}

function vectorFor(words: string[], tags: string[]) {
  const vector = new Float32Array(DIMENSIONS);
  for (const word of words) {
    add(vector, `w:${word}`, 1);
    // Trigrams make spelling variants ("pyaar" / "pyar") partly match.
    const padded = `<${word}>`;
    for (let i = 0; i + 3 <= padded.length; i++) add(vector, `c:${padded.slice(i, i + 3)}`, 0.3);
  }
  for (const tag of tags) add(vector, `t:${tag}`, 2);
  let norm = 0;
  for (const value of vector) norm += value * value;
  if (norm === 0) return null;
  const scale = 1 / Math.sqrt(norm);
  const nonZero: number[] = [];
  for (let i = 0; i < DIMENSIONS; i++) {
    vector[i]! *= scale;
    if (vector[i] !== 0) nonZero.push(i);
  }
  return { vector, nonZero: Uint16Array.from(nonZero), tokens: words.length + tags.length };
}

/** Cosine similarity of two normalised vectors, in [-1, 1]. */
export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i]! * b[i]!;
  return dot;
}

/**
 * cosine() over a's non-zero entries only. Visiting them in ascending order
 * adds the same terms in the same order, minus the zeros, so the result is
 * identical; it is about 20 times faster on caption-sized texts.
 */
export function similarity(a: TextVector, b: TextVector): number {
  let dot = 0;
  const { nonZero } = a;
  for (let k = 0; k < nonZero.length; k++) {
    const i = nonZero[k]!;
    dot += a.vector[i]! * b.vector[i]!;
  }
  return dot;
}

export interface SimilaritySummary {
  /** Reels with enough text to compare. */
  readable: number;
  /** Reels that could not be compared (no or too little text). */
  unreadable: number;
  /** Reels that nearly duplicate one of the LOOKBACK readable reels before them. */
  nearDuplicates: number;
  /** Longest stretch where every readable reel was SIMILAR to one just before it. */
  longestSimilarRun: number;
  /** The run still going at the end of the sequence. */
  currentSimilarRun: number;
  /**
   * 1 − mean pairwise similarity across readable reels: higher is more
   * varied. Null below five readable reels, where it says nothing.
   */
  diversity: number | null;
}

/** Pairwise diversity is quadratic; cap the reels it looks at. */
const DIVERSITY_SAMPLE = 60;

/**
 * Repetition across reels given oldest first.
 *
 * Missing text is handled conservatively: an unreadable reel neither extends
 * a run nor counts as a repeat, and more than MAX_GAP of them in a row end
 * the run, because nothing is known about what was shown in between.
 */
export function summarizeSimilarity(
  reels: readonly { captionText: string | null; hashtags: readonly string[] }[],
): SimilaritySummary {
  const vectors = reels.map((reel) => textVector(reel.captionText, reel.hashtags));
  const recent: TextVector[] = [];
  let nearDuplicates = 0;
  let run = 0;
  let longest = 0;
  let gap = 0;
  for (const item of vectors) {
    if (!item) {
      gap++;
      if (gap > MAX_GAP) {
        run = 0;
        recent.length = 0;
      }
      continue;
    }
    gap = 0;
    const best = recent.reduce((max, previous) => Math.max(max, similarity(item, previous)), -1);
    if (best >= NEAR_DUPLICATE) nearDuplicates++;
    // A run counts reels, so its first member is the one the second resembled.
    run = best >= SIMILAR ? (run === 0 ? 2 : run + 1) : 0;
    longest = Math.max(longest, run);
    recent.push(item);
    if (recent.length > LOOKBACK) recent.shift();
  }
  const readable = vectors.filter(Boolean) as TextVector[];
  let diversity: number | null = null;
  if (readable.length >= 5) {
    const sample = readable.slice(-DIVERSITY_SAMPLE);
    let total = 0;
    let pairs = 0;
    for (let i = 0; i < sample.length; i++) {
      for (let j = i + 1; j < sample.length; j++) {
        total += similarity(sample[i]!, sample[j]!);
        pairs++;
      }
    }
    diversity = Math.max(0, Math.min(1, 1 - total / pairs));
  }
  return {
    readable: readable.length,
    unreadable: vectors.length - readable.length,
    nearDuplicates,
    longestSimilarRun: longest,
    currentSimilarRun: run,
    diversity,
  };
}

/** A group of reels in one session whose text closely matches. */
export interface ReelTheme {
  /** The most shared hashtag ("#cricket") or word ("exam") across the group. */
  label: string;
  /** Reels in the group. */
  size: number;
}

/** Smallest group reported as a theme: two alike reels are a coincidence. */
export const MIN_THEME_SIZE = 3;
const MAX_THEMES = 3;

/**
 * Groups a session's reels by text similarity and names the larger groups.
 *
 * Leader clustering on the same vectors as summarizeSimilarity: each readable
 * reel joins the first group whose first reel it is SIMILAR to, or starts a
 * group. Deterministic and O(reels × groups). Descriptive only: it names what
 * repeated, it does not decide anything, and its threshold is as provisional
 * as SIMILAR itself (B5). Null when no reel had comparable text, which
 * includes minimal-mode history.
 */
export function clusterReels(
  reels: readonly { captionText: string | null; hashtags: readonly string[]; screenText?: string | null }[],
): ReelTheme[] | null {
  const groups: { leader: TextVector; members: number[] }[] = [];
  let readable = 0;
  reels.forEach((reel, index) => {
    const caption = [reel.captionText, reel.screenText].filter(Boolean).join(' ') || null;
    const item = textVector(caption, reel.hashtags);
    if (!item) return;
    readable++;
    const group = groups.find((candidate) => similarity(candidate.leader, item) >= SIMILAR);
    if (group) group.members.push(index);
    else groups.push({ leader: item, members: [index] });
  });
  if (!readable) return null;
  return groups
    .filter((group) => group.members.length >= MIN_THEME_SIZE)
    .sort((a, b) => b.members.length - a.members.length)
    .slice(0, MAX_THEMES)
    .map((group) => ({ label: themeLabel(group.members.map((i) => reels[i]!)), size: group.members.length }));
}

/** The hashtag most of the group shares, else its most shared word. */
function themeLabel(
  members: readonly { captionText: string | null; hashtags: readonly string[]; screenText?: string | null }[],
): string {
  const tags = new Map<string, number>();
  const words = new Map<string, number>();
  for (const member of members) {
    const { captionText, hashtags } = captionSignals(member.captionText, [...member.hashtags]);
    for (const tag of new Set(hashtags)) tags.set(tag, (tags.get(tag) ?? 0) + 1);
    const text = [captionText, member.screenText].filter(Boolean).join(' ').toLowerCase();
    for (const word of new Set(text.split(/[^\p{L}\p{N}\p{M}]+/u))) {
      if (word.length >= 3 && !STOPWORDS.has(word)) words.set(word, (words.get(word) ?? 0) + 1);
    }
  }
  const top = (counts: Map<string, number>, preferred: (key: string) => boolean = () => false) =>
    [...counts].sort(
      (a, b) => b[1] - a[1] || Number(preferred(b[0])) - Number(preferred(a[0])) || a[0].localeCompare(b[0]),
    )[0];
  const tag = top(tags);
  if (tag && tag[1] >= 2) return `#${tag[0]}`;
  // Among equally shared words, one the classifier knows is a content word
  // ("paneer", "crying"), where alphabetical order would pick "again" or "easy".
  const word = top(words, isLexiconWord);
  return word ? word[0] : 'similar text';
}
