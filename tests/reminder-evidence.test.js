import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeDB, getDailyAggregates, getSessionStreak, putDailyAggregate, putReelEvents } from '../src/background/db.ts';
import { recomputeDay } from '../src/background/aggregator.ts';
import { runDetection } from '../src/background/detect.ts';
import { aggregateDay } from '../src/shared/aggregation.ts';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.ts';
import { levelFor } from '../src/shared/intervene.ts';
import { LEXICON_VERSION } from '../src/shared/lexicon.ts';
import { baselineStatus } from '../src/shared/patterns.ts';
import { asEvidence, evidenceCategory, evidenceCounts, evidenceDays } from '../src/shared/reminder-evidence.ts';
import { localDateKey, startOfLocalDayBefore } from '../src/shared/time.ts';

globalThis.chrome = { storage: { local: { async get() { return {}; }, async set() {} } } };

const NOW = new Date(2026, 7, 20, 15).getTime();
const review = (over) => ({ topic: null, tone: null, predictedTopic: null, predictedTone: null, version: 1, reviewedAt: 1, ...over });
let n = 0;
function view(category, over = {}) {
  const startedAt = over.startedAt ?? NOW - 3_600_000 + n * 10_000;
  return {
    id: `v${n++}`, reelShortcode: `code${n}`, sessionId: 's1', startedAt, endedAt: startedAt + 5000,
    watchDurationMs: 5000, captionText: 'x', hashtags: [], audioName: null, authorHandle: null, subtags: [],
    category, categoryConfidence: category ? 0.9 : null, captionCompleteness: 'complete',
    analysis: {
      classifierVersion: LEXICON_VERSION, status: 'classified', sources: ['caption'], inputs: { caption: 'complete' },
    },
    ...over,
  };
}
const weak = (category, over) => view(category, { categoryConfidence: 0.33, ...over });

async function seedDays(counts, { version = LEXICON_VERSION, raw = counts, days = 7 } = {}) {
  for (let i = 1; i <= days; i++) {
    await putDailyAggregate({
      date: localDateKey(startOfLocalDayBefore(NOW, i)),
      totalReels: Object.values(raw).reduce((a, b) => a + b, 0),
      totalMinutes: 5, avgReelsPerSec: 0.2, longestBingeMs: 0, categoryBreakdown: raw,
      evidence: version === null ? undefined : { version, counts },
    });
  }
}
const check = () => runDetection('s1', DEFAULT_SETTINGS, NOW, false);

beforeEach(async () => {
  n = 0;
  await closeDB();
  await new Promise((resolve) => {
    const r = indexedDB.deleteDatabase('doomscroll');
    r.onsuccess = r.onerror = r.onblocked = () => resolve();
  });
});

describe('which labels count as reminder evidence', () => {
  it('needs a strong, complete, current label with one tone', () => {
    const row = view('sad');
    expect(evidenceCategory(row)).toBe('sad');
    for (const change of [
      { categoryConfidence: 0.59 },
      { categoryConfidence: null },
      { captionCompleteness: 'truncated' },
      { classificationDetails: { tone: 'joyful' } },
      { classificationDetails: { status: 'fallback' } },
      { audit: { state: 'partial' } },
      { analysis: { ...row.analysis, inputs: { caption: 'truncated' } } },
      { analysis: { ...row.analysis, sources: ['screen'] } },
      { analysis: { ...row.analysis, sources: ['audio', 'emoji'] } },
      { analysis: { ...row.analysis, status: 'low-confidence' } },
      { analysis: { ...row.analysis, classifierVersion: LEXICON_VERSION - 1 } },
    ]) {
      expect(evidenceCategory({ ...row, ...change }), JSON.stringify(change)).toBeNull();
    }
    expect(evidenceCategory(view(null))).toBeNull();
    // The bar is the same for topics (see docs/reminder-reliability.md).
    expect(evidenceCategory(view('food'))).toBe('food');
    expect(evidenceCategory(weak('food'))).toBeNull();
  });

  it('takes the person’s own label over a weak, stale or wrong automatic one', () => {
    const stale = weak('comedy', { captionCompleteness: 'truncated' });
    expect(evidenceCategory({ ...stale, review: review({ tone: 'sad', topic: 'music' }) })).toBe('sad');
    expect(evidenceCategory({ ...view('sad'), review: review({ topic: 'music', toneAbstention: 'other' }) })).toBe('music');
    expect(evidenceCategory({ ...view('sad'), review: review({ topicAbstention: 'other', toneAbstention: 'other' }) })).toBe('neutral');
  });

  it('does not count a tone the person was unsure about', () => {
    expect(evidenceCategory({ ...view('sad'), review: review({ topic: 'music', toneAbstention: 'unsure' }) })).toBeNull();
    expect(evidenceCategory({ ...view('sad'), review: review({ topicAbstention: 'unsure', toneAbstention: 'unsure' }) })).toBeNull();
  });

  it('leaves the stored views themselves unchanged', () => {
    const rows = [weak('sad'), view('sad')];
    expect(asEvidence(rows).map((r) => r.category)).toEqual([null, 'sad']);
    expect(rows.map((r) => r.category)).toEqual(['sad', 'sad']);
  });
});

