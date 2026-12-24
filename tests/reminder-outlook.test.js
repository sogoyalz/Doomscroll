import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.ts';
import { LEXICON_VERSION } from '../src/shared/lexicon.ts';
import { detectPattern } from '../src/shared/patterns.ts';
import { evidenceDays } from '../src/shared/reminder-evidence.ts';
import { mayNeverStart, outlookAdvice, outlookProgress, outlookReason, reminderOutlook } from '../src/shared/reminder-outlook.ts';
import { localDateKey, startOfLocalDayBefore } from '../src/shared/time.ts';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.chrome ??= { storage: { local: { get: async () => ({}) }, onChanged: { addListener() {}, removeListener() {} } }, runtime: {} };
const { reminderNote } = await import('../src/popup/Popup.tsx');
const { whyNoReminder } = await import('../src/options/why.ts');
const { NotificationHealthPanel } = await import('../src/options/NotificationHealthPanel.tsx');
const { ReminderSetup } = await import('../src/options/ReminderSetup.tsx');

const NOW = new Date(2026, 11, 23, 15).getTime();
/** One stored day, `ago` days back: total views, and the reliable labels among them. */
const day = (ago, totalReels, counts, version = LEXICON_VERSION) => ({
  date: localDateKey(startOfLocalDayBefore(NOW, ago)), totalReels, totalMinutes: 10, avgReelsPerSec: 0, longestBingeMs: 0,
  categoryBreakdown: {}, ...(counts && { evidence: { version, counts } }),
});
const days = (from, to, ...rest) => Array.from({ length: to - from + 1 }, (_, i) => day(from + i, ...rest));
const state = (history) => reminderOutlook(history, NOW).state;

describe('whether the personalized reminder can start', () => {
  it('is learning on a new install and in the first week, whatever the labels', () => {
    expect(state([])).toBe('learning');
    expect(state([day(0, 60, { sad: 40 })])).toBe('learning');
    expect(state(days(1, 6, 60, { food: 3 }))).toBe('learning');
    expect(state(days(1, 6, 60, {}))).toBe('learning');
  });

  it('says so when daily use gives too few clear labels', () => {
    // The shape of a real history: 10 clear emotional labels in 14 full days.
    const history = [...days(1, 10, 60, { sad: 1, food: 4 }), ...days(11, 30, 60, { food: 4 })];
    expect(reminderOutlook(history, NOW)).toEqual({ state: 'unlikely', days: 14, sample: 10, activeDays: 14, viewed: 840 });
    expect(state(days(1, 14, 60, {}))).toBe('unlikely');
  });

  it('keeps waiting while the pace would get there', () => {
    expect(state(days(1, 8, 60, { sad: 2 }))).toBe('learning');
    expect(state(days(1, 8, 60, { sad: 1 }))).toBe('unlikely');
    // The same 12 labels are on the way after 8 days and too few after 14.
    expect(state([...days(1, 4, 60, { sad: 3 }), ...days(5, 8, 60, { food: 1 })])).toBe('learning');
    expect(state([...days(1, 4, 60, { sad: 3 }), ...days(5, 14, 60, { food: 1 })])).toBe('unlikely');
  });

  it('is not optimistic when plenty of labels fall on too few days', () => {
    const outlook = reminderOutlook([...days(1, 5, 60, { sad: 6 }), ...days(6, 14, 60, {})], NOW);
    expect(outlook).toMatchObject({ state: 'unlikely', days: 5, sample: 30 });
    expect(outlookReason(outlook)).toContain('They came on 5 days, and 7 are needed.');
  });

  it('tells an occasional viewer without asking for more viewing', () => {
    const outlook = reminderOutlook([day(2, 30, { sad: 4 }), day(9, 30, { sad: 2 }), day(20, 30, { sad: 2 })], NOW);
    expect(outlook).toMatchObject({ state: 'few-days', activeDays: 2 });
    expect(outlookReason(outlook)).toContain('no reason to watch more');
  });

  it('does not judge days that are still being re-read after an update', () => {
    const old = days(1, 14, 60, { sad: 9 }, LEXICON_VERSION - 1);
    expect(state(old)).toBe('learning');
    expect(state(days(1, 14, 60))).toBe('learning');
    // Oldest days are re-read first: half done is still too early to tell.
    expect(state([...days(1, 8, 60, { sad: 9 }, LEXICON_VERSION - 1), ...days(9, 14, 60, {})])).toBe('learning');
  });

  it('agrees with the detector about being ready', () => {
    const window = Array.from({ length: 30 }, () => ({ category: 'sad' }));
    for (const perDay of [1, 2, 3]) for (const count of [6, 7, 10, 14]) {
      const history = days(1, count, 60, { sad: perDay, food: 2 });
      const { reason } = detectPattern(window, evidenceDays(history), { windowSize: 30, dominantThreshold: 0.6, baselineMultiplier: 1.5, watchedCategories: ['sad'] }, NOW);
      const blocked = ['insufficient-history', 'insufficient-baseline-sample'].includes(reason);
      expect(state(history) === 'ready', `${perDay} a day, ${count} days`).toBe(!blocked);
    }
  });

  it('warns exactly when waiting is not the answer', () => {
    for (const value of ['ready', 'learning', 'unlikely', 'few-days']) {
      const outlook = { state: value, days: 7, sample: 10, activeDays: 9, viewed: 1 };
      expect(outlookReason(outlook) !== null).toBe(mayNeverStart(outlook));
    }
  });
});

