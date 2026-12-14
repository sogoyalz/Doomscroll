import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('chrome', { runtime: { sendMessage: vi.fn() }, storage: { local: { get: vi.fn() } } });
const { describePause } = await import('../src/popup/Popup.tsx');

describe('describePause', () => {
  it('names a rest-of-day pause in words and an hour pause by its end time', () => {
    const now = new Date(2026, 11, 14, 21, 10).getTime();
    expect(describePause(new Date(2026, 11, 15, 0, 0).getTime(), now)).toBe('Paused for the rest of today.');
    expect(describePause(now + 3_600_000, now)).toMatch(/^Paused until .*10:10.*\.$/);
  });
});
