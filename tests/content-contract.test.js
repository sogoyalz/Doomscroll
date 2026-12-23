// @vitest-environment node
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { analyze, minimalAnalysis } from '../src/shared/analysis.ts';
import { closeDB, getDB } from '../src/background/db.ts';
import * as C from '../src/shared/content-contract.ts';
import { evidenceCategory } from '../src/shared/reminder-evidence.ts';
import { CHARGED_CATEGORIES, TOPIC_CATEGORIES } from '../src/shared/taxonomy.ts';

const cases = JSON.parse(readFileSync('tests/fixtures/content/contract-v3.json', 'utf8'));
const guideline = JSON.parse(readFileSync('research/annotation/labels.json', 'utf8'));
const event = (change = {}) => ({
  id: 'e', reelShortcode: 'R', sessionId: 's', startedAt: 1, endedAt: 2, watchDurationMs: 1, captionText: null, hashtags: [],
  audioName: null, authorHandle: null, category: null, categoryConfidence: null, subtags: [], ...change,
});
const read = (change) => C.effective(C.fromEvent(event(change)));
const caption = (captionText, change = {}) => read({ captionText, captionCompleteness: 'complete', ...change });

describe('the lists', () => {
  it('are the ones annotators use', () => {
    expect([...C.TOPIC_IDS].sort()).toEqual([...guideline.topic].sort());
    expect([...C.TONES]).toEqual(guideline.tone);
    // Annotators may answer "unknown"; here that is a reason, not a label.
    expect([...C.FORMATS]).toEqual(guideline.format.filter((f) => f !== 'unknown'));
    expect([...C.LANGUAGES]).toEqual(guideline.language);
    expect(C.CONTRACT_LABELS).toBe(guideline.guidelineVersion);
  });
  it('put each topic in one group and name it', () => {
    expect(Object.values(C.TOPIC_GROUPS).flat()).toHaveLength(new Set(C.TOPIC_IDS).size);
    expect(Object.keys(C.TOPIC_NAMES).sort()).toEqual([...C.TOPIC_IDS].sort());
  });
  it('translate every old label to a listed one', () => {
    expect(Object.keys(C.LEGACY_TOPICS).sort()).toEqual([...TOPIC_CATEGORIES].sort());
    expect(Object.keys(C.LEGACY_TONES).sort()).toEqual([...CHARGED_CATEGORIES].sort());
    for (const { group, topic } of Object.values(C.LEGACY_TOPICS)) {
      expect(C.TOPIC_GROUPS).toHaveProperty(group);
      if (topic) expect(C.groupOf(topic)).toBe(group);
    }
  });
});

