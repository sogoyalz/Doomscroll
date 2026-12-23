// What Doomscroll understood about one reel, and why.
//
// The stored `category` is a single label that pattern detection depends on.
// It cannot say *why* a reel came back as `neutral` or with no label at all,
// and users read both as "the classifier failed". This module answers that
// separately, on several independent dimensions:
//
//   status   — classified, or the specific reason it was not
//   topic    — what the reel is about (optional secondary topics)
//   tone     — an emotional register, explicitly "none detected", or unknown
//   sources  — which channels the evidence came from (never the text itself)
//   inputs   — what metadata was available to read
//
// Everything here describes the CONTENT, never the viewer. A breakup-advice
// reel can be topic `relationships` with no emotional tone detected; nothing
// in this record is a statement about the person who watched it.
//
// Pure. Computed on read for standard-mode history (the text is there to
// re-read, so the answer always matches the current classifier) and stored at
// capture only for minimal-mode views, which keep no text to re-read.

import { classifyDetailed, type ClassifierInput, type EvidenceSource, type ScoredCategory } from './classifier.js';
import { captionCompleteness, type CaptionCompleteness } from './caption.js';
import { detectScript, isSupportedScript, looksHinglish, type Script } from './language.js';
import { LEXICON_VERSION } from './lexicon.js';
import { MODEL_VERSION } from './model-labels.js';
import { isCharged, TAXONOMY_VERSION, TOPIC_CATEGORIES } from './taxonomy.js';
import type { ReelEvent } from './types.js';

export type { EvidenceSource } from './classifier.js';

/**
 * Why a reel has the label it has.
 *
 * `classified` is the only status with a confident topic or tone. Every other
 * value is a distinct reason the classifier abstained, so a dashboard or an
 * export never has to collapse "no caption" and "caption about something we
 * have no word for" into the same `neutral`.
 */
export type AnalysisStatus =
  /** A topic or emotional tone was recognised with enough evidence. */
  | 'classified'
  /** Readable text in a supported script, but nothing in it matched the taxonomy. */
  | 'no-recognized-topic'
  /** Something matched, but too weakly to name. */
  | 'low-confidence'
  /** Two categories matched equally. */
  | 'ambiguous'
  /** Only the first line of the caption was visible, and it did not settle it. */
  | 'incomplete-caption'
  /** No caption, subject hashtags or audio title at all. */
  | 'missing-metadata'
  /** Text in a writing system the lexicon has no vocabulary for. */
  | 'unsupported-language'
  /** A minimal-mode view saved before analysis existed: only the label survives. */
  | 'not-analyzed';

export const ANALYSIS_STATUSES: readonly AnalysisStatus[] = [
  'classified',
  'no-recognized-topic',
  'low-confidence',
  'ambiguous',
  'incomplete-caption',
  'missing-metadata',
  'unsupported-language',
  'not-analyzed',
];

/**
 * `none-detected` is a claim: the whole caption was read and carried no
 * emotional vocabulary. `unknown` is the absence of one — the caption was cut
 * off, missing, or only the soundtrack spoke.
 */
export type ToneStatus = 'detected' | 'none-detected' | 'unknown';

export interface AnalysisInputs {
  caption: CaptionCompleteness;
  /** Subject hashtags, after reach tags like #fyp are removed. */
  hashtags: number;
  audio: boolean;
  /** Words shown in the video were available as text. Absent on older analyses. */
  screenText?: boolean;
  /** A caption with no letters or digits: emoji and punctuation only. */
  emojiOnly: boolean;
  /** Omitted for minimal-mode views. */
  script?: Script;
  /** Omitted for minimal-mode views. */
  hinglish?: boolean;
}

export interface ReelAnalysis {
  status: AnalysisStatus;
  topic: string | null;
  secondaryTopics: string[];
  tone: string | null;
  toneStatus: ToneStatus;
  /**
   * The classifier's heuristic 0–1 score for the stored label. NOT a
   * calibrated probability: no labelled data exists to calibrate it against.
   */
  score: number | null;
  sources: EvidenceSource[];
  inputs: AnalysisInputs;
  engine: 'local-rules' | typeof MODEL_VERSION;
  classifierVersion: number;
  taxonomyVersion: number;
}

