// Idle-aware watch time (DS-TRK-001). Drives the real dwell tracker and idle
// clock the way content/index.ts does, with an explicit clock.
import { describe, expect, it } from 'vitest';
import { createDwellTracker } from '../src/content/dwell-timer.ts';
import { createIdleClock, IDLE_MS } from '../src/content/idle.ts';

function harness(start = Date.UTC(2026, 11, 13, 12)) {
  const views = [];
  const tracker = createDwellTracker((view) => views.push(view));
  const idle = createIdleClock(start);
  // Mirrors syncDwellClock(): resume when eligible, else pause — at the idle
  // boundary when idle, at `now` for other reasons.
  const sync = (now, { visible = true } = {}) => {
    if (visible && !idle.isIdle(now)) tracker.resume(now);
    else tracker.pause(idle.isIdle(now) ? Math.min(now, idle.idleSince()) : now);
  };
  return { views, tracker, idle, sync, t0: start };
}

describe('idle clock', () => {
  it('is idle only after the threshold', () => {
    const idle = createIdleClock(0, 1000);
    expect(idle.isIdle(999)).toBe(false);
    expect(idle.isIdle(1000)).toBe(true);
    idle.noteActivity(1500);
    expect(idle.isIdle(2000)).toBe(false);
    expect(idle.idleSince()).toBe(2500);
  });

  it('ignores a small backwards clock step but recovers from a large one', () => {
    const idle = createIdleClock(10_000, 1000);
    idle.noteActivity(9_900); // small step back: keep 10_000
    expect(idle.idleSince()).toBe(11_000);
    idle.noteActivity(1_000); // clock reset far back: follow it
    expect(idle.idleSince()).toBe(2_000);
  });
});

describe('unattended looping reel', () => {
  it('watch 10 s, walk away for 5 min while it loops, return and scroll', () => {
    const { views, tracker, idle, sync, t0 } = harness();
    tracker.setActive('reel-A', t0);
    idle.noteActivity(t0 + 10_000); // last interaction at 10 s
    // Heartbeats while away; the reel keeps looping on a focused, visible tab.
    for (let t = t0 + 11_000; t <= t0 + 10_000 + 5 * 60_000; t += 1000) sync(t);
    const back = t0 + 10_000 + 5 * 60_000;
    idle.noteActivity(back);
    sync(back);
    tracker.setActive('reel-B', back + 500); // scrolls on
    // A closed at the idle boundary. (In the page, the next heartbeat would
    // reopen A as a repeat encounter if it stayed on screen ≥250 ms.)
    expect(views).toHaveLength(1);
    const [beforeIdle] = views;
    expect(beforeIdle.target).toBe('reel-A');
    expect(beforeIdle.watchDurationMs).toBe(10_000 + IDLE_MS);
    expect(beforeIdle.endedAt).toBe(t0 + 10_000 + IDLE_MS);
    // Never more than the eligible elapsed time.
    expect(beforeIdle.watchDurationMs).toBeLessThanOrEqual(beforeIdle.endedAt - beforeIdle.startedAt);
  });

  it('a short idle gap resumes the same view without a duplicate', () => {
    const { views, tracker, idle, sync, t0 } = harness();
    tracker.setActive('reel-A', t0);
    sync(t0 + IDLE_MS + 30_000); // idle for 30 s past the threshold
    idle.noteActivity(t0 + IDLE_MS + 30_000);
    sync(t0 + IDLE_MS + 30_000);
    tracker.setActive('reel-B', t0 + IDLE_MS + 40_000);
    expect(views).toHaveLength(1);
    expect(views[0].watchDurationMs).toBe(IDLE_MS + 10_000);
  });

  it('never banks time for a reel that became active while already idle', () => {
    const { views, tracker, sync, t0 } = harness();
    sync(t0 + IDLE_MS + 5_000); // idle, nothing active
    tracker.setActive('reel-A', t0 + IDLE_MS + 10_000);
    sync(t0 + IDLE_MS + 20_000);
    tracker.setActive('reel-B', t0 + IDLE_MS + 30_000);
    expect(views).toHaveLength(0);
  });

  it('a hidden tab and focus loss still pause independently of idle', () => {
    const { views, tracker, idle, sync, t0 } = harness();
    tracker.setActive('reel-A', t0);
    sync(t0 + 5_000, { visible: false });
    idle.noteActivity(t0 + 60_000);
    sync(t0 + 60_000);
    tracker.setActive(null, t0 + 65_000);
    expect(views[0].watchDurationMs).toBe(5_000 + 5_000);
    expect(views[0].endedAt).toBeGreaterThanOrEqual(views[0].startedAt);
  });
});
