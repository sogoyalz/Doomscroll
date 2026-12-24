import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  closeDB,
  getAllReelEvents,
  getDailyAggregates,
  recordReelView,
  putDailyAggregate,
} from '../src/background/db.ts';
import {
  reclassifyAll,
  reclassifyIfLexiconChanged,
  RECLASSIFY_CHUNK,
  RECLASSIFY_PROGRESS_KEY,
} from '../src/background/reclassify.ts';
import { putReelEvents, getReelEventsPage } from '../src/background/db.ts';
import { DIRTY_DAYS_KEY, markDayDirty } from '../src/background/aggregator.ts';
import { createSerialQueue } from '../src/shared/serial.ts';
import { classifyReel } from '../src/background/classify.ts';
import { LEXICON_VERSION } from '../src/shared/lexicon.ts';
import { UNCLASSIFIED } from '../src/shared/aggregation.ts';

let store = {};

globalThis.chrome = {
  storage: {
    local: {
      async get(key) {
        if (key == null) return { ...store };
        const keys = [key].flat();
        return Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, store[k]]));
      },
      async set(entries) {
        Object.assign(store, entries);
      },
      async remove(keys) {
        for (const k of [keys].flat()) delete store[k];
      },
    },
  },
};

let nextId = 0;

function makeEvent({ captionText = null, hashtags = [], audioName = null, startedAt } = {}) {
  const at = startedAt ?? new Date(2026, 7, 7, 12, 0, 0).getTime();
  return {
    id: `e${nextId++}`,
    reelShortcode: 'abc',
    sessionId: 's1',
    startedAt: at,
    endedAt: at + 5000,
    watchDurationMs: 5000,
    captionText,
    hashtags,
    audioName,
  };
}

beforeEach(async () => {
  store = {};
  nextId = 0;
  await closeDB();
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase('doomscroll');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
});

describe('classification on the write path', () => {
  it('stores the category alongside the event', async () => {
    const event = makeEvent({ captionText: 'crying again, so lonely', hashtags: ['sad'] });
    await recordReelView(event, await classifyReel(event));

    const [stored] = await getAllReelEvents();
    expect(stored.category).toBe('sad');
    expect(stored.categoryConfidence).toBeGreaterThan(0);
    expect(stored.subtags.length).toBeGreaterThan(0);
  });

  it('stores a reel with no text as unclassified, not neutral', async () => {
    const event = makeEvent();
    await recordReelView(event, await classifyReel(event));

    const [stored] = await getAllReelEvents();
    expect(stored.category).toBeNull();
    expect(stored.categoryConfidence).toBeNull();
  });

  it('keeps the inputs needed to re-score later', async () => {
    // Discarding these would make the lexicon un-tunable without a data wipe.
    const event = makeEvent({ captionText: 'hello', hashtags: ['fyp'], audioName: 'A · B' });
    await recordReelView(event, await classifyReel(event));

    const [stored] = await getAllReelEvents();
    expect(stored.captionText).toBe('hello');
    expect(stored.hashtags).toEqual(['fyp']);
    expect(stored.audioName).toBe('A · B');
  });
});

