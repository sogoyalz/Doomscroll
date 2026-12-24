// CSV serialization for data export.
//
// Caption text is scraped from instagram.com, so every cell is
// attacker-controlled. Beyond quote escaping this must defend against CSV
// formula injection: a cell starting with = + - @ (in either width, or
// after a leading tab or line break) is evaluated as a live formula by Excel,
// Sheets, and Numbers, so a caption reading
// `=HYPERLINK("http://evil","click")` would execute on open. Prefixing a
// single quote makes spreadsheets treat it as literal text.

import { effectiveCategory } from './review.js';
import { describeEvent, isCurrent } from './analysis.js';
import { sourceOutcomes } from './provenance.js';
import { isSustained } from './measurement.js';
import type { DetectionLogEntry, InterventionLogEntry, ReelEvent } from './types.js';

const FORMULA_TRIGGER = /^[=+\-@＝＋－＠\t\r\n]/;

export function escapeCSV(value: unknown): string {
  let s = (value ?? '').toString();
  if (FORMULA_TRIGGER.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCSV(header: string[], rows: unknown[][]): string {
  const lines = rows.map((row) => row.map(escapeCSV).join(','));
  return [header.join(','), ...lines].join('\n');
}

/** Largest millisecond value the Date type can represent. */
const MAX_TIMESTAMP = 8.64e15;

/**
 * ISO timestamp, or empty for a value Date cannot represent.
 *
 * `new Date(NaN).toISOString()` throws, and export is the one path that must
 * not fail: it is how the user gets their data out. Without this a single
 * corrupted row would take the entire export down and return nothing at all,
 * which is far worse than one row with a blank timestamp.
 */
function isoOrEmpty(ms: number): string {
  return Number.isFinite(ms) && Math.abs(ms) <= MAX_TIMESTAMP ? new Date(ms).toISOString() : '';
}

// The first group describes the immutable decision. Analysis columns describe
// the saved interpretation, which a maintenance pass can replace.
function provenance(e: ReelEvent) {
  const a = e.audit;
  const r = e.mediaReport;
  const prior = e.priorAnalysis;
  const outcomes = sourceOutcomes(e);
  const attempted = (value?: string) => value ? ['read','empty','timeout','failed'].includes(value) : '';
  return {
    captureExtension: e.contentBuild?.split('/')[0], contentBuild: e.contentBuild,
    workerBuild: a?.worker, delivery: a?.delivery, analysisState: a?.state ?? 'legacy',
    analyzedAt: a ? isoOrEmpty(a.at) : '', captureClassifier: a?.classifier, captureTaxonomy: a?.taxonomy,
    captureCategory: a?.category, captureTopic: a?.topic, captureTone: a?.tone,
    captureScore: a?.score, captureStatus: a?.status, decisionReason: a?.reason,
    captionAvailable: a?.caption, captureCompleteness: a?.completeness, hashtagsAvailable: a?.tags,
    mediaState: a?.media, ocrAttempted: r ? attempted(r.ocr) : a ? false : '',
    ocrStatus: r?.ocr ?? a?.media, speechAttempted: r ? attempted(r.speech) : a ? false : '',
    speechStatus: r?.speech ?? a?.media,
    detectedLanguage: r?.detectedLanguage, decoderLanguage: r?.language,
    speechTask: r?.speechTask, speechRevision: a?.speechRevision,
    retainedChannels: r?.sources?.join(' '), semanticStatus: a?.semantic ?? r?.semantic,
    modelRevision: a?.revision, semanticInputLength: a?.candidates?.inputLength,
    topCandidates: a?.candidates ? JSON.stringify(a.candidates) : '',
    cacheClassifier: e.analysis?.classifierVersion, cacheTaxonomy: e.analysis?.taxonomyVersion,
    analysisOrigin: e.minimized ? 'minimal-snapshot' : !e.analysis ? 'not-stored' : e.mediaReport ? 'media-snapshot'
      : !isCurrent(e.analysis) ? 'outdated-snapshot' : e.reclassifiedAt ? 'reclassified'
      : a ? 'capture-cache' : 'legacy-cache',
    priorClassifier: prior?.classifier, priorTaxonomy: prior?.taxonomy,
    priorCategory: prior?.category, priorScore: prior?.score, priorTopic: prior?.topic, priorTone: prior?.tone,
    reclassifiedAt: e.reclassifiedAt ? isoOrEmpty(e.reclassifiedAt) : '',
    reviewed: !!e.review,
    captionOutcome: outcomes.caption, ocrOutcome: outcomes.ocr, speechOutcome: outcomes.speech,
    modelOutcome: outcomes.model, modelContributed: outcomes.modelContributed,
    queueMs: a?.queueMs, processMs: a?.processMs,
  };
}

const REEL_EVENT_HEADER = [
  'id',
  'reelShortcode',
  'sessionId',
  'startedAt',
  'endedAt',
  'watchDurationMs',
  'captionText',
  'hashtags',
  'audioName',
  'authorHandle',
  'category',
  'categoryConfidence',
  'subtags',
  'reviewTopic',
  'reviewTone',
  'predictedTopic',
  'predictedTone',
  'reviewVersion',
  'reviewedAt',
  'modelTopic',
  'modelTone',
  'classificationEngine',
  'classificationStatus',
  'reviewEngine',
  'reviewMethod',
  'topicAbstention',
  'toneAbstention',
  // Measurement context (see shared/measurement.ts). measurementVersion 1 rows
  // predate idle detection; sustained is derived, not observed attention.
  'measurementVersion',
  'sustainedExposure',
  'captionCompleteness',
  // Analysis (see shared/analysis.ts). Appended so existing column positions
  // do not move. analysisScore is a heuristic, not a calibrated probability.
  'analysisStatus',
  'analysisTopic',
  'analysisSecondaryTopics',
  'analysisTone',
  'analysisToneStatus',
  'analysisSources',
  'analysisScript',
  'analysisClassifierVersion',
  'analysisTaxonomyVersion',
  // 1.5: words shown in the video that the page exposed as text.
  'screenText',
  // 1.5: the person's own label where they gave one, else the stored one.
  'effectiveCategory',
  ...Object.keys(provenance({} as ReelEvent)),
];

/**
 * Reel history as CSV.
 *
 * Timestamps are emitted as ISO strings alongside nothing else — epoch ms in
 * a spreadsheet is unreadable, and the raw value is recoverable from the ISO
 * form if anyone needs it.
 */
export function reelEventsToCSV(events: ReelEvent[]): string {
  return [REEL_EVENT_HEADER.join(','), ...events.map(reelEventRow)].join('\n');
}

export function reelEventRow(e: ReelEvent): string {
  return [
    e.id,
    e.reelShortcode,
    e.sessionId,
    isoOrEmpty(e.startedAt),
    isoOrEmpty(e.endedAt),
    e.watchDurationMs,
    e.captionText ?? '',
    e.hashtags.join(' '),
    e.audioName ?? '',
    // Null for events recorded before authorHandle was captured, which is not
    // the same as a reel with no author — see ReelEvent.authorHandle.
    e.authorHandle ?? '',
    e.category ?? '',
    e.categoryConfidence ?? '',
    e.subtags.join(' '),
    e.review?.topic ?? '',
    e.review?.tone ?? '',
    e.review?.predictedTopic ?? '',
    e.review?.predictedTone ?? '',
    e.review?.version ?? '',
    e.review ? isoOrEmpty(e.review.reviewedAt) : '',
    e.classificationDetails?.topic ?? '',
    e.classificationDetails?.tone ?? '',
    e.classificationDetails?.engine ?? 'local-rules',
    e.classificationDetails?.status ?? '',
    e.review?.engine ?? '',
    e.review?.method ?? '',
    e.review?.topicAbstention ?? '',
    e.review?.toneAbstention ?? '',
    e.measurementVersion ?? 1,
    isSustained(e.watchDurationMs),
    e.captionCompleteness ?? 'unknown',
    ...analysisColumns(e),
    e.screenText ?? '',
    effectiveCategory(e) ?? '',
    ...Object.values(provenance(e)),
  ].map(escapeCSV).join(',');
}

/**
 * The stored analysis, never a fresh one.
 *
 * Reading an old record with the current word lists and exporting the answer
 * beside its capture time made one file look like two classifiers had run at
 * once. An outdated record is exported as it was saved, with the version that
 * made it; a record without an analysis leaves these columns empty.
 */
function analysisColumns(e: ReelEvent): (string | number)[] {
  if (!e.analysis) return Array(9).fill('');
  const a = isCurrent(e.analysis) ? describeEvent(e) : e.analysis;
  return [
    a.status,
    a.topic ?? '',
    a.secondaryTopics.join(' '),
    a.tone ?? '',
    a.toneStatus,
    a.sources.join(' '),
    a.inputs.script ?? '',
    a.classifierVersion,
    a.taxonomyVersion,
  ];
}

const DETECTION_LOG_HEADER = [
  'at',
  'lastAt',
  'occurrences',
  'sessionId',
  'detected',
  'trigger',
  'wouldHaveActed',
  'category',
  'share',
  'baselineShare',
  'ratio',
  'streak',
  'windowSample',
  'chargedSample',
  'baselineSample',
  'reason',
  'baselineShareLong',
  // Context, not inputs to the decision — carried so the question "should pace
  // or time of day trigger anything?" can be answered from a review rather
  // than from intuition.
  'pacePerSec',
  'hourOfDay',
  'pValue',
  'clustering',
];

/**
 * The detection log as CSV — the artifact for reviewing a week of log-only
 * output before letting anything act on it.
 *
 * Near-misses matter as much as hits, so `reason` is carried through: a week
 * of 'within-baseline' rows means the multiplier is too high, and a week of
 * 'insufficient-window-sample' means too little of the feed is readable for
 * the configured window size.
 */
export function detectionLogToCSV(entries: DetectionLogEntry[]): string {
  const rows = entries.map((e) => [
    isoOrEmpty(e.at),
    isoOrEmpty(e.lastAt ?? e.at),
    e.occurrences ?? 1,
    e.sessionId,
    e.detected,
    e.trigger ?? '',
    e.wouldHaveActed,
    e.category ?? '',
    e.share.toFixed(3),
    e.baselineShare.toFixed(3),
    Number.isFinite(e.ratio) ? e.ratio.toFixed(2) : 'inf',
    e.streak,
    e.windowSample,
    e.chargedSample ?? '',
    e.baselineSample,
    e.reason ?? '',
    e.baselineShareLong === undefined ? '' : e.baselineShareLong.toFixed(3),
    // Rows written before these were logged carry neither; an empty cell says
    // "not recorded", where 0 would read as "measured, and it was zero".
    e.pacePerSec === undefined ? '' : e.pacePerSec.toFixed(3),
    e.hourOfDay ?? '',
    // Absent before the significance gate existed (v1.2); null when untested.
    e.pValue === undefined || e.pValue === null ? '' : e.pValue.toPrecision(3),
    e.clustering === undefined || e.clustering === null ? '' : e.clustering.toFixed(2),
  ]);
  return toCSV(DETECTION_LOG_HEADER, rows);
}

const INTERVENTION_HEADER = [
  'at',
  'sessionId',
  'level',
  'category',
  'streak',
  'share',
  'ratio',
  'outcome',
  'respondedAt',
  'respondedAfterMs',
  'breakStartedAt',
  'breakEndedEarlyAt',
  'breakHeldMs',
  'deliveredAt',
  // Appended in 1.4: where it was delivered and how its delivery ended
  // (empty on rows saved before delivery states existed).
  'channel',
  'deliveryState',
  'deliveryReason',
  'mechanism',
];

/**
 * Interruptions and what the user did about them.
 *
 * `respondedAfterMs` is derived rather than stored: how long someone sat with
 * a prompt before answering is the part worth reading, and computing it here
 * keeps it consistent with whatever the two timestamps actually say.
 *
 * An outcome of `pending` is real data, not a missing value — it means the
 * prompt was decided on and never answered, which includes the case where it
 * was never delivered at all.
 */
export function interventionLogToCSV(entries: InterventionLogEntry[]): string {
  const rows = entries.map((e) => [
    isoOrEmpty(e.at),
    e.sessionId,
    e.level,
    e.category ?? '',
    e.repetition ? '' : e.streak,
    e.repetition ? '' : e.share.toFixed(3),
    e.repetition ? '' : Number.isFinite(e.ratio) ? e.ratio.toFixed(2) : 'inf',
    e.outcome,
    e.respondedAt === null ? '' : isoOrEmpty(e.respondedAt),
    e.respondedAt === null ? '' : e.respondedAt - e.at,
    e.breakStartedAt == null ? '' : isoOrEmpty(e.breakStartedAt),
    e.breakEndedEarlyAt == null ? '' : isoOrEmpty(e.breakEndedEarlyAt),
    // How long a break that was cut short actually lasted. Empty when no break
    // was taken, and empty when one was taken and never cut short — those are
    // different facts, and the two columns before this one separate them.
    e.breakStartedAt == null || e.breakEndedEarlyAt == null
      ? ''
      : e.breakEndedEarlyAt - e.breakStartedAt,
    e.deliveredAt == null ? '' : isoOrEmpty(e.deliveredAt),
    e.channel ?? '',
    e.deliveryState ?? '',
    e.deliveryReason ?? '',
    e.repetition ? 'repetition' : 'personalized',
  ]);
  return toCSV(INTERVENTION_HEADER, rows);
}
