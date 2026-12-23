// How long views wait for processing, and what last went wrong.
//
// One small local record: counts, durations and a failure category. No view
// IDs, text, creators or links, and nothing is ever sent anywhere.

export const PIPELINE_HEALTH_KEY = 'doomscroll:pipelineHealth';

/** Weight of the newest view once this many have been seen. */
const SAMPLE_SIZE = 50;

export const FAILURE_LABELS = {
  'queue-timeout': 'A view waited too long, so optional analysis was skipped',
  'queue-full': 'Too many views at once, so image and sound were skipped',
  waited: 'A view waited too long, so image and sound were skipped',
  'backed-off': 'Reading image and sound failed twice in a row, so it is paused for ten minutes',
  'media-timeout': 'Reading image or sound took too long',
  'media-failed': 'Reading image or sound failed',
  'model-timeout': 'The experimental model took too long',
  'model-failed': 'The experimental model could not be used',
  'stale-build': 'A view came from an older version of the extension',
} as const;
export type FailureCategory = keyof typeof FAILURE_LABELS;

export interface PipelineHealth {
  samples: number;
  /** Rolling averages over about the last 50 views, in milliseconds. */
  queueMs: number;
  processMs: number;
  slowestQueueMs: number;
  lastFailure: { category: FailureCategory; at: number } | null;
}

const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);

export async function readPipelineHealth(): Promise<PipelineHealth> {
  let stored: Partial<PipelineHealth> = {};
  try {
    const data = (await chrome.storage.local.get(PIPELINE_HEALTH_KEY))[PIPELINE_HEALTH_KEY];
    if (data && typeof data === 'object') stored = data;
  } catch {
    // Unreadable is the same as empty: this record only informs.
  }
  const failure = stored.lastFailure;
  return {
    samples: finite(stored.samples),
    queueMs: finite(stored.queueMs),
    processMs: finite(stored.processMs),
    slowestQueueMs: finite(stored.slowestQueueMs),
    lastFailure: failure && Object.hasOwn(FAILURE_LABELS, failure.category) && finite(failure.at)
      ? { category: failure.category, at: failure.at } : null,
  };
}

/** The most specific failure a saved view's audit describes, if any. */
export function failureOf(audit: { media: string; semantic: string }, report?: { ocr: string; speech: string }): FailureCategory | null {
  if (audit.media === 'stale-build' || audit.media === 'queue-timeout' || audit.media === 'queue-full' ||
      audit.media === 'waited' || audit.media === 'backed-off') return audit.media;
  const channels = [report?.ocr, report?.speech];
  if (channels.includes('timeout')) return 'media-timeout';
  if (audit.media === 'invalid' || channels.includes('failed')) return 'media-failed';
  if (audit.semantic === 'timeout') return 'model-timeout';
  return audit.semantic === 'fallback' ? 'model-failed' : null;
}

/** Call under the history queue, so two views cannot overwrite each other. */
export async function recordPipeline(sample: { queueMs: number; processMs: number; failure: FailureCategory | null; now: number }): Promise<void> {
  const current = await readPipelineHealth();
  const samples = Math.min(SAMPLE_SIZE, current.samples + 1);
  const blend = (average: number, value: number) => average + (finite(value) - average) / samples;
  try {
    await chrome.storage.local.set({
      [PIPELINE_HEALTH_KEY]: {
        samples,
        queueMs: blend(current.queueMs, sample.queueMs),
        processMs: blend(current.processMs, sample.processMs),
        slowestQueueMs: Math.max(current.slowestQueueMs, finite(sample.queueMs)),
        lastFailure: sample.failure ? { category: sample.failure, at: sample.now } : current.lastFailure,
      } satisfies PipelineHealth,
    });
  } catch {
    // Diagnostics must never stop a view from being recorded.
  }
}
