import { describe, expect, it, vi } from 'vitest';
import * as M from '../src/background/media-schedule.ts';
import { auditView } from '../src/background/audit.ts';
import { analyze } from '../src/shared/analysis.ts';

const of = (captionText, change = {}) => analyze({ captionText, hashtags: [], audioName: null, captionCompleteness: 'complete', ...change });
const unclear = of('okay so this one');
const view = (change = {}) => ({ watchMs: 6000, waitedMs: 0, now: 1000, analysis: () => unclear, ...change });
const failed = { ocr: 'read', speech: 'timeout' };
const fine = { ocr: 'empty', speech: 'unavailable' };

describe('text that is enough', () => {
  it('needs more than one phrase, a whole caption and a topic', () => {
    expect(M.textIsEnough(of('easy pasta recipe', { hashtags: ['food'] }))).toBe(true);
    expect(M.textIsEnough(of('wait for it'))).toBe(false);
    expect(M.textIsEnough(of('easy pasta recipe', { hashtags: ['food'], captionCompleteness: 'truncated' }))).toBe(false);
    const whole = of('easy pasta recipe', { hashtags: ['food'] });
    expect(M.textIsEnough({ ...whole, inputs: { ...whole.inputs, caption: 'truncated' } })).toBe(false);
    expect(M.textIsEnough(of('heartbroken', { hashtags: ['sad', 'heartbreak'] }))).toBe(false);
    expect(M.textIsEnough(unclear)).toBe(false);
  });
});

describe('the schedule', () => {
  it('reads an unclear view, and says why it skips any other', () => {
    const s = M.createMediaSchedule();
    expect(s.skip(view())).toBeNull();
    expect(s.skip(view({ waitedMs: M.MAX_MEDIA_WAIT_MS }))).toBeNull();
    expect(s.skip(view({ waitedMs: M.MAX_MEDIA_WAIT_MS + 1 }))).toBe('waited');
    expect(s.skip(view({ watchMs: M.MIN_MEDIA_WATCH_MS - 1 }))).toBe('short-view');
  });
  it('does not even look at the text when a cheaper reason applies', () => {
    const analysis = vi.fn();
    M.createMediaSchedule().skip(view({ watchMs: 1, analysis }));
    expect(analysis).not.toHaveBeenCalled();
  });
  it('pauses only after failures in a row, for ten minutes', () => {
    const s = M.createMediaSchedule();
    s.finished(failed, 0); s.finished(fine, 0); s.finished(failed, 0);
    expect(s.skip(view())).toBeNull();
    s.finished(failed, 1000);
    expect(s.skip(view({ now: 1000 + M.PAUSE_MS - 1 }))).toBe('backed-off');
    expect(s.skip(view({ now: 1000 + M.PAUSE_MS }))).toBeNull();
    // After the pause it again takes two.
    s.finished(failed, 2_000_000);
    expect(s.skip(view({ now: 2_000_000 }))).toBeNull();
  });
  it('can be reset', () => {
    const s = M.createMediaSchedule();
    s.finished(failed, 0); s.finished(failed, 0); s.reset();
    expect(s.skip(view())).toBeNull();
  });
});

describe('what a skipped view is recorded as', () => {
  it('counts good text as finished, and every other skip as partial', () => {
    const input = { captionText: 'easy pasta recipe', hashtags: ['food'], audioName: null };
    const state = (media) => auditView(input, of(input.captionText, { hashtags: ['food'] }), 'food', null, 'live', media, 'off', '', { queueMs: 0, processMs: 0 }).state;
    expect(state('not-needed')).toBe('final');
    for (const skipped of ['short-view', 'waited', 'backed-off', 'cancelled', 'queue-full']) expect(state(skipped)).toBe('partial');
  });
});