const MAX_SECONDARY = 2;

const TOPICS = new Set<string>(TOPIC_CATEGORIES);

function metricOf(written: boolean) {
  return (candidate: ScoredCategory) => (written ? candidate.lexical : candidate.score);
}

/** The best topic on its own dimension, whatever the emotional label. */
function rankTopics(scores: ScoredCategory[], written: boolean) {
  const metric = metricOf(written);
  return scores
    .filter((candidate) => TOPICS.has(candidate.category) && metric(candidate) > 0)
    .sort((a, b) => metric(b) - metric(a));
}

function inputsOf(raw: ClassifierInput, cleaned: ClassifierInput): AnalysisInputs {
  const caption = raw.captionCompleteness ?? captionCompleteness(raw.captionText);
  const text = cleaned.captionText ?? '';
  const visible = [cleaned.captionText, raw.screenText, ...cleaned.hashtags].filter(Boolean).join(' ');
  return {
    caption: raw.captionText?.trim() ? caption : 'missing',
    hashtags: cleaned.hashtags.length,
    audio: Boolean(raw.audioName?.trim()),
    ...(raw.screenText?.trim() ? { screenText: true } : {}),
    emojiOnly: text.length > 0 && !/[\p{L}\p{N}]/u.test(text),
    script: detectScript(visible),
    hinglish: looksHinglish(visible),
  };
}

/**
 * Analyses a reel from its metadata.
 *
 * The label (`topic` when non-emotional, `tone` when emotional) always agrees
 * with classify(): this explains the classifier's answer, it does not
 * second-guess it. The only additions are the independent topic beside an
 * emotional label, and the reason behind every abstention.
 */
export function analyze(raw: ClassifierInput): ReelAnalysis {
  const detailed = classifyDetailed(raw);
  const { result, scores, written } = detailed;
  const inputs = inputsOf(raw, detailed.input);
  const base = {
    secondaryTopics: [] as string[],
    inputs,
    engine: 'local-rules' as const,
    classifierVersion: LEXICON_VERSION,
    taxonomyVersion: TAXONOMY_VERSION,
  };

  if (!detailed.hasSignal) {
    return {
      ...base,
      status: 'missing-metadata',
      topic: null,
      tone: null,
      toneStatus: 'unknown',
      score: null,
      sources: [],
    };
  }

  const metric = metricOf(written);
  const topics = rankTopics(scores, written);
  const truncated = inputs.caption === 'truncated';
  // Whole caption read and no emotional register found: that is a finding,
  // not a gap. Audio-only reads say nothing about the creator's own words,
  // and weak emotional vocabulary that lost (too weak, a sales caption, a
  // cut-off line) leaves tone unknown rather than "none".
  const authoredText =
    Boolean(detailed.input.captionText) ||
    Boolean(raw.screenText?.trim()) ||
    detailed.input.hashtags.length > 0;
  const weakTone = scores.some((candidate) => isCharged(candidate.category) && metric(candidate) > 0);
  const tone = detailed.tone?.category ?? null;
  const toneStatus: ToneStatus = tone
    ? 'detected'
    : authoredText && !truncated && !weakTone
      ? 'none-detected'
      : 'unknown';

  if (!result) {
    // classify() returns null with a signal only for a truncated caption it
    // could not settle.
    const best = topics[0];
    return {
      ...base,
      status: 'incomplete-caption',
      topic: null,
      // Shown as a hint, never as the label: the rest of the caption may say otherwise.
      secondaryTopics: best ? [best.category] : [],
      tone: null,
      toneStatus: 'unknown',
      score: null,
      sources: best ? [...best.sources].sort() : [],
    };
  }

  if (result.category !== 'neutral') {
    const charged = isCharged(result.category);
    const winner = scores.find((candidate) => candidate.category === result.category);
    // The single label decides its own dimension; the other dimension is
    // reported independently, under the same guards.
    const topic = charged ? (detailed.topic?.category ?? null) : result.category;
    const lead = topic ? metric(scores.find((candidate) => candidate.category === topic)!) : 0;
    const secondaryTopics = topics
      .filter((candidate) => candidate.category !== topic && lead > 0 && metric(candidate) >= lead / 2)
      .slice(0, MAX_SECONDARY)
      .map((candidate) => candidate.category);
    const sources = new Set(winner?.sources ?? []);
    for (const source of scores.find((candidate) => candidate.category === (charged ? topic : tone))?.sources ?? []) {
      sources.add(source);
    }
    return {
      ...base,
      status: 'classified',
      topic,
      secondaryTopics,
      tone: charged ? result.category : tone,
      toneStatus: charged ? 'detected' : toneStatus,
      score: result.confidence,
      sources: [...sources].sort(),
    };
  }

  // Neutral: find out which kind of nothing it was.
  const ranked = [...scores].sort((a, b) => metric(b) - metric(a));
  const top = ranked[0] ? metric(ranked[0]) : 0;
  const second = ranked[1] ? metric(ranked[1]) : 0;
  let status: AnalysisStatus;
  if (top <= 0) {
    status = inputs.script && !isSupportedScript(inputs.script) ? 'unsupported-language' : 'no-recognized-topic';
  } else if (top === second) {
    status = 'ambiguous';
  } else {
    status = 'low-confidence';
  }
  return {
    ...base,
    status,
    topic: null,
    tone: null,
    toneStatus,
    score: null,
    sources: [],
  };
}

