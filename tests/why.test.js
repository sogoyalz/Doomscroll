import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.ts';
import { ANALYSIS_STATUSES } from '../src/shared/analysis.ts';
import { whyNoLabel, whyNoReminder } from '../src/options/why.ts';

const now = Date.UTC(2026, 11, 23, 12);
const on = { ...DEFAULT_SETTINGS, trackingEnabled: true };
const budget = { limitMinutes: 5, spentMs: 120_000, targetMs: 300_000, lastEnd: now - 1000, reminderId: null, delivered: false };
const count = { limit: 25, since: 0, sessionId: 's', seen: 7, target: 25, lastEnd: now - 1000, reminderId: null, delivered: false };
const ask = (settings, state = {}) =>
  whyNoReminder({ ...on, ...settings }, { baselineReady: false, canNotify: true, now, ...state }).join('\n');

describe('why no reminder', () => {
  it('names the one thing that stops everything, and nothing else', () => {
    expect(ask({ trackingEnabled: false, timeReminderMinutes: 5 })).toMatch(/^Tracking is off.*$/);
    expect(ask({ timeReminderMinutes: 5, remindersPausedUntil: now + 60_000 })).toMatch(/^You paused reminders until .*$/);
    expect(ask({})).toMatch(/^No reminder is switched on\..*press Save\.$/);
  });
  it('says how much time has counted and what stops the clock', () => {
    const text = ask({ timeReminderMinutes: 5 }, { budget });
    expect(text).toContain('Time: 2m of 5m counted.');
    expect(text).toContain('90 seconds');
    expect(text).toContain(`After ${on.sessionGapThresholdMs / 60_000} minutes away it starts again from zero.`);
  });
  it('ignores a counter from another limit or an earlier session', () => {
    const old = now - on.sessionGapThresholdMs - 1;
    for (const stale of [{ ...budget, limitMinutes: 1 }, { ...budget, lastEnd: old, delivered: true }])
      expect(ask({ timeReminderMinutes: 5 }, { budget: stale })).toContain('Time: 0s of 5m counted.');
    for (const stale of [{ ...count, limit: 10 }, { ...count, sessionId: null }, { ...count, lastEnd: old, delivered: true }])
      expect(ask({ reelReminderCount: 25 }, { count: stale })).toContain('0 of 25 Reels counted.');
  });
  it('says when this session already had its reminder', () => {
    const minutes = on.sessionGapThresholdMs / 60_000;
    expect(ask({ timeReminderMinutes: 5 }, { budget: { ...budget, delivered: true } }))
      .toContain(`Time: this session’s reminder was already given. One appears per session; a new session starts after ${minutes} minutes`);
    expect(ask({ reelReminderCount: 25 }, { count: { ...count, delivered: true } })).toContain('Reel count: this session’s reminder was already given.');
    expect(ask({ reelReminderCount: 25 }, { count })).toContain('7 of 25 Reels counted.');
  });
  it('says where today stands, and when a daily reminder can come again', () => {
    const today = { used: 120_000, limit: 300_000, left: 180_000, reached: false, snoozeId: null, given: false };
    const say = (change) => ask({ dailyMinutes: 5 }, { daily: { time: { ...today, ...change } } });
    expect(say({})).toContain('Daily time: 2m of 5m used today, all sessions together. One reminder per day.');
    expect(say({ reached: true })).toContain('appears on the next Reel in front of you');
    expect(say({ reached: true, given: true })).toContain('It starts again at midnight.');
  });
  it('explains only the kinds that are on', () => {
    const time = ask({ timeReminderMinutes: 5 });
    for (const other of ['Reel count:', 'Repeated wording:', 'Personalized:', 'Delivery:']) expect(time).not.toContain(other);
    expect(ask({ repetitionEnabled: true })).toContain('five different Reels');
    expect(ask({ repetitionEnabled: true, collectionMode: 'minimal' })).toContain('not available with minimal collection');
    expect(ask({ interventionEnabled: true })).toContain('waiting for enough history');
    expect(ask({ interventionEnabled: true }, { baselineReady: true })).toContain('above your usual');
  });
  it('separates a hidden desktop notification from a missing permission', () => {
    expect(ask({ timeReminderMinutes: 5, reminderChannel: 'desktop' })).toContain('Do Not Disturb');
    expect(ask({ timeReminderMinutes: 5, reminderChannel: 'desktop' }, { canNotify: false })).toContain('no permission');
  });
});

describe('why no label', () => {
  const status = (values) => ({ ...Object.fromEntries(ANALYSIS_STATUSES.map((s) => [s, 0])), ...values });
  it('puts the most common reason first and skips empty ones', () => {
    expect(whyNoLabel({ total: 10, pending: 0, status: status({ classified: 4, 'low-confidence': 1, 'missing-metadata': 5 }) })).toEqual([
      '4 of 10 Reels got a label.',
      '5 had no caption, hashtags or sound name to read.',
      '1 had only a weak hint, so no label was given.',
    ]);
  });
  it('has words for every status', () => {
    const lines = whyNoLabel({ total: 8, pending: 3, status: status(Object.fromEntries(ANALYSIS_STATUSES.map((s) => [s, 1]))) });
    expect(lines).toHaveLength(ANALYSIS_STATUSES.length + 1);
    expect(lines.join(' ')).not.toContain('undefined');
    expect(lines.at(-1)).toContain('3 older Reels');
  });
  it('does not claim an empty history is a problem', () => {
    expect(whyNoLabel({ total: 0, pending: 0, status: status({}) })).toEqual(['No Reels have been saved yet.']);
    expect(whyNoLabel({ total: 0, pending: 2, status: status({}) })).toEqual(['2 older Reels are still being re-read after an update.']);
  });
});