describe('reclassifyAll', () => {
  it('re-labels events stored without a category', async () => {
    // Simulates history written before classification existed.
    await recordReelView(makeEvent({ captionText: 'my anxiety is spiraling' }), null);
    expect((await getAllReelEvents())[0].category).toBeNull();

    expect(await reclassifyAll()).toBe(1);
    expect((await getAllReelEvents())[0].category).toBe('anxious');
  });

  it('reports zero when nothing changes', async () => {
    const event = makeEvent({ captionText: 'my anxiety is spiraling' });
    await recordReelView(event, await classifyReel(event));

    expect(await reclassifyAll()).toBe(0);
  });

  // Dashboards read the stored analysis instead of re-scoring every reel
  // (re-scoring on read took 9 s at 50k reels in Chromium). Rows saved before
  // analyses were stored, or under an older lexicon, gain a current one here.
  it('adds a current analysis without counting it as a label change', async () => {
    const event = makeEvent({ captionText: 'my anxiety is spiraling' });
    await recordReelView(event, await classifyReel(event));
    const [before] = await getAllReelEvents();
    expect(before.analysis).toBeUndefined();

    expect(await reclassifyAll()).toBe(0);
    const [after] = await getAllReelEvents();
    expect(after.analysis).toMatchObject({
      status: 'classified', tone: 'anxious', classifierVersion: LEXICON_VERSION,
    });
    expect(after.category).toBe(before.category);
  });

  it('replaces an analysis made by an older lexicon and leaves minimal rows alone', async () => {
    const stale = { ...makeEvent({ captionText: 'my anxiety is spiraling' }) };
    await recordReelView(stale, await classifyReel(stale));
    const [saved] = await getAllReelEvents();
    const minimalAnalysis = {
      status: 'classified', topic: null, secondaryTopics: [], tone: 'sad', toneStatus: 'detected',
      score: 0.5, sources: ['caption'], inputs: { caption: 'complete', hashtags: 0, audio: false, emojiOnly: false },
      engine: 'local-rules', classifierVersion: LEXICON_VERSION - 1, taxonomyVersion: 1,
    };
    const minimized = { ...makeEvent({}), id: 'min', minimized: true, category: 'sad', categoryConfidence: 0.5, subtags: [], analysis: minimalAnalysis };
    await putReelEvents([{ ...saved, analysis: { ...minimalAnalysis, classifierVersion: LEXICON_VERSION - 1 } }, minimized]);

    await reclassifyAll();
    const rows = Object.fromEntries((await getAllReelEvents()).map((e) => [e.id, e]));
    expect(rows[saved.id].analysis.classifierVersion).toBe(LEXICON_VERSION);
    expect(rows[saved.id].analysis.tone).toBe('anxious');
    expect(rows.min.analysis).toEqual(minimalAnalysis);
  });

  it('rebuilds daily aggregates so the breakdown is not left stale', async () => {
    await recordReelView(makeEvent({ captionText: 'crying again tonight' }), null);
    await reclassifyAll();

    const [aggregate] = await getDailyAggregates('2026-08-07', '2026-08-07');
    expect(aggregate.categoryBreakdown).toEqual({ sad: 1 });
    expect(aggregate.categoryBreakdown[UNCLASSIFIED]).toBeUndefined();
  });

  it('is a no-op with no history', async () => {
    expect(await reclassifyAll()).toBe(0);
  });

  it('leaves genuinely unclassifiable reels unclassified', async () => {
    await recordReelView(makeEvent(), null);
    await reclassifyAll();
    expect((await getAllReelEvents())[0].category).toBeNull();
  });
});

describe('reclassifyIfLexiconChanged', () => {
  it('runs when no version has been recorded yet', async () => {
    await recordReelView(makeEvent({ captionText: 'so much anxiety' }), null);

    expect(await reclassifyIfLexiconChanged()).toBe(1);
    expect(store['doomscroll:lexiconVersionWithEvidence']).toBe(LEXICON_VERSION);
  });

  it('skips when the stored version already matches', async () => {
    store['doomscroll:lexiconVersionWithEvidence'] = LEXICON_VERSION;
    await recordReelView(makeEvent({ captionText: 'so much anxiety' }), null);

    // Left unclassified precisely because the pass was skipped.
    expect(await reclassifyIfLexiconChanged()).toBe(0);
    expect((await getAllReelEvents())[0].category).toBeNull();
  });

  it('runs again once the version moves on', async () => {
    store['doomscroll:lexiconVersionWithEvidence'] = LEXICON_VERSION - 1;
    await recordReelView(makeEvent({ captionText: 'so much anxiety' }), null);

    expect(await reclassifyIfLexiconChanged()).toBe(1);
    expect((await getAllReelEvents())[0].category).toBe('anxious');
  });
});

