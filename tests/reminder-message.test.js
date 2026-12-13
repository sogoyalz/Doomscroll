import { describe, expect, it } from 'vitest';
import { readTimeReminder } from '../src/content/reminder-message.ts';

describe('SHOW_TIME_REMINDER validation (DS-SEC-003)', () => {
  it('accepts a well-formed reminder', () => {
    expect(readTimeReminder({ type: 'SHOW_TIME_REMINDER', id: 'abc', minutes: 30 })).toEqual({ id: 'abc', minutes: 30 });
  });
  it.each([
    null, 'x', 42, {},
    { type: 'OTHER', id: 'a', minutes: 5 },
    { type: 'SHOW_TIME_REMINDER', minutes: 5 },
    { type: 'SHOW_TIME_REMINDER', id: '', minutes: 5 },
    { type: 'SHOW_TIME_REMINDER', id: 'x'.repeat(129), minutes: 5 },
    { type: 'SHOW_TIME_REMINDER', id: 'a', minutes: '5' },
    { type: 'SHOW_TIME_REMINDER', id: 'a', minutes: 0 },
    { type: 'SHOW_TIME_REMINDER', id: 'a', minutes: 181 },
    { type: 'SHOW_TIME_REMINDER', id: 'a', minutes: 2.5 },
    { type: 'SHOW_TIME_REMINDER', id: 'a', minutes: Number.NaN },
    { type: 'SHOW_TIME_REMINDER', id: { toString: () => 'a' }, minutes: 5 },
  ])('rejects %j', (message) => {
    expect(readTimeReminder(message)).toBeNull();
  });
});
