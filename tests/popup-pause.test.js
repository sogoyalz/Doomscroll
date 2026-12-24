import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('chrome', { runtime: { sendMessage: vi.fn() }, storage: { local: { get: vi.fn() } } });
const { dailyText, describePause, reminderNote, timeLeft } = await import('../src/popup/Popup.tsx');

describe('describePause', () => {
  it('names a rest-of-day pause in words and an hour pause by its end time', () => {
    const now = new Date(2026, 11, 14, 21, 10).getTime();
    expect(describePause(new Date(2026, 11, 15, 0, 0).getTime(), now)).toBe('Paused for the rest of today.');
    expect(describePause(now + 3_600_000, now)).toMatch(/^Paused until .*10:10.*\.$/);
  });
});

describe('reminderNote', () => {
  const off = { personalized: false, others: false, days: 2, sample: 4 };
  it('never says reminders are off while one of them is on', () => {
    expect(reminderNote({ ...off, baselineReady: true })).toMatch(/^Automatic reminders are off/);
    expect(reminderNote({ ...off, baselineReady: true, others: true })).toBe('Personalized reminders are off. Other reminders work independently.');
    expect(reminderNote({ ...off, baselineReady: true, personalized: true, others: true })).toMatch(/^Automatic reminders are on/);
  });
  it('names every reminder that needs no history', () => {
    expect(reminderNote({ ...off, baselineReady: false })).toContain('2 of 7 active days and 4 of 20');
    expect(reminderNote({ ...off, baselineReady: false })).toMatch(/Time, Reel limit and repetition reminders work without history\.$/);
  });
});

describe('what the popup says about limits', () => {
  it('says what is used and left today in numbers that add up, and never claims the limit early', () => {
    const min = 60_000;
    expect(dailyText('time', { used: 24.9 * min, limit: 30 * min, reached: false })).toBe('24 of 30 minutes · 6 left');
    expect(dailyText('time', { used: 29.99 * min, limit: 30 * min, reached: false })).toBe('29 of 30 minutes · 1 left');
    expect(dailyText('time', { used: 35 * min, limit: 30 * min, reached: true })).toBe('35 of 30 minutes · limit reached');
    expect(dailyText('count', { used: 43, limit: 50, reached: false })).toBe('43 of 50 Reels · 7 left');
  });

  it('says plainly when no reminder is switched on, and not when one is', () => {
    const state = { baselineReady: false, personalized: false, others: false, days: 0, sample: 0 };
    expect(reminderNote(state)).toMatch(/^No reminder is switched on\./);
    expect(reminderNote({ ...state, others: true })).not.toContain('No reminder');
  });

  it('names the limit in force and what is left of it', () => {
    expect(timeLeft(61_000, 5)).toBe('Your limit is 5 minutes. 2 active minutes remaining.');
    expect(timeLeft(20_000, 1)).toBe('Your limit is 1 minute. 1 active minute remaining.');
    expect(timeLeft(0, 1)).toContain('Time is up');
  });
});