describe('daily evidence totals', () => {
  it('sit beside the displayed totals, which still count every label', () => {
    const day = aggregateDay('2026-08-20', [view('sad'), weak('sad'), view('food'), view(null)]);
    expect(day.categoryBreakdown).toEqual({ sad: 2, food: 1, unclassified: 1 });
    expect(day.evidence).toEqual({ version: LEXICON_VERSION, counts: { sad: 1, food: 1 } });
  });

  it('skip days with no reliable labels, no counts, or counts from other word lists', () => {
    const base = { date: '2026-08-10', totalReels: 50, categoryBreakdown: { sad: 50 } };
    expect(evidenceDays([base])).toEqual([]);
    expect(evidenceDays([{ ...base, evidence: { version: LEXICON_VERSION - 1, counts: { sad: 50 } } }])).toEqual([]);
    expect(evidenceDays([{ ...base, evidence: evidenceCounts([weak('sad')]) }])).toEqual([]);
    expect(evidenceDays([{ ...base, evidence: { version: LEXICON_VERSION, counts: { sad: 4 } } }])[0])
      .toMatchObject({ totalReels: 4, categoryBreakdown: { sad: 4 } });
  });

  it('decide readiness, so progress never promises more than the detector will accept', () => {
    const days = Array.from({ length: 7 }, (_, i) => ({
      date: localDateKey(startOfLocalDayBefore(NOW, i + 1)), totalReels: 50, categoryBreakdown: { sad: 50 },
      evidence: { version: LEXICON_VERSION, counts: { sad: 2 } },
    }));
    expect(baselineStatus(evidenceDays(days), NOW)).toMatchObject({ days: 7, sample: 14, ready: false });
  });
});

describe('pattern detection with uncertain labels', () => {
  it('one uncertain view among reliable ones no longer cancels the pattern', async () => {
    await seedDays({ joyful: 40, sad: 8 });
    await putReelEvents([...Array.from({ length: 10 }, () => view('sad')), weak('sad'), ...Array.from({ length: 3 }, () => view('sad'))]);
    const found = await check();
    expect(found).toMatchObject({ detected: true, category: 'sad', windowCount: 13, streak: 13 });
  });

  it('works at the minimum: five reliable views and one uncertain one', async () => {
    await seedDays({ joyful: 40, sad: 2, food: 200 });
    await putReelEvents([
      ...Array.from({ length: 3 }, () => view('food')),
      view('sad'), view('sad'), weak('sad'), view('sad'), view('sad'), view('sad'),
    ]);
    const found = await check();
    expect(found).toMatchObject({ detected: true, windowCount: 5, chargedSample: 5, windowSample: 8 });
    expect(levelFor(found.streak, found.windowCount, DEFAULT_SETTINGS.interventionLevels, found.recentCount)).toBe('notify');
  });

  it('uncertain views alone never trigger, and the log says why', async () => {
    await seedDays({ joyful: 40, sad: 8 });
    await putReelEvents(Array.from({ length: 20 }, () => weak('sad')));
    expect(await check()).toMatchObject({ detected: false, windowSample: 0, reason: 'unreliable-evidence' });
  });

  it('uncertain views do not top up a sample that is too small', async () => {
    await seedDays({ joyful: 40, sad: 2, food: 200 });
    await putReelEvents([
      ...Array.from({ length: 6 }, () => view('food')),
      ...Array.from({ length: 4 }, () => view('sad')),
      ...Array.from({ length: 6 }, () => weak('sad')),
    ]);
    expect(await check()).toMatchObject({ detected: false, chargedSample: 4, reason: 'unreliable-evidence' });
  });

  it('too few Reels is still reported as too few Reels', async () => {
    await seedDays({ joyful: 40, sad: 8 });
    await putReelEvents([view('sad'), weak('sad')]);
    expect((await check()).reason).toBe('insufficient-window-sample');
  });

  it('compares the window with history filtered the same way', async () => {
    // Unfiltered history says sad is rare; the reliable part says it is usual.
    await seedDays({ joyful: 5, sad: 45 }, { raw: { joyful: 900, sad: 50 } });
    await putReelEvents(Array.from({ length: 12 }, () => view('sad')));
    const found = await check();
    expect(found).toMatchObject({ detected: false, reason: 'within-baseline' });
    expect(found.baselineShare).toBeCloseTo(0.9);
  });

  it.each([['missing', null], ['from other word lists', LEXICON_VERSION - 1]])('waits when evidence totals are %s', async (_, version) => {
    await seedDays({ joyful: 40, sad: 8 }, { version });
    await putReelEvents(Array.from({ length: 12 }, () => view('sad')));
    expect((await check()).reason).toBe('insufficient-history');
  });

  it('a correction can remove a pattern, or complete one', async () => {
    await seedDays({ joyful: 40, sad: 8 });
    const rows = Array.from({ length: 12 }, () => view('sad'));
    await putReelEvents(rows);
    expect((await check()).detected).toBe(true);
    await putReelEvents(rows.map((r) => ({ ...r, review: review({ topic: 'music', toneAbstention: 'other' }) })));
    expect((await check()).detected).toBe(false);
    await putReelEvents(rows.map((r) => ({ ...r, categoryConfidence: 0.3, review: review({ tone: 'sad', topicAbstention: 'unsure' }) })));
    expect(await check()).toMatchObject({ detected: true, windowCount: 12 });
  });

  it('counts each view once, however often its day is rebuilt', async () => {
    const start = startOfLocalDayBefore(NOW, 1) + 3_600_000;
    const row = view('sad', { startedAt: start });
    const day = localDateKey(start);
    await putReelEvents([row]);
    await recomputeDay(day);
    await putReelEvents([{ ...row, review: review({ tone: 'angry' }) }]);
    await recomputeDay(day);
    await recomputeDay(day);
    expect((await getDailyAggregates(day, day))[0].evidence.counts).toEqual({ angry: 1 });
  });

  it('a long streak skips uncertain views and stops at a reliable different one', async () => {
    await putReelEvents([
      view('sad'), view('joyful'), ...Array.from({ length: 20 }, () => view('sad')),
      weak('joyful'), weak('sad'), ...Array.from({ length: 15 }, () => view('sad')),
    ]);
    expect(await getSessionStreak('s1', 'sad', evidenceCategory)).toBe(35);
    await seedDays({ joyful: 40, sad: 8 });
    expect((await check()).streak).toBe(35);
  });
});

