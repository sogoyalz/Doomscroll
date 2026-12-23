// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildId, sourceId } from '../scripts/lib/build-id.mjs';
import { parseCSV } from '../scripts/lib/sheet.mjs';
import { analyze } from '../src/shared/analysis.ts';
import { reelEventsToCSV } from '../src/shared/csv.ts';
import { LEXICON_VERSION } from '../src/shared/lexicon.ts';
import { isNewReelEvent } from '../src/shared/pending-views.ts';
import { failureOf, PIPELINE_HEALTH_KEY, readPipelineHealth, recordPipeline } from '../src/shared/pipeline-health.ts';
import { sourceOutcomes } from '../src/shared/provenance.ts';
import { validateReview } from '../src/shared/review.ts';
import { BUILD } from '../src/shared/runtime.ts';

const event = (over = {}) => ({
  id: 'a', reelShortcode: 'CODE12345', sessionId: 's', startedAt: 1_700_000_000_000, endedAt: 1_700_000_005_000,
  watchDurationMs: 5000, captionText: 'chess opening tips', hashtags: [], audioName: null, authorHandle: null,
  category: 'neutral', categoryConfidence: 0.5, subtags: [], ...over,
});
const old = (version) => ({ ...analyze(event()), classifierVersion: version, topic: null, status: 'no-recognized-topic' });
function exported(...events) {
  const [header, ...rows] = parseCSV(reelEventsToCSV(events));
  return rows.map((row) => Object.fromEntries(header.map((key, i) => [key, row[i]])));
}

