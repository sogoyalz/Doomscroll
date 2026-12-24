// DRAFT contract for describing a Reel on separate axes: topic, tone, format
// and language. See docs/taxonomy-contract.md.
//
// Status: draft 3. The lists match research/annotation/labels.json and may
// still change after the labelling pilot. Nothing in the running extension
// uses this file yet: stored records, reminders and the dashboard still use
// taxonomy 2 (taxonomy.ts). `fromEvent` reads old records into this shape
// without changing them.
//
// Everything here describes the content, never the person watching it.

import { describeEvent, type AnalysisStatus, type ReelAnalysis } from './analysis.js';
import { isCharged } from './taxonomy.js';
import type { ReelEvent, ReelReview } from './types.js';

export const CONTRACT_VERSION = 3;
/** Same value as guidelineVersion in research/annotation/labels.json. */
export const CONTRACT_LABELS = '2.0-draft';

/**
 * Broad groups and the topics inside them. IDs are stored and compared, so
 * they never change meaning; display names live in TOPIC_NAMES.
 */
export const TOPIC_GROUPS = {
  knowledge: ['education', 'careers', 'technology', 'science', 'finance', 'news'],
  entertainment: ['film-tv', 'celebrity', 'music', 'dance', 'gaming', 'art', 'everyday-humour'],
  active: ['sports', 'fitness', 'health'],
  living: ['food', 'travel', 'fashion', 'beauty', 'home', 'pets-nature', 'vehicles', 'lifestyle'],
  people: ['relationships', 'family', 'culture-religion'],
  /** A clear subject that has no topic of its own. Not a place for "don't know". */
  other: ['other'],
} as const;

export type TopicGroup = keyof typeof TOPIC_GROUPS;
export type TopicId = (typeof TOPIC_GROUPS)[TopicGroup][number];

export const TONES = [
  'none-evident', 'humorous', 'uplifting', 'romantic', 'sad', 'breakup', 'anxious', 'angry', 'other',
] as const;
export const FORMATS = [
  'talking-head', 'tutorial', 'sketch', 'meme', 'edit', 'montage', 'vlog', 'animation', 'performance',
  'podcast-clip', 'advertisement', 'other',
] as const;
export const LANGUAGES = ['en', 'hi-deva', 'hi-latn', 'mixed', 'other', 'none'] as const;

export type ToneId = (typeof TONES)[number];
export type FormatId = (typeof FORMATS)[number];
export type LanguageId = (typeof LANGUAGES)[number];

const GROUP_OF = new Map<string, TopicGroup>(
  (Object.keys(TOPIC_GROUPS) as TopicGroup[]).flatMap((group) =>
    TOPIC_GROUPS[group].map((topic): [string, TopicGroup] => [topic, group])),
);
export const TOPIC_IDS = [...GROUP_OF.keys()] as TopicId[];
export const groupOf = (topic: TopicId): TopicGroup => GROUP_OF.get(topic)!;

export const TOPIC_NAMES: Record<TopicId, string> = {
  education: 'Education', careers: 'Careers', technology: 'Technology', science: 'Science',
  finance: 'Money', news: 'News', 'film-tv': 'Film & TV', celebrity: 'Celebrity', music: 'Music',
  dance: 'Dance', gaming: 'Gaming', art: 'Art', 'everyday-humour': 'Everyday humour', sports: 'Sports',
  fitness: 'Fitness', health: 'Health', food: 'Food', travel: 'Travel', fashion: 'Fashion',
  beauty: 'Beauty', home: 'Home', 'pets-nature': 'Pets & nature', vehicles: 'Vehicles',
  lifestyle: 'Lifestyle', relationships: 'Relationships', family: 'Family',
  'culture-religion': 'Culture & religion', other: 'Other',
};

/** Why an axis has no answer. Each is a different fact; none of them means "neutral". */
export const UNKNOWN_REASONS = [
  /** This axis did not exist, or was not looked at, when the record was made. */
  'not-measured',
  /** A minimal-mode view saved before reasons were recorded. */
  'not-analyzed',
  /** Nothing to read. */
  'no-text',
  'incomplete-text',
  'unsupported-language',
  /** Text was read, and no label was reached on this axis. */
  'not-recognized',
  'weak-evidence',
  'conflicting-evidence',
  /** The Reel was judged to have no subject. A finding, not a gap. */
  'no-clear-subject',
  /** A person looked and could not say. */
  'person-unsure',
] as const;
export type UnknownReason = (typeof UNKNOWN_REASONS)[number];

