// What became of each source of evidence for one view, in one vocabulary.
//
// The stored records use their own words for this (a queue state, a
// recognizer result, a model status). This maps them for exports and
// diagnostics without changing what is stored. A record that does not say is
// reported as unknown, never as a guess.

import { MODEL_VERSION } from './model-labels.js';
import type { ReelEvent } from './types.js';

export type SourceOutcome =
  | 'usable'
  | 'not-opted-in'
  | 'not-attempted'
  | 'unavailable'
  | 'incomplete'
  | 'unsupported-language'
  | 'low-quality'
  | 'timed-out'
  | 'superseded'
  | 'failed'
  | 'unknown';

const MEDIA_STATE: Record<string, SourceOutcome> = {
  off: 'not-opted-in',
  'no-sample': 'unavailable',
  'queue-full': 'not-attempted',
  'short-view': 'not-attempted',
  waited: 'not-attempted',
  'not-needed': 'not-attempted',
  'backed-off': 'not-attempted',
  cancelled: 'not-attempted',
  pending: 'not-attempted',
  'queue-timeout': 'timed-out',
  'lost-on-recovery': 'not-attempted',
  'stale-build': 'superseded',
  invalid: 'failed',
};
const RECOGNITION: Record<string, SourceOutcome> = {
  read: 'usable',
  empty: 'low-quality',
  silent: 'unavailable',
  short: 'incomplete',
  unavailable: 'unavailable',
  'unsupported-language': 'unsupported-language',
  timeout: 'timed-out',
  failed: 'failed',
};
const SEMANTIC: Record<string, SourceOutcome> = {
  off: 'not-opted-in',
  ran: 'usable',
  'no-text': 'unavailable',
  timeout: 'timed-out',
  // Covers both unsupported text and a failed run; the record does not say which.
  fallback: 'failed',
};

type Row = Pick<ReelEvent, 'audit' | 'mediaReport' | 'captionCompleteness' | 'classificationDetails'>;

function recognised(row: Row, channel: 'ocr' | 'speech'): SourceOutcome {
  const result = row.mediaReport?.[channel];
  if (result) return RECOGNITION[result] ?? 'unknown';
  return (row.audit && MEDIA_STATE[row.audit.media]) ?? 'unknown';
}

export function sourceOutcomes(row: Row) {
  const caption = row.audit?.completeness ?? row.captionCompleteness;
  const semantic = row.audit?.semantic ?? row.mediaReport?.semantic;
  const details = row.classificationDetails;
  const ran = semantic === 'ran';
  return {
    caption: (caption === 'complete' ? 'usable' : caption === 'truncated' ? 'incomplete'
      : caption === 'missing' ? 'unavailable' : 'unknown') as SourceOutcome,
    ocr: recognised(row, 'ocr'),
    speech: recognised(row, 'speech'),
    model: (semantic ? SEMANTIC[semantic] : undefined) ?? ('unknown' as SourceOutcome),
    /**
     * Whether a label the model accepted is part of the saved result. A model
     * can run and still change nothing. Null when nothing was recorded.
     */
    modelContributed: !row.audit ? null
      : ran && details?.engine === MODEL_VERSION &&
        ((details.topic !== null && details.topic === row.audit.topic) ||
          (details.tone !== null && details.tone === row.audit.tone)),
  };
}