/** Whether a stored analysis was produced by the current classifier and taxonomy. */
/** Whether a stored analysis was made by this lexicon and taxonomy. */
export function isCurrent(analysis: ReelAnalysis | undefined): analysis is ReelAnalysis {
  return (
    analysis !== undefined &&
    analysis.classifierVersion === LEXICON_VERSION &&
    analysis.taxonomyVersion === TAXONOMY_VERSION
  );
}

/**
 * The analysis for a stored reel.
 *
 * Standard-mode history is re-read, so it always reflects the current
 * classifier. A minimal-mode view keeps whatever was stored at capture — its
 * text is gone, and nothing legitimate can reconstruct a reason from a
 * category alone. Older minimal views without a stored analysis say so.
 */
export function describeEvent(event: ReelEvent): ReelAnalysis {
  if (event.minimized) {
    if (event.analysis) return event.analysis;
    return {
      status: 'not-analyzed',
      topic: event.category && !isCharged(event.category) && event.category !== 'neutral' ? event.category : null,
      secondaryTopics: [],
      tone: isCharged(event.category) ? event.category : null,
      toneStatus: isCharged(event.category) ? 'detected' : 'unknown',
      score: event.categoryConfidence,
      sources: [],
      inputs: { caption: event.captionCompleteness ?? 'missing', hashtags: 0, audio: false, emojiOnly: false },
      engine: 'local-rules',
      classifierVersion: LEXICON_VERSION,
      taxonomyVersion: TAXONOMY_VERSION,
    };
  }
  if (event.mediaReport && event.analysis) return event.analysis;
  const analysis = isCurrent(event.analysis) ? event.analysis : analyze(event);
  const details = event.classificationDetails;
  if (event.mediaReport && event.category === 'neutral' && event.categoryConfidence === 0) {
    return { ...analysis, topic: null, tone: null, secondaryTopics: [], toneStatus: 'unknown',
      engine: details?.engine === MODEL_VERSION ? MODEL_VERSION : 'local-rules',
      status: 'low-confidence', score: 0 };
  }
  if (event.mediaReport && event.category && TOPICS.has(event.category) &&
      analysis.topic !== event.category && details?.engine !== MODEL_VERSION) {
    return { ...analysis, status: 'classified', topic: event.category,
      secondaryTopics: analysis.secondaryTopics.filter(t => t !== event.category),
      score: event.categoryConfidence };
  }
  if (details?.engine !== MODEL_VERSION) return analysis;
  // Experimental model rows: the stored label came from the model, so the
  // explanation reports the model's dimensions rather than the rules'.
  if (!event.category || event.category === 'neutral') {
    return { ...analysis, engine: MODEL_VERSION, topic: null, tone: null, secondaryTopics: [],
      toneStatus: 'unknown', score: event.categoryConfidence,
      status: !event.category ? (analysis.status === 'missing-metadata' ? 'missing-metadata' : 'incomplete-caption')
        : details.status === 'uncertain' || analysis.status === 'classified' ? 'low-confidence' : analysis.status };
  }
  const charged = isCharged(event.category);
  const namedTopic = event.category && TOPICS.has(event.category) ? event.category : null;
  const tone = charged ? event.category : details.tone ?? analysis.tone;
  return {
    ...analysis,
    engine: MODEL_VERSION,
    status: 'classified',
    topic: namedTopic ?? (charged && analysis.topic && analysis.sources.some(
      source => source === 'caption' || source === 'hashtags'
    ) ? analysis.topic : details.topic ?? analysis.topic),
    secondaryTopics: analysis.secondaryTopics.filter(topic => topic !== namedTopic),
    tone,
    toneStatus: tone ? 'detected' : analysis.toneStatus,
    score: event.categoryConfidence,
  };
}

