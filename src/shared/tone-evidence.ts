// When does an emotional word actually describe an emotion?
//
// "The broken pipe", "road closure" and "stress test" use watched-tone
// vocabulary literally. Such words are WEAK: alone they say nothing, and they
// count only beside evidence that the caption is about feelings. Words with no
// common literal use ("heartbroken", "depressed", "furious") are not listed
// here and still count on their own.
//
// The rules describe the caption's words. They say nothing about the viewer.

import type { CategoryLexicon } from './lexicon.js';

export type WatchedTone = 'sad' | 'breakup' | 'anxious' | 'angry';

const WEAK: Record<WatchedTone, ReadonlySet<string>> = {
  sad: new Set([
    'empty', 'emptiness', 'hurt', 'hurts', 'hurting', 'aching', 'broken', 'drained', 'numb',
    'lost', 'alone', 'pain', 'painful', 'i miss', 'so empty',
  ]),
  breakup: new Set([
    'ex', 'exes', 'cheated', 'cheating', 'closure', 'dumped', 'moving on', 'move on',
    'left me', 'he left me', 'she left me', 'they left me',
  ]),
  anxious: new Set(['panic', 'stress', 'worry', 'dread', 'tension', 'burnout', 'restless', 'on edge']),
  angry: new Set(['mad', 'rage', 'hate', 'this is why', 'bas ab', 'ab bas']),
};

/** Emoji that corroborate a weak word. 😭 and 🖤 are left out: both are used for delight and style. */
const CORROBORATING_EMOJI: Record<WatchedTone, readonly string[]> = {
  sad: ['😢', '😞', '😔'],
  breakup: ['💔', '🥀'],
  anxious: ['😰', '😨', '😥'],
  angry: ['😡', '🤬', '😤'],
};

/** The caption talks about someone's inner state, whichever tone it is. */
const FEELING = [
  /\b(?:i|we) (?:(?:still|just|really|always|never|only) )*(?:feel|felt)\b|\bfeeling\b/u,
  /\b(?:my|his|her|your) (?:heart|soul|chest)\b/u,
  /\bwithout (?:you|him|her|them)\b/u,
  /\b(?:losing|lost|forget|forgive|love|loved|trusted) (?:you|him|her|us|them)\b/u,
  /\b(?:nobody|no one) (?:cares|notices|understands|knows|asks)\b/u,
  /\bevery (?:single )?night\b/u,
  /(?:^|\s)(?:mujhe|dil|zindagi|मुझे|दिल|ज़िंदगी|जिंदगी)(?=\s|$)/u,
];

const PERSON = '(?:me|you|him|her|us|them)';