describe('build ID', () => {
  it('names the source, so two edits of one version cannot pass as the same build', () => {
    expect(BUILD).toMatch(/^\d+\.\d+\.\d+\/(rules|model)\/capture-2\/[0-9a-f]{12}$/);
    expect(BUILD).toBe(buildId(BUILD.split('/')[0], BUILD.includes('/model/')));
    // The queue accepts what the page stamps, and still reads older stamps.
    const queued = { ...event(), contentBuild: BUILD };
    delete queued.category; delete queued.categoryConfidence; delete queued.subtags;
    expect(isNewReelEvent(queued)).toBe(true);
    expect(isNewReelEvent({ ...queued, contentBuild: '1.9.2/rules/capture-2' })).toBe(true);
    expect(isNewReelEvent({ ...queued, contentBuild: BUILD + '/x' })).toBe(false);
  });

  it('is repeatable and changes with any source file', () => {
    const root = mkdtempSync(join(tmpdir(), 'build-id-'));
    try {
      for (const f of ['manifest.json', 'package-lock.json', 'vite.config.ts', 'scripts/model-assets.json', 'scripts/whisper-assets.json'])
        cpSync(f, join(root, f), { recursive: true });
      mkdirSync(join(root, 'src/deep'), { recursive: true });
      writeFileSync(join(root, 'src/deep/a.ts'), 'one');
      const first = sourceId(root);
      expect(sourceId(root)).toBe(first);
      writeFileSync(join(root, 'src/deep/a.ts'), 'two');
      expect(sourceId(root)).not.toBe(first);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('export provenance', () => {
  it('exports v20, v21 and current records with their own versions and never recomputes', () => {
    const rows = exported(
      event({ analysis: old(20) }),
      event({ analysis: old(21), reclassifiedAt: 1_700_000_100_000, priorAnalysis: { classifier: 20, category: 'comedy', score: 0.4 } }),
      event({ analysis: analyze(event()) }),
      event(),
      event({ minimized: true, captionText: null }),
    );
    expect(rows.map((r) => r.analysisClassifierVersion)).toEqual(['20', '21', String(LEXICON_VERSION), '', '']);
    expect(rows.map((r) => r.analysisOrigin)).toEqual(
      ['outdated-snapshot', 'outdated-snapshot', 'legacy-cache', 'not-stored', 'minimal-snapshot']);
    expect(rows[1]).toMatchObject({
      startedAt: '2023-11-14T22:13:20.000Z', reclassifiedAt: '2023-11-14T22:15:00.000Z',
      priorClassifier: '20', priorCategory: 'comedy', captureClassifier: '', analyzedAt: '',
    });
    expect(rows[3]).toMatchObject({ analysisStatus: '', analysisTopic: '', captureClassifier: '', queueMs: '', modelContributed: '' });
  });

  it('keeps the version that made a saved prediction when it is reviewed later', () => {
    const saved = { topic: 'music', tone: null, engine: 'x', status: 'classified' };
    const answer = { topic: 'food', tone: null };
    expect(validateReview(event({ classificationDetails: saved, analysis: old(20) }), answer).version).toBe(20);
    expect(validateReview(event({ classificationDetails: saved }), answer).version).toBeUndefined();
    expect(validateReview(event({ audit: { classifier: 21, topic: null, tone: null } }), answer).version).toBe(21);
    expect(validateReview(event(), answer).version).toBe(LEXICON_VERSION);
  });
});

describe('source outcomes', () => {
  const audit = (over) => ({ media: 'off', semantic: 'off', completeness: 'complete', topic: null, tone: null, ...over });

  it.each([
    ['off', 'not-opted-in'], ['no-sample', 'unavailable'], ['queue-full', 'not-attempted'], ['queue-timeout', 'timed-out'], ['short-view', 'not-attempted'], ['waited', 'not-attempted'],
    ['not-needed', 'not-attempted'], ['backed-off', 'not-attempted'], ['cancelled', 'not-attempted'],
    ['lost-on-recovery', 'not-attempted'], ['stale-build', 'superseded'], ['invalid', 'failed'], ['something-new', 'unknown'],
  ])('reads media state %s as %s', (media, outcome) => {
    expect(sourceOutcomes({ audit: audit({ media }) })).toMatchObject({ ocr: outcome, speech: outcome });
  });

  it.each([
    ['read', 'usable'], ['empty', 'low-quality'], ['silent', 'unavailable'], ['short', 'incomplete'],
    ['unsupported-language', 'unsupported-language'], ['timeout', 'timed-out'], ['failed', 'failed'],
  ])('reads a speech result of %s as %s', (speech, outcome) => {
    expect(sourceOutcomes({ audit: audit({ media: 'sampled' }), mediaReport: { ocr: 'read', speech } }))
      .toMatchObject({ ocr: 'usable', speech: outcome });
  });

  it('says unknown for records that never stored it', () => {
    expect(sourceOutcomes({})).toEqual({ caption: 'unknown', ocr: 'unknown', speech: 'unknown', model: 'unknown', modelContributed: null });
  });

  it('separates a model that ran from one that changed the result', () => {
    const ran = audit({ semantic: 'ran', topic: 'travel' });
    const details = (topic, engine = 'deberta-nli-q8-v1') => ({ topic, tone: null, engine, status: 'classified' });
    expect(sourceOutcomes({ audit: ran, classificationDetails: details('travel') })).toMatchObject({ model: 'usable', modelContributed: true });
    expect(sourceOutcomes({ audit: ran, classificationDetails: details('music') }).modelContributed).toBe(false);
    expect(sourceOutcomes({ audit: ran, classificationDetails: details(null) }).modelContributed).toBe(false);
    expect(sourceOutcomes({ audit: audit({ semantic: 'timeout', topic: 'travel' }), classificationDetails: details('travel', 'local-rules') }))
      .toMatchObject({ model: 'timed-out', modelContributed: false });
    // A label left over from an earlier model pass is not this run's doing,
    // and agreeing on "no topic" is not a contribution.
    expect(sourceOutcomes({ audit: audit({ semantic: 'timeout', topic: 'travel' }), classificationDetails: details('travel') }).modelContributed).toBe(false);
    expect(sourceOutcomes({ audit: audit({ semantic: 'ran' }), classificationDetails: details(null) }).modelContributed).toBe(false);
  });
});

describe('pipeline health', () => {
  let store;
  beforeEach(() => {
    store = {};
    globalThis.chrome = { storage: { local: {
      async get(key) { return { [key]: store[key] }; },
      async set(values) { Object.assign(store, values); },
    } } };
  });
  const sample = (over) => recordPipeline({ queueMs: 0, processMs: 0, failure: null, now: 5, ...over });

  it('averages waits, keeps the worst and the last failure, and stores nothing else', async () => {
    await sample({ queueMs: 1000, processMs: 200 });
    await sample({ queueMs: 3000, processMs: 400, failure: 'media-timeout', now: 9 });
    await sample({ queueMs: 2000, processMs: 300 });
    expect(await readPipelineHealth()).toEqual({
      samples: 3, queueMs: 2000, processMs: 300, slowestQueueMs: 3000, lastFailure: { category: 'media-timeout', at: 9 },
    });
    expect(Object.keys(store[PIPELINE_HEALTH_KEY]).sort()).toEqual(['lastFailure', 'processMs', 'queueMs', 'samples', 'slowestQueueMs']);
  });

  it('ignores damaged storage and unknown failure names', async () => {
    store[PIPELINE_HEALTH_KEY] = { samples: 'x', queueMs: -4, lastFailure: { category: 'private caption text', at: 1 } };
    expect(await readPipelineHealth()).toEqual({ samples: 0, queueMs: 0, processMs: 0, slowestQueueMs: 0, lastFailure: null });
  });

  it('names the most specific failure', () => {
    const at = (media, semantic, ocr, speech) => failureOf({ media, semantic }, ocr && { ocr, speech });
    expect(at('off', 'off')).toBeNull();
    expect(at('sampled', 'ran', 'read', 'empty')).toBeNull();
    expect(at('sampled', 'timeout', 'read', 'timeout')).toBe('media-timeout');
    expect(at('sampled', 'ran', 'failed', 'read')).toBe('media-failed');
    expect(at('off', 'timeout')).toBe('model-timeout');
    expect(at('off', 'fallback')).toBe('model-failed');
    expect(at('queue-full', 'ran')).toBe('queue-full');
    expect(at('stale-build', 'off')).toBe('stale-build');
  });
});