export interface Unknown {
  status: 'unknown';
  reason: UnknownReason;
}
export interface Scored {
  /** Null when nothing was scored, as with a person's own label. */
  score: number | null;
  /** True only if the score was fitted to human labels. False for every score that exists today. */
  calibrated: boolean;
}
export type TopicDecision =
  | ({
      status: 'known';
      group: TopicGroup;
      /** Null when only the broad group is supported. */
      topic: TopicId | null;
      secondary: TopicId[];
    } & Scored)
  | Unknown;
export type ToneDecision = ({ status: 'known'; tone: ToneId } & Scored) | Unknown;
export type FormatDecision = ({ status: 'known'; format: FormatId } & Scored) | Unknown;
export type LanguageDecision = ({ status: 'known'; language: LanguageId } & Scored) | Unknown;

export interface ContentLabels {
  topic: TopicDecision;
  tone: ToneDecision;
  format: FormatDecision;
  language: LanguageDecision;
}

/** What produced the automatic labels. Null means the record does not say. */
export interface ContentProvenance {
  engine: string | null;
  classifierVersion: number | null;
  /** Taxonomy the labels were first made in; 2 for everything read from old records. */
  taxonomyVersion: number | null;
  captureBuild: string | null;
  /** The taxonomy 2 labels before translation, so nothing is lost where two became one. */
  original: { topic: string | null; secondary: string[]; tone: string | null } | null;
}

export const CORRECTABLE = ['topic', 'tone', 'format'] as const;
export type CorrectableAxis = (typeof CORRECTABLE)[number];

export interface ContentRecord {
  contract: typeof CONTRACT_VERSION;
  labels: typeof CONTRACT_LABELS;
  viewId: string;
  automatic: ContentLabels;
  /**
   * What a person decided, axis by axis. An axis that is absent was not
   * looked at: it stays automatic and must not count as checked by a person.
   * `original` holds the taxonomy 2 labels chosen in an old review, if any.
   */
  correction: (Partial<Pick<ContentLabels, CorrectableAxis>> & {
    original: { topic: string | null; tone: string | null } | null;
  }) | null;
  provenance: ContentProvenance;
}

const unknown = (reason: UnknownReason): Unknown => ({ status: 'unknown', reason });

/** The labels to show and count: a person's own answer first, then the automatic one. */
export function effective(record: ContentRecord): ContentLabels {
  const { automatic, correction } = record;
  if (!correction) return automatic;
  const { topic = automatic.topic, tone = automatic.tone, format = automatic.format } = correction;
  return { ...automatic, topic, tone, format };
}

// ---------------------------------------------------------------------------
// Taxonomy 2 → this contract

type LegacyTopic = { group: TopicGroup; topic: TopicId | null };

/**
 * An old topic is translated to a specific one only where both mean the same
 * thing. The other three covered several of today's topics, and the record
 * does not say which:
 *   learning       → education or careers
 *   entertainment  → film, television or celebrities
 *   comedy         → a joke about any subject; humour is now a tone
 */
export const LEGACY_TOPICS: Record<string, LegacyTopic> = {
  comedy: { group: 'entertainment', topic: null },
  entertainment: { group: 'entertainment', topic: null },
  learning: { group: 'knowledge', topic: null },
  ...Object.fromEntries(
    ([
      ['music', 'music'], ['dance', 'dance'], ['food', 'food'], ['fitness', 'fitness'], ['sports', 'sports'],
      ['tech', 'technology'], ['fashion', 'fashion'], ['travel', 'travel'], ['gaming', 'gaming'],
      ['pets', 'pets-nature'], ['art', 'art'], ['finance', 'finance'], ['news', 'news'], ['science', 'science'],
      ['relationships', 'relationships'], ['beauty', 'beauty'], ['family', 'family'], ['home', 'home'],
      ['vehicles', 'vehicles'],
    ] as [string, TopicId][]).map(([old, topic]) => [old, { group: groupOf(topic), topic }]),
  ),
};