const CUES: Record<WatchedTone, readonly RegExp[]> = {
  sad: [
    /\b(?:i'm|im|i am|i was) (?:(?:so|too|still|just|really|completely|all|very|always) )*(?:broken|empty|lost|alone|numb|drained|hurt|hurting|in pain)\b/u,
    /\ball alone\b|\balone (?:again|tonight|forever)\b|\b(?:broken|empty|hurt|hurting|numb) inside\b/u,
    /\bhurts? (?:me|to (?:remember|think|love|lose|know|see you))\b/u,
    /\bpain of (?:losing|loving|missing|being|letting)\b|\bso much pain\b/u,
    new RegExp(`\\bmiss ${PERSON}\\b`, 'u'),
    /\bi (?:(?:still|just|really) )*miss (?:being|home|the way (?:we|you|he|she)|when we|what we|my (?:mom|mum|mother|dad|father|papa|grand\w+|nani|dadi|brother|sister|family|friends?|best friend))\b/u,
  ],
  breakup: [
    new RegExp(`\\bcheat(?:ed|ing) on ${PERSON}\\b`, 'u'),
    new RegExp(`\\bdumped ${PERSON}\\b|\\b(?:got|was|been|being|getting) dumped\\b`, 'u'),
    /\b(?:got|get|gave|need|needed|want|wanted|no|never|any) closure\b/u,
    /\bex (?:and i|texted|called|blocked|left|never)\b/u,
    /\bleft me(?= *(?:$|\.|for |and |after |when |because |without |alone|again|behind|last |before ))/u,
    /\bmov(?:e|ing) on from (?:you|him|her|them|us|someone)\b/u,
    /\b(?:trying|learning|learn|how|hard|hardest|ready|can't|cant|cannot|time)(?: \w+){0,3} mov(?:e|ing) on\b(?! to\b)/u,
  ],
  anxious: [
    /\b(?:i|my|constant|sheer|in a|in) panic\b/u,
    /\b(?:so much|too much|constant|work|exam|under) stress\b(?! (?:test|ball|relief|management))|\bstress (?:is|of|has|from)\b/u,
    /\bi worry\b|\b(?:constant|too much) worry\b/u,
    /\b(?:i|constant|full of|such) dread\b|\bdread in my\b/u,
    /\b(?:so much|bahut|itni) tension\b|\btension (?:ho rah\w+|ho gay\w+|se neend)\b/u,
    /\b(?:my|work|from|with|student) burnout\b|\bburnout is\b/u,
  ],
  angry: [
    /\bmad (?:at|about)\b|\b(?:makes?|made|making) (?:me|us) (?:so |really )?mad\b/u,
    new RegExp(`\\bhate[ds]? (?:${PERSON}|myself|everyone|my life|this (?:life|world|feeling)|what (?:you|he|she|they|this))\\b`, 'u'),
    /\b(?:pure|so much|full of|filled with|blind|my) rage\b|\brage (?:i feel|inside)\b/u,
  ],
};

/**
 * Literal idioms built on words that are otherwise clear. Removed before a
 * watched tone is scored.
 */
const LITERAL_IDIOMS: readonly RegExp[] = [
  // Delight, not grief: "crying at how cute", "tears over this biryani".
  /\b(?:crying|cry|cried|tears|dying) (?:at|over) (?:how|this|these|the way)\b/gu,
  // A headache or back pain, not heartache.
  /(?<=^|\s)(?:sar|sir|kamar|pet|ghutne|daant|gardan|सिर|सर|कमर|पेट|घुटने|दांत|गर्दन)(?: (?:ka|ke|mein|me|का|के|में))? (?:dard|दर्द)(?=\s|$)/gu,
];

export function maskLiteralIdioms(text: string): string {
  return LITERAL_IDIOMS.reduce((masked, idiom) => masked.replace(idiom, ' '), text);
}

/**
 * "In love with" a city, a kitchen or a song is enthusiasm. It is romance only
 * when a person follows. A bare name cannot be told from a place, so a name
 * does not count either; other romantic words in the caption still do.
 */
const LOVED_PERSON = [
  '(?:you|u|him|her|his|your|them|someone|somebody|each other|one another)',
  'the way (?:you|he|she|they|we)',
  "(?:my|this|that|the|a|an|one|same|another)(?: [\\p{L}\\p{M}']+){0,2} (?:man|woman|girl|guy|boy|person|stranger|soulmate|partner|husband|hubby|wife|boyfriend|girlfriend|bf|gf|fianc[eé]e?|crush|friend|bestie)",
].join('|');
const LOVED_THING = new RegExp(`(?<=^|\\s)in love with(?=\\s+[\\p{L}\\p{N}])(?!\\s+(?:${LOVED_PERSON})(?![\\p{L}\\p{M}\\p{N}]))`, 'gu');

export function maskLovedThings(text: string): string {
  return text.replace(LOVED_THING, ' ');
}

/** The heartbreak emoji among some matched terms. */
export function heartbreakEmoji(matched: ReadonlySet<string>): number {
  return CORROBORATING_EMOJI.breakup.filter((emoji) => matched.has(emoji)).length;
}

export function isWatchedTone(category: string): category is WatchedTone {
  return Object.hasOwn(WEAK, category);
}

/**
 * Whether the written evidence for a watched tone stands up.
 *
 * True when any matched term is unambiguous, when a cue shows the caption is
 * about feelings, when a matching emoji agrees, or when two separate weak
 * terms of the same tone occur. `terms` are the lexicon terms the creator
 * wrote; `text` is the lower-case caption with negated terms removed.
 */
export function toneIsSupported(
  tone: WatchedTone,
  terms: ReadonlySet<string>,
  text: string,
  raw: string,
  lexicon: CategoryLexicon,
): boolean {
  const lexical = [...terms].filter((term) => !lexicon.emoji.includes(term));
  if (lexical.some((term) => !WEAK[tone].has(term))) return true;
  // "he left me" also matches "left me": one piece of evidence, not two.
  const separate = lexical.filter(
    (term) => !lexical.some((other) => other !== term && ` ${other} `.includes(` ${term} `)),
  );
  if (separate.length > 1) return true;
  if (CORROBORATING_EMOJI[tone].some((emoji) => raw.includes(emoji))) return true;
  const words = text.replace(/[^\p{L}\p{N}\p{M}'.]+/gu, ' ').trim();
  // A caption that is only the word ("Broken.") is a statement of feeling.
  if (separate.length === 1 && words.replace(/\.$/u, '').trim() === separate[0]) return true;
  return FEELING.some((cue) => cue.test(words)) || CUES[tone].some((cue) => cue.test(words));
}