describe('where it is said', () => {
  const unlikely = reminderOutlook([...days(1, 10, 60, { sad: 1 }), ...days(11, 14, 60, {})], NOW);
  const reason = outlookReason(unlikely);
  const settings = { ...DEFAULT_SETTINGS, trackingEnabled: true };

  it('popup: the reason, the limit to use instead, and no promise of waiting', () => {
    const note = reminderNote({ baselineReady: false, personalized: true, others: false, ...unlikely, reason });
    expect(note).toContain('may never start');
    expect(note).toContain('Of 840 Reel views in the last 14 days, 10 had a clear emotional tone. It needs 20.');
    expect(note).toContain(outlookAdvice(false));
    expect(reminderNote({ baselineReady: false, personalized: true, others: true, ...unlikely, reason, hasLimit: true })).toContain('Your time or Reel limit needs no history.');
    expect(reminderNote({ baselineReady: true, personalized: true, others: false, ...unlikely, reason })).not.toContain('never');
  });

  it('why no reminder: says it, and what a ready reminder still needs', () => {
    const ask = (change, state) =>
      whyNoReminder({ ...settings, interventionEnabled: true, ...change }, { baselineReady: false, canNotify: true, now: NOW, ...state }).find((line) => line.startsWith('Personalized:'));
    expect(ask({}, { reason })).toContain('may never start');
    expect(ask({}, { baselineReady: true })).toContain('needs 5 clearly emotional Reels among your latest 30.');
    expect(ask({}, { baselineReady: true, latest: { reason: 'insufficient-charged-sample', chargedSample: 2 } })).toContain('the last check found 2.');
    expect(ask({ watchedCategories: [] }, { baselineReady: true })).toContain('no kind of content is chosen');
  });

  it('full status: on is not the same as working', async () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(createElement(NotificationHealthPanel, { settings: { ...settings, interventionEnabled: true }, outlook: unlikely, latest: null, canNotify: true })));
    expect(host.textContent).toContain('On, but not working yet. This may never start for you. ' + reason);
    expect(host.textContent).not.toContain(outlookProgress(unlikely));
    await act(async () => root.unmount());
    host.remove();
  });

  it('setup: warns beside the switch only when it is known', () => {
    const show = (value) => renderToStaticMarkup(createElement(ReminderSetup, { settings, patch: async () => {}, requestNotifications: async () => true, onDone: async () => {}, reason: value }));
    expect(show(reason)).toContain('It needs 20.');
    expect(show(null)).not.toContain('class="setup-warning"');
  });
});

it('never counts past what is needed', () => {
  expect(outlookProgress({ days: 14, sample: 10 })).toContain('7 of 7 active days and 10 of 20');
});