/**
 * The analysis to persist for a minimal-mode view: derived fields only.
 * Script and the Hinglish flag describe the text's language, which minimal
 * mode promises not to keep.
 */
export function minimalAnalysis(analysis: ReelAnalysis): ReelAnalysis {
  const inputs = { ...analysis.inputs };
  delete inputs.script;
  delete inputs.hinglish;
  return { ...analysis, inputs };
}

/** Plain-language status, for a dashboard row or a tooltip. */
export const STATUS_LABELS: Record<AnalysisStatus, string> = {
  classified: 'Classified',
  'no-recognized-topic': 'Topic not recognized',
  'low-confidence': 'Not enough evidence',
  ambiguous: 'Mixed signals',
  'incomplete-caption': 'Caption cut off',
  'missing-metadata': 'No text to analyze',
  'unsupported-language': 'Language not supported',
  'not-analyzed': 'Recorded without details',
};

const SOURCE_WORDS: Record<EvidenceSource, string> = {
  caption: 'caption',
  hashtags: 'hashtags',
  audio: 'soundtrack title',
  emoji: 'emoji',
  screen: 'on-screen text',
};

function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/**
 * One sentence explaining the result, in terms a user can check against the
 * reel. Never claims more than the status supports.
 */
export function explainAnalysis(analysis: ReelAnalysis): string {
  switch (analysis.status) {
    case 'classified': {
      const from = joinWords(analysis.sources.map((source) => SOURCE_WORDS[source]));
      if (analysis.sources.length === 1 && analysis.sources[0] === 'audio') {
        return 'Analyzed from the soundtrack title only, which is weak evidence.';
      }
      return from ? `Analyzed from ${from}.` : 'Analyzed from the reel’s text.';
    }
    case 'no-recognized-topic':
      return 'The text was read, but its topic isn’t one Doomscroll recognizes yet.';
    case 'low-confidence':
      return 'Not enough information to classify this Reel.';
    case 'ambiguous':
      return 'The text pointed to more than one category equally.';
    case 'incomplete-caption':
      return 'Topic uncertain because the caption was cut off.';
    case 'missing-metadata':
      return 'No caption, hashtags or audio name to analyze.';
    case 'unsupported-language':
      return 'The caption is in a language Doomscroll can’t analyze yet.';
    case 'not-analyzed':
      return 'Saved in minimal mode before details were recorded.';
  }
}

/**
 * Which part of the pipeline a reel's result comes down to, for the per-reel
 * view and the live validation protocol.
 *
 * Kept to what the stored data can actually tell apart. In particular it
 * cannot separate "the reel had no caption" from "the page did not show us
 * one": both are stored as a missing caption. Extraction failures are counted
 * in aggregate by the extraction-health panel instead, and the text below
 * says so rather than guessing.
 */
export type ReelDiagnosis =
  | 'classified'
  | 'missing-info'
  | 'unsupported-language'
  | 'uncertain'
  | 'model-error'
  | 'not-analyzed';

