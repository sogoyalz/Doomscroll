import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('chrome', { runtime: { sendMessage: vi.fn() }, storage: { local: { get: vi.fn() } } });
const { describePause, reminderNote } = await import('../src/popup/Popup.tsx');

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