it('keeps stored model predictions and reviews during a rules lexicon refresh', async () => {
  const event = makeEvent({ captionText: 'guitar cover' });
  const classification = {
    category: 'music',
    confidence: 0.9,
    subtags: [],
    details: { topic: 'music', tone: null, engine: 'deberta-nli-q8-v1', status: 'classified' },
  };
  await recordReelView(event, classification);
  await reclassifyAll('local-rules');
  // Kept exactly, plus the raw model confidences recorded on first rewrite.
  expect((await getAllReelEvents())[0].classificationDetails).toEqual({
    ...classification.details,
    topicConfidence: 0.9,
    toneConfidence: 0,
  });
  expect(await reclassifyAll('local-ml')).toBe(0);
});

it('re-combines a saved model prediction with the current word lists without inference', async () => {
  const event = makeEvent({ captionText: 'Drafting a cold email to ask about lab hours … more' });
  const details = {
    topic: 'tech',
    tone: null,
    engine: 'deberta-nli-q8-v1',
    status: 'classified',
  };
  await recordReelView(event, { category: 'tech', confidence: 0.7, subtags: [], details });
  expect(await reclassifyIfLexiconChanged('local-ml')).toBe(1);
  const [stored] = await getAllReelEvents();
  expect(stored.category).toBe('learning');
  // The model's own reading is kept for the review screen (with its raw
  // confidences recorded, for rows saved before they were stored).
  expect(stored.classificationDetails).toEqual({ ...details, topicConfidence: 0.7, toneConfidence: 0 });
});

it('repairs stale summaries when the raw labels were already committed', async () => {
  const event = makeEvent({ captionText: 'crying again tonight' });
  await recordReelView(event, await classifyReel(event));
  await putDailyAggregate({ date: '2026-08-07', totalReels: 1, categoryBreakdown: { neutral: 1 } });
  store['doomscroll:lexiconVersion'] = LEXICON_VERSION;
  expect(await reclassifyIfLexiconChanged()).toBe(0);
  const [day] = await getDailyAggregates('2026-08-07', '2026-08-07');
  expect(day.categoryBreakdown).toEqual({ sad: 1 });
  expect(store['doomscroll:lexiconVersionWithEvidence']).toBe(LEXICON_VERSION);
});

describe('minimal-mode history (regression found in self-review)', () => {
  it('keeps the category of a minimized view when the lexicon changes', async () => {
    const t = Date.UTC(2026, 7, 7, 12);
    await recordReelView(
      {
        ...makeEvent({ startedAt: t }),
        reelShortcode: 'p:AAAAAAAAAAAAAAAAAAAAAA',
        category: 'sad',
        categoryConfidence: 0.67,
        subtags: [],
        minimized: true,
      },
      { category: 'sad', confidence: 0.67, subtags: [] },
    );
    await reclassifyAll();
    const stored = (await getAllReelEvents()).find((e) => e.reelShortcode.startsWith('p:'));
    expect(stored.category).toBe('sad');
    expect(stored.captionText).toBeNull();
  });
});