/** `joyful` and `motivational` become one tone; provenance keeps which it was. */
export const LEGACY_TONES: Record<string, ToneId> = {
  joyful: 'uplifting', motivational: 'uplifting', sad: 'sad', breakup: 'breakup', anxious: 'anxious',
  angry: 'angry', romantic: 'romantic',
};

const REASONS: Record<Exclude<AnalysisStatus, 'classified'>, UnknownReason> = {
  'no-recognized-topic': 'not-recognized',
  'low-confidence': 'weak-evidence',
  ambiguous: 'conflicting-evidence',
  'incomplete-caption': 'incomplete-text',
  'missing-metadata': 'no-text',
  'unsupported-language': 'unsupported-language',
  'not-analyzed': 'not-analyzed',
};

function topicFrom(old: string, secondary: string[], score: number | null): TopicDecision {
  const mapped = Object.hasOwn(LEGACY_TOPICS, old) ? LEGACY_TOPICS[old]! : null;
  if (!mapped) return unknown('not-recognized');
  const others = secondary.flatMap((name) => {
    const topic = Object.hasOwn(LEGACY_TOPICS, name) ? LEGACY_TOPICS[name]!.topic : null;
    return topic && topic !== mapped.topic ? [topic] : [];
  });
  return { status: 'known', ...mapped, secondary: [...new Set(others)], score, calibrated: false };
}

function automaticTopic(analysis: ReelAnalysis): TopicDecision {
  if (analysis.topic) {
    // The saved score belongs to the one stored label, which is the tone when there is one.
    return topicFrom(analysis.topic, analysis.secondaryTopics, analysis.tone ? null : analysis.score);
  }
  // Classified by tone alone: the text was read, but no subject was named.
  return unknown(analysis.status === 'classified' ? 'not-recognized' : REASONS[analysis.status]);
}

function automaticTone(analysis: ReelAnalysis): ToneDecision {
  if (analysis.tone && Object.hasOwn(LEGACY_TONES, analysis.tone))
    return { status: 'known', tone: LEGACY_TONES[analysis.tone]!, score: analysis.score, calibrated: false };
  if (analysis.toneStatus === 'none-detected') {
    // Humour was a topic then. Calling a joke "no tone" would be wrong, and
    // calling it humorous would be a reading nobody made.
    return [analysis.topic, ...analysis.secondaryTopics].includes('comedy')
      ? unknown('not-measured')
      : { status: 'known', tone: 'none-evident', score: null, calibrated: false };
  }
  if (analysis.status !== 'classified') return unknown(REASONS[analysis.status]);
  return unknown(analysis.inputs.caption === 'truncated' ? 'incomplete-text' : 'weak-evidence');
}

/**
 * Old records hold the writing system, not the language. Latin letters may be
 * English or anything else, and Devanagari may be Marathi, so neither is
 * turned into a language.
 */
function automaticLanguage({ inputs }: ReelAnalysis): LanguageDecision {
  const known = (language: LanguageId): LanguageDecision =>
    ({ status: 'known', language, score: null, calibrated: false });
  if (inputs.script === 'none') return known('none');
  if (inputs.script === 'latin' && inputs.hinglish) return known('hi-latn');
  return unknown('not-measured');
}

function correctionFrom(review: ReelReview): ContentRecord['correction'] {
  const person = { score: null, calibrated: false };
  const topic: TopicDecision = review.topic
    ? topicFrom(review.topic, [], null)
    : review.topicAbstention === 'other'
      ? { status: 'known', group: 'other', topic: 'other', secondary: [], ...person }
      : unknown(review.topicAbstention === 'unsure' ? 'person-unsure' : 'no-clear-subject');
  const tone: ToneDecision = review.tone && Object.hasOwn(LEGACY_TONES, review.tone)
    ? { status: 'known', tone: LEGACY_TONES[review.tone]!, ...person }
    : review.toneAbstention
      ? review.toneAbstention === 'other' ? { status: 'known', tone: 'other', ...person } : unknown('person-unsure')
      : { status: 'known', tone: 'none-evident', ...person };
  return { topic, tone, original: { topic: review.topic, tone: review.tone } };
}