export function diagnoseReel(event: ReelEvent): { kind: ReelDiagnosis; text: string } {
  const analysis = describeEvent(event);
  if (event.classificationDetails?.status === 'fallback') {
    return {
      kind: 'model-error',
      text: 'The experimental model failed on this Reel, so the built-in rules were used instead.',
    };
  }
  switch (analysis.status) {
    case 'classified':
      return { kind: 'classified', text: explainAnalysis(analysis) };
    case 'missing-metadata':
      return {
        kind: 'missing-info',
        text: 'No caption, hashtags or audio name were recorded. Either the Reel had none, or the page did not show them when it was watched; the two cannot be told apart afterwards.',
      };
    case 'incomplete-caption':
      return { kind: 'missing-info', text: 'Only the first line of the caption was visible, and it was not enough.' };
    case 'unsupported-language':
      return { kind: 'unsupported-language', text: explainAnalysis(analysis) };
    case 'not-analyzed':
      return { kind: 'not-analyzed', text: explainAnalysis(analysis) };
    default:
      return analysis.inputs.emojiOnly
        ? { kind: 'missing-info', text: 'The caption was emoji only, with no words to read.' }
        : { kind: 'uncertain', text: explainAnalysis(analysis) };
  }
}

/** Short notes about missing inputs: "No hashtags found." */
export function inputNotes(analysis: ReelAnalysis): string[] {
  const notes: string[] = [];
  const { inputs } = analysis;
  if (analysis.status === 'missing-metadata' || analysis.status === 'not-analyzed') return notes;
  if (inputs.caption === 'missing') notes.push('No caption found.');
  else if (inputs.emojiOnly) notes.push('Caption is emoji only.');
  if (inputs.hashtags === 0) notes.push('No hashtags found.');
  return notes;
}

/** Counts per status, for coverage figures. */
export function statusCounts(analyses: Iterable<ReelAnalysis>): Record<AnalysisStatus, number> {
  const counts = Object.fromEntries(ANALYSIS_STATUSES.map((status) => [status, 0])) as Record<
    AnalysisStatus,
    number
  >;
  for (const analysis of analyses) counts[analysis.status]++;
  return counts;
}

/** Library-wide coverage: how much history was understood, and why the rest was not. */
export interface CoverageReport {
  /** Reels counted below. */
  total: number;
  /** Older reels still waiting for the background pass, not counted. */
  pending: number;
  status: Record<AnalysisStatus, number>;
  tone: Record<ToneStatus, number>;
  inputs: {
    captionMissing: number;
    captionTruncated: number;
    emojiOnly: number;
    noHashtags: number;
    noAudio: number;
  };
  /** Script counts; minimal-mode views have none and are counted as unknown. */
  scripts: Record<Script | 'unknown', number>;
  hinglish: number;
}

/**
 * How many reels without a current stored analysis one report re-scores.
 * New views are saved with their analysis and older ones gain it in the
 * background pass after a lexicon change; until that pass finishes, re-scoring
 * a large history on every dashboard load took seconds (about 9 s for 50,000
 * reels in Chromium), so the rest are counted as pending instead.
 */
export const COVERAGE_ANALYSIS_BUDGET = 2000;

export function coverageReport(
  events: readonly ReelEvent[],
  budget = COVERAGE_ANALYSIS_BUDGET,
): CoverageReport {
  const analyses: ReelAnalysis[] = [];
  let pending = 0;
  // Newest first, so the budget goes to the reels the user remembers.
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (!event.minimized && !isCurrent(event.analysis)) {
      if (budget <= 0) {
        pending++;
        continue;
      }
      budget--;
    }
    analyses.push(describeEvent(event));
  }
  const tone: Record<ToneStatus, number> = { detected: 0, 'none-detected': 0, unknown: 0 };
  const scripts: Record<Script | 'unknown', number> = {
    latin: 0, devanagari: 0, mixed: 0, other: 0, none: 0, unknown: 0,
  };
  const inputs = { captionMissing: 0, captionTruncated: 0, emojiOnly: 0, noHashtags: 0, noAudio: 0 };
  let hinglish = 0;
  for (const a of analyses) {
    tone[a.toneStatus]++;
    scripts[a.inputs.script ?? 'unknown']++;
    if (a.inputs.hinglish) hinglish++;
    if (a.status === 'not-analyzed') continue;
    if (a.inputs.caption === 'missing') inputs.captionMissing++;
    if (a.inputs.caption === 'truncated') inputs.captionTruncated++;
    if (a.inputs.emojiOnly) inputs.emojiOnly++;
    if (a.inputs.hashtags === 0) inputs.noHashtags++;
    if (!a.inputs.audio) inputs.noAudio++;
  }
  return { total: analyses.length, pending, status: statusCounts(analyses), tone, inputs, scripts, hinglish };
}