describe('incremental pass (does not block new views)', () => {
  const DAY = new Date(2026, 7, 7, 9).getTime();

  async function seedStale(count) {
    // Stored before the lexicon learned "anxiety": unclassified, needs a relabel.
    const events = Array.from({ length: count }, (_, i) => ({
      ...makeEvent({ captionText: 'so much anxiety', startedAt: DAY + i * 1000 }),
      category: null,
      categoryConfidence: null,
      subtags: [],
    }));
    await putReelEvents(events);
    store['doomscroll:lexiconVersionWithEvidence'] = LEXICON_VERSION - 1;
    return events;
  }

  it('pages through history in start order without repeats or gaps, ties included', async () => {
    const t = DAY;
    await putReelEvents(['b', 'a', 'c'].map((id) => ({ ...makeEvent({ startedAt: t }), id })));
    await putReelEvents([{ ...makeEvent({ startedAt: t + 1 }), id: 'd' }]);
    const first = await getReelEventsPage(null, 2);
    const rest = await getReelEventsPage({ startedAt: first[1].startedAt, id: first[1].id }, 10);
    expect([...first, ...rest].map((e) => e.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  // Exercise the same real DB and queue across four pages without making
  // success depend on classifying 607 rows within the test runner deadline.
  const pageSize = 10;
  it('lets a view queued during the pass run between chunks, not after the whole pass', async () => {
    await seedStale(pageSize * 3 + 7);
    const serial = createSerialQueue();
    const order = [];
    let steps = 0;
    let viewQueued;
    const runner = (step) =>
      serial(async () => {
        const result = await step();
        order.push(`step${++steps}`);
        if (steps === 1) {
          // A live view arrives while the pass is mid-way.
          viewQueued = serial(async () => {
            const view = { ...makeEvent({ captionText: 'crying again tonight', startedAt: DAY + 999_999 }) };
            await recordReelView(view, await classifyReel(view));
            await markDayDirty(view.startedAt);
            order.push('view');
          });
        }
        return result;
      });

    const changed = await reclassifyIfLexiconChanged('local-rules', runner, pageSize);
    await viewQueued;

    expect(steps).toBe(4);
    expect(order.indexOf('view')).toBeGreaterThan(order.indexOf('step1'));
    expect(order.indexOf('view')).toBeLessThan(order.indexOf('step4'));
    expect(changed).toBe(pageSize * 3 + 7);
  });

  it('builds summaries from the store, so a view saved mid-pass is counted', async () => {
    const seeded = await seedStale(pageSize + 5);
    const serial = createSerialQueue();
    let steps = 0;
    const runner = (step) =>
      serial(async () => {
        const result = await step();
        if (++steps === 1) {
          const view = makeEvent({ captionText: 'crying again tonight', startedAt: DAY + 500 });
          await recordReelView(view, await classifyReel(view));
          await markDayDirty(view.startedAt);
        }
        return result;
      });
    await reclassifyIfLexiconChanged('local-rules', runner, pageSize);

    const [day] = await getDailyAggregates('2026-08-07', '2026-08-07');
    expect(day.totalReels).toBe(seeded.length + 1);
    expect(day.categoryBreakdown).toEqual({ anxious: seeded.length, sad: 1 });
  });

  it('resumes from its saved position after the worker stops mid-pass', async () => {
    const total = RECLASSIFY_CHUNK * 2 + 3;
    await seedStale(total);
    let steps = 0;
    const dies = (step) => {
      if (++steps === 2) return Promise.reject(new Error('worker terminated'));
      return step();
    };
    await expect(reclassifyIfLexiconChanged('local-rules', dies)).rejects.toThrow();
    expect(store[RECLASSIFY_PROGRESS_KEY].after).not.toBeNull();
    expect(store['doomscroll:lexiconVersionWithEvidence']).toBe(LEXICON_VERSION - 1);

    // The second run only has the remaining events left to change.
    expect(await reclassifyIfLexiconChanged()).toBe(total - RECLASSIFY_CHUNK);
    expect((await getAllReelEvents()).every((e) => e.category === 'anxious')).toBe(true);
    expect(store['doomscroll:lexiconVersionWithEvidence']).toBe(LEXICON_VERSION);
    expect(store[RECLASSIFY_PROGRESS_KEY]).toBeUndefined();
  });

  it('leaves an unfinished day marked if the worker stops, and clears it when done', async () => {
    await seedStale(pageSize * 2 + 3);
    let steps = 0;
    const dies = (step) => (++steps === 2 ? Promise.reject(new Error('worker terminated')) : step());
    await expect(reclassifyIfLexiconChanged('local-rules', dies, pageSize)).rejects.toThrow();
    // Nothing else remembers that this day's summary no longer matches its rows.
    expect(store[DIRTY_DAYS_KEY]).toEqual(['2026-08-07']);

    await reclassifyIfLexiconChanged('local-rules', undefined, pageSize);
    expect(store[DIRTY_DAYS_KEY]).toEqual([]);
    const [day] = await getDailyAggregates('2026-08-07', '2026-08-07');
    expect(day.categoryBreakdown).toEqual({ anxious: pageSize * 2 + 3 });
  });

  it('ignores saved progress from an older lexicon version', async () => {
    await seedStale(5);
    store[RECLASSIFY_PROGRESS_KEY] = { version: LEXICON_VERSION - 1, after: { startedAt: DAY + 10_000_000, id: 'zzz' } };
    expect(await reclassifyIfLexiconChanged()).toBe(5);
  });

  it('runs one pass per worker even when startup and install both ask', async () => {
    await seedStale(RECLASSIFY_CHUNK + 1);
    const [a, b] = await Promise.all([reclassifyIfLexiconChanged(), reclassifyIfLexiconChanged()]);
    expect(a).toBe(RECLASSIFY_CHUNK + 1);
    expect(b).toBe(a);
  });
});

describe('model-build labels on truncated captions (review finding)', () => {
  const details = { topic: null, tone: 'sad', toneConfidence: 0.95, engine: 'deberta-nli-q8-v1', status: 'classified' };

  it('discounts a model label once, at save and on every re-label alike', async () => {
    const { combineForInput } = await import('../src/shared/model-labels.ts');
    const saved = combineForInput(null, { category: 'sad', confidence: 0.95, subtags: [], details }, { captionCompleteness: 'truncated' });
    expect(saved.confidence).toBeCloseTo(0.95 * 0.75);

    const event = { ...makeEvent({ captionText: 'watch till the end' }), captionCompleteness: 'truncated' };
    await recordReelView(event, saved);
    await reclassifyAll();
    await reclassifyAll();
    const [stored] = await getAllReelEvents();
    expect(stored.category).toBe('sad');
    expect(stored.categoryConfidence).toBeCloseTo(0.95 * 0.75); // not compounded, not lost
  });

  it('leaves a complete caption at the model confidence', async () => {
    const { combineForInput } = await import('../src/shared/model-labels.ts');
    const result = combineForInput(null, { category: 'sad', confidence: 0.95, subtags: [], details }, { captionCompleteness: 'complete' });
    expect(result.confidence).toBeCloseTo(0.95);
  });

  it('calls a truncated caption the model could only call neutral unknown, as the rules path does', async () => {
    const { combineForInput } = await import('../src/shared/model-labels.ts');
    const neutral = { topic: null, tone: null, engine: 'deberta-nli-q8-v1', status: 'classified' };
    expect(combineForInput(null, { category: 'neutral', confidence: 0.5, subtags: [], details: neutral }, { captionCompleteness: 'truncated' })).toBeNull();

    const event = { ...makeEvent({ captionText: 'watch till the end' }), captionCompleteness: 'truncated' };
    await recordReelView(event, { category: 'neutral', confidence: 0.5, subtags: [], details: neutral });
    expect(await reclassifyAll()).toBe(1);
    expect((await getAllReelEvents())[0].category).toBeNull();
  });
});

it('rebuilds each chunk under the session gap in force at that step (review finding)', async () => {
  const DAY = new Date(2026, 7, 7, 9).getTime();
  // Two bursts 5 minutes apart: one binge under a 10-minute gap, two under 2.
  const events = [];
  for (let i = 0; i < RECLASSIFY_CHUNK + 3; i++) {
    const at = DAY + i * 1000 + (i > RECLASSIFY_CHUNK / 2 ? 5 * 60_000 : 0);
    events.push({ ...makeEvent({ captionText: 'so much anxiety', startedAt: at }), category: null, categoryConfidence: null, subtags: [] });
  }
  await putReelEvents(events);
  store['doomscroll:lexiconVersionWithEvidence'] = LEXICON_VERSION - 1;
  store['doomscroll:settings'] = { sessionGapThresholdMs: 10 * 60_000 };
  let steps = 0;
  const runner = async (step) => {
    // The user shortens the gap between the first and second step.
    if (++steps === 2) store['doomscroll:settings'] = { sessionGapThresholdMs: 2 * 60_000 };
    return step();
  };
  await reclassifyIfLexiconChanged('local-rules', runner);
  const [day] = await getDailyAggregates('2026-08-07', '2026-08-07');
  expect(day.longestBingeMs).toBeLessThan(5 * 60_000); // rebuilt under the 2-minute gap
});

it('discounts an early model row once, however many re-labels follow (re-review finding)', async () => {
  // Saved before toneConfidence/topicConfidence were stored.
  const legacy = { topic: null, tone: 'sad', engine: 'deberta-nli-q8-v1', status: 'classified' };
  const event = { ...makeEvent({ captionText: 'watch till the end' }), captionCompleteness: 'truncated' };
  await recordReelView(event, { category: 'sad', confidence: 0.95, subtags: [], details: legacy });
  for (let pass = 0; pass < 3; pass++) await reclassifyAll();
  const [stored] = await getAllReelEvents();
  expect(stored.category).toBe('sad');
  expect(stored.categoryConfidence).toBeCloseTo(0.95 * 0.75);
  expect(stored.classificationDetails.toneConfidence).toBeCloseTo(0.95);
});

it('exports ten old captures as version 20, not a 9:1 split, and preserves the prior snapshot across maintenance', async () => {
  const { analyze } = await import('../src/shared/analysis.ts');
  const { reelEventsToCSV } = await import('../src/shared/csv.ts');
  const { parseCSV } = await import('../scripts/lib/sheet.mjs');
  const rows = Array.from({length:10}, (_,i) => {
    const e = makeEvent({captionText:'chess'});
    return {...e, category:'neutral',categoryConfidence:0,subtags:[],
      ...(i<9 && {mediaReport:{ocr:'empty',speech:'silent'}}),
      analysis:{...analyze(e),classifierVersion:20,topic:null,status:'no-recognized-topic'}};
  });
  await putReelEvents(rows);
  const columns = () => getAllReelEvents().then(events => {
    const [h,...data]=parseCSV(reelEventsToCSV(events));
    return data.map(r=>Object.fromEntries(h.map((key,i)=>[key,r[i]])));
  });
  const before=await columns();
  // The export used to re-read the tenth row with the current word lists.
  expect(before.filter(r=>r.analysisClassifierVersion==='20')).toHaveLength(10);
  expect(before.find(r=>r.analysisOrigin==='outdated-snapshot')).toMatchObject({
    cacheClassifier:'20',captureClassifier:'',analysisClassifierVersion:'20',analysisStatus:'no-recognized-topic'});
  await reclassifyAll();
  await reclassifyAll();
  const after=await columns();
  expect(after.filter(r=>r.analysisOrigin==='media-snapshot')).toHaveLength(9);
  expect(after.find(r=>r.analysisOrigin==='reclassified')).toMatchObject({
    priorClassifier:'20',priorCategory:'neutral',captureClassifier:'',cacheClassifier:String(LEXICON_VERSION)});
});

it('preserves a capture audit from a different model revision through maintenance', async()=>{
  const audit={classifier:20,worker:'1.9.0/model/capture-1',revision:'prior-revision',topic:'food',tone:null,category:'food',score:.94};
  const original={...makeEvent({captionText:'cricket match'}),category:'food',categoryConfidence:.94,subtags:[],
    audit,classificationDetails:{engine:'older-model',status:'classified',topic:'food',tone:null}};
  await putReelEvents([original]);
  await reclassifyAll();
  const [saved]=await getAllReelEvents();
  expect(saved.audit).toEqual(audit);
  expect(saved.classificationDetails).toEqual(original.classificationDetails);
  expect(saved.priorAnalysis.category).toBe('food');
});