/**
 * Reads any stored view into the contract. The record is not changed, and
 * nothing is filled in that it does not support: format is always unknown,
 * because no version so far has looked at it.
 */
export function fromEvent(event: ReelEvent, analysis: ReelAnalysis = describeEvent(event)): ContentRecord {
  const recorded = analysis.status !== 'not-analyzed';
  return {
    contract: CONTRACT_VERSION,
    labels: CONTRACT_LABELS,
    viewId: event.id,
    automatic: {
      topic: automaticTopic(analysis),
      tone: automaticTone(analysis),
      format: unknown('not-measured'),
      language: automaticLanguage(analysis),
    },
    correction: event.review ? correctionFrom(event.review) : null,
    provenance: {
      // A minimal view without a saved analysis does not say what labelled it.
      engine: recorded ? analysis.engine : null,
      classifierVersion: recorded ? analysis.classifierVersion : null,
      taxonomyVersion: recorded ? analysis.taxonomyVersion : null,
      captureBuild: event.contentBuild ?? null,
      original: { topic: analysis.topic, secondary: analysis.secondaryTopics, tone: analysis.tone },
    },
  };
}

// ---------------------------------------------------------------------------
// This contract → the reminder detector

/**
 * The taxonomy 2 tone this record supports, for the reminder detector, or
 * null. Only a translation: whether a view is reliable enough to count stays
 * with reminder-evidence.ts.
 */
export function detectorTone(record: ContentRecord): string | null {
  const { tone } = effective(record);
  if (tone.status !== 'known') return null;
  const original = record.correction?.tone ? record.correction.original : record.provenance.original;
  if (original?.tone && LEGACY_TONES[original.tone] === tone.tone) return original.tone;
  // `uplifting` was two tones, and the record does not say which.
  return isCharged(tone.tone) ? tone.tone : null;
}

// ---------------------------------------------------------------------------
// Checking records made elsewhere (a new classifier, a prediction file)

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What is wrong with a value that claims to be ContentLabels. Empty means valid. */
export function labelProblems(value: unknown): string[] {
  if (!isObject(value)) return ['labels must be an object'];
  const problems: string[] = [];
  const lists = { topic: TOPIC_IDS, tone: TONES, format: FORMATS, language: LANGUAGES } as const;
  for (const axis of ['topic', 'tone', 'format', 'language'] as const) {
    const at = (text: string) => problems.push(`${axis}: ${text}`);
    const decision = value[axis];
    if (!isObject(decision)) { at('missing'); continue; }
    if (decision.status === 'unknown') {
      if (!(UNKNOWN_REASONS as readonly unknown[]).includes(decision.reason)) at('unknown needs a listed reason');
      if (Object.keys(decision).length !== 2) at('unknown cannot carry an answer');
      continue;
    }
    if (decision.status !== 'known') { at('status must be known or unknown'); continue; }
    const answer = decision[axis];
    const listed = (lists[axis] as readonly unknown[]).includes(answer);
    if (!listed && !(axis === 'topic' && answer === null)) at('not a listed label');
    const { score } = decision;
    if (score !== null && !(typeof score === 'number' && score >= 0 && score <= 1)) at('score must be null or 0–1');
    if (typeof decision.calibrated !== 'boolean') at('must say whether the score is calibrated');
    if (axis !== 'topic') continue;
    if (typeof decision.group !== 'string' || !Object.hasOwn(TOPIC_GROUPS, decision.group)) at('not a listed group');
    else if (listed && groupOf(answer as TopicId) !== decision.group) at('topic is not in that group');
    const { secondary } = decision;
    if (!Array.isArray(secondary) || new Set(secondary).size !== secondary.length ||
        secondary.some((topic) => !(TOPIC_IDS as unknown[]).includes(topic) || topic === answer))
      at('secondary topics must be listed, distinct and differ from the main one');
  }
  const extra = Object.keys(value).filter((key) => !Object.hasOwn(lists, key));
  if (extra.length) problems.push(`unexpected fields: ${extra.join(', ')}`);
  return problems;
}