describe('old records', () => {
  it.each(cases)('$name', ({ event: stored, expected }) => {
    const before = structuredClone(stored);
    const labels = C.effective(C.fromEvent(stored));
    expect(labels).toMatchObject(expected);
    expect(C.labelProblems(labels)).toEqual([]);
    expect(stored).toEqual(before);
  });

  it('never gain a format, a calibrated score or an unsupported language', () => {
    for (const text of ['Easy pasta recipe', 'यह बहुत अच्छा खाना है', 'yaar kya scene hai bhai', 'receta de pasta muy fácil']) {
      const labels = caption(text);
      expect(labels.format).toEqual({ status: 'unknown', reason: 'not-measured' });
      expect(JSON.stringify(labels)).not.toContain('"calibrated":true');
    }
    // Spanish in Latin letters is not reported as English.
    expect(caption('receta de pasta muy fácil').language.status).toBe('unknown');
    expect(caption('yaar kya scene hai bhai').language).toMatchObject({ language: 'hi-latn' });
  });

  it('keep each reason for having no topic apart, and none becomes neutral', () => {
    const base = analyze({ captionText: 'x', hashtags: [], audioName: null });
    const reason = (status) => C.fromEvent(event(), { ...base, status, topic: null, tone: null, toneStatus: 'unknown' }).automatic;
    const seen = ['no-recognized-topic', 'low-confidence', 'ambiguous', 'incomplete-caption', 'missing-metadata', 'unsupported-language', 'not-analyzed']
      .map((status) => {
        expect(reason(status).tone.status).toBe('unknown');
        return reason(status).topic.reason;
      });
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('give the score only to the label it belonged to', () => {
    const base = analyze({ captionText: 'x', hashtags: [], audioName: null });
    const both = C.fromEvent(event(), { ...base, status: 'classified', topic: 'music', tone: 'sad', toneStatus: 'detected', score: 0.8 }).automatic;
    expect(both.tone.score).toBe(0.8);
    expect(both.topic.score).toBeNull();
  });

  it('say why the tone of a cut-off caption is unknown', () => {
    const base = analyze({ captionText: 'x', hashtags: [], audioName: null });
    const tone = (completeness) => C.fromEvent(event(), {
      ...base, status: 'classified', topic: 'food', tone: null, toneStatus: 'unknown', inputs: { ...base.inputs, caption: completeness },
    }).automatic.tone;
    expect(tone('truncated')).toEqual({ status: 'unknown', reason: 'incomplete-text' });
    expect(tone('complete')).toEqual({ status: 'unknown', reason: 'weak-evidence' });
  });

  it('claim no engine or version the record does not hold', () => {
    expect(C.fromEvent(cases[4].event).provenance).toMatchObject({ engine: null, classifierVersion: null, taxonomyVersion: null, captureBuild: null });
    expect(C.fromEvent(event({ contentBuild: 'b' })).provenance.captureBuild).toBe('b');
  });

  it('do not reveal language from a minimal view', () => {
    const analysis = minimalAnalysis(analyze({ captionText: 'yaar kya scene hai bhai', hashtags: [], audioName: null }));
    expect(read({ minimized: true, analysis }).language.status).toBe('unknown');
  });

  it('survive labels this version has never heard of', () => {
    const labels = read({ minimized: true, category: 'constructor', categoryConfidence: 0.9 });
    expect(labels.topic).toEqual({ status: 'unknown', reason: 'not-recognized' });
    expect(C.labelProblems(labels)).toEqual([]);
  });
});

describe('corrections', () => {
  const review = (change) => ({ topic: null, tone: null, predictedTopic: null, predictedTone: null, reviewedAt: 1, ...change });
  it('replace the automatic answer without erasing it', () => {
    const record = C.fromEvent(event({ captionText: 'pasta recipe', hashtags: ['food'], review: review({ topic: 'travel', tone: 'sad' }) }));
    expect(record.automatic.topic).toMatchObject({ topic: 'food' });
    expect(C.effective(record).topic).toMatchObject({ topic: 'travel', score: null });
    expect(C.effective(record).tone).toMatchObject({ tone: 'sad' });
  });
  it('separate "none" from "unsure"', () => {
    expect(read({ review: review({}) })).toMatchObject({ topic: { reason: 'no-clear-subject' }, tone: { tone: 'none-evident' } });
    expect(read({ review: review({ topicAbstention: 'unsure', toneAbstention: 'unsure' }) }))
      .toMatchObject({ topic: { reason: 'person-unsure' }, tone: { reason: 'person-unsure' } });
  });
});

describe('the reminder detector', () => {
  it('would see the same tone it sees today, for every tone and either source', () => {
    for (const tone of CHARGED_CATEGORIES) {
      const automatic = event({ category: tone, categoryConfidence: 0.9, minimized: true });
      const corrected = event({ review: { topic: null, tone, predictedTopic: null, predictedTone: null, reviewedAt: 1 } });
      for (const row of [automatic, corrected]) {
        expect(evidenceCategory(row)).toBe(tone);
        expect(C.detectorTone(C.fromEvent(row))).toBe(tone);
      }
    }
  });
  it('gets nothing from a missing, neutral or untranslatable tone', () => {
    const record = C.fromEvent(event());
    const withTone = (tone) => ({ ...record, provenance: { ...record.provenance, original: null }, automatic: { ...record.automatic, tone: { status: 'known', tone, score: 0.9, calibrated: false } } });
    expect(C.detectorTone(record)).toBeNull();
    for (const tone of ['none-evident', 'humorous', 'other', 'uplifting']) expect(C.detectorTone(withTone(tone))).toBeNull();
    expect(C.detectorTone(withTone('sad'))).toBe('sad');
  });
});

describe('records made elsewhere', () => {
  const good = () => ({
    topic: { status: 'known', group: 'living', topic: 'food', secondary: ['travel'], score: 0.5, calibrated: false },
    tone: { status: 'unknown', reason: 'weak-evidence' }, format: { status: 'known', format: 'vlog', score: null, calibrated: false },
    language: { status: 'known', language: 'mixed', score: null, calibrated: false },
  });
  it('pass when they follow the contract', () => expect(C.labelProblems(good())).toEqual([]));
  it.each([
    ['a stranger', (l) => { l.topic.topic = 'cooking'; }, 'topic: not a listed label'],
    ['the wrong group', (l) => { l.topic.group = 'people'; }, 'not in that group'],
    ['an inherited name as group', (l) => { l.topic.group = 'toString'; }, 'not a listed group'],
    ['a repeated topic', (l) => { l.topic.secondary = ['food']; }, 'secondary topics'],
    ['a score above 1', (l) => { l.format.score = 1.2; }, 'format: score'],
    ['no calibration statement', (l) => { delete l.format.calibrated; }, 'calibrated'],
    ['neutral as a reason', (l) => { l.tone.reason = 'neutral'; }, 'listed reason'],
    ['an answer beside unknown', (l) => { l.tone.tone = 'sad'; }, 'cannot carry an answer'],
    ['a missing axis', (l) => { delete l.language; }, 'language: missing'],
    ['a mood of the viewer', (l) => { l.viewerMood = 'sad'; }, 'unexpected fields'],
  ])('are refused with %s', (_, change, problem) => {
    const labels = good();
    change(labels);
    expect(C.labelProblems(labels).join()).toContain(problem);
  });
  it('are refused when they are not objects', () => expect(C.labelProblems(null)).toHaveLength(1));
});

describe('stored history', () => {
  afterEach(async () => {
    await closeDB();
    await new Promise((done) => { indexedDB.deleteDatabase('doomscroll').onsuccess = done; });
  });
  it('is byte for byte the same after being read, closed and reopened', async () => {
    const rows = cases.map((c) => c.event);
    let db = await getDB();
    const version = db.version;
    for (const row of rows) await db.put('reelEvents', row);
    const first = (await db.getAll('reelEvents')).map((row) => C.fromEvent(row));
    await closeDB();
    db = await getDB();
    const again = await db.getAll('reelEvents');
    expect(db.version).toBe(version);
    expect(again).toEqual(rows);
    expect(again.map((row) => C.fromEvent(row))).toEqual(first);
    expect(again.reduce((sum, row) => sum + row.watchDurationMs, 0)).toBe(rows.reduce((sum, row) => sum + row.watchDurationMs, 0));
  });
});