describe('going back to a Reel', () => {
  const topics = (count) => Array.from({ length: count }, () => view('comedy'));
  // Two sad Reels, watched again and again: the person scrolled back, the feed did not serve more.
  const backAndForth = (times) => Array.from({ length: times }, (_, i) => view('sad', { reelShortcode: `SadReel0${i % 2}` }));

  it('does not look like a feed that serves more of the same', async () => {
    await seedDays({ comedy: 20, sad: 2, joyful: 8 });
    await putReelEvents([...topics(8), ...backAndForth(10)]);
    const again = await check();
    expect(again).toMatchObject({ detected: false, windowSample: 10, chargedSample: 2, reason: 'insufficient-charged-sample' });
  });

  it('ten different sad Reels still do', async () => {
    await seedDays({ comedy: 20, sad: 2, joyful: 8 });
    await putReelEvents([...topics(8), ...Array.from({ length: 10 }, () => view('sad'))]);
    expect(await check()).toMatchObject({ detected: true, category: 'sad', chargedSample: 10, streak: 10 });
  });

  it('counts once in the day too, and again in another session', () => {
    const rows = [...backAndForth(6), view('sad', { reelShortcode: 'SadReel00', sessionId: 's2' })];
    expect(evidenceCounts(rows).counts).toEqual({ sad: 3 });
    // The totals people see still count every view.
    expect(aggregateDay(localDateKey(NOW), rows)).toMatchObject({ totalReels: 7, categoryBreakdown: { sad: 7 } });
  });

  it('keeps the first view that could be read, wherever the list starts', () => {
    const rows = [weak('sad', { reelShortcode: 'SadReel00' }), view('sad', { reelShortcode: 'SadReel00' }), view('sad', { reelShortcode: 'SadReel00' })];
    expect(asEvidence(rows).map((r) => r.category)).toEqual([null, 'sad', null]);
    expect(asEvidence([...rows].reverse()).map((r) => r.category)).toEqual([null, 'sad', null]);
  });

  it('a correction on one view speaks for the Reel', () => {
    const corrected = (over) => [
      view('sad', { reelShortcode: 'SadReel00' }),
      view('sad', { reelShortcode: 'SadReel00', review: review(over) }),
      view('sad', { reelShortcode: 'SadReel00' }),
    ];
    expect(asEvidence(corrected({ topic: 'comedy' })).map((r) => r.category)).toEqual([null, 'comedy', null]);
    expect(asEvidence(corrected({ toneAbstention: 'unsure' })).map((r) => r.category)).toEqual([null, null, null]);
  });

  it('Reels without a sure identity, and text-free ones, are handled', () => {
    const unknown = Array.from({ length: 3 }, () => view('sad', { reelShortcode: 'someone|clip.mp4' }));
    expect(evidenceCounts(unknown).counts).toEqual({ sad: 3 });
    const pseudonym = `p:${'a'.repeat(22)}`;
    expect(evidenceCounts([1, 2, 3].map(() => view('sad', { reelShortcode: pseudonym, minimized: true }))).counts).toEqual({ sad: 1 });
  });

  it('a run longer than the window counts Reels, not views', async () => {
    await seedDays({ comedy: 20, sad: 2, joyful: 8 });
    // 40 views, 30 in the window, of 20 Reels seen twice each.
    await putReelEvents(Array.from({ length: 40 }, (_, i) => view('sad', { reelShortcode: `SadReel${String(i >> 1).padStart(2, '0')}` })));
    expect((await check()).streak).toBe(20);
  });
});
