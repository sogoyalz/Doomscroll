// The content script's half of an interruption.
//
// Untested until "Take a break" was put behind two messages whose failure
// skipped the navigation — leaving the user on the feed they had just asked to
// leave. That is the same shape as the write-path bug the router had: a side
// effect gated behind the bookkeeping about it.

import { describe, it, expect, beforeEach, vi } from 'vitest';

const nav = vi.hoisted(() => ({ goTo: vi.fn() }));
vi.mock('../src/content/navigate.ts', () => nav);

// The dwell clock, made observable. The reel behind an overlay is still the
// one at the viewport midpoint, so whether it keeps banking time while a
// prompt sits there is a real question about the data this extension records.
const dwell = vi.hoisted(() => ({
  pause: vi.fn(),
  resume: vi.fn(),
  setActive: vi.fn(),
  currentTarget: vi.fn(() => null),
  flush: vi.fn(),
  discard: vi.fn(),
}));
vi.mock('../src/content/dwell-timer.ts', async (importOriginal) => ({
  ...(await importOriginal()),
  createDwellTracker: () => dwell,
}));

// jsdom has no IntersectionObserver, and importing the content script starts
// it observing. Nothing here exercises the observer path; this only keeps the
// import from throwing.
globalThis.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let store = { 'doomscroll:settings': { trackingEnabled: true } };
const changeListeners = [];
const messageListeners = [];
let listener;
let sendMessage;

globalThis.chrome = {
  runtime: {
    id: 'doomscroll-test',
    onMessage: {
      addListener: (fn) => {
        messageListeners.push(fn);
        listener = fn;
      },
    },
    sendMessage: (...args) => args[0].type === 'CHECK_BUILD' ? Promise.resolve({ok:true,data:{compatible:true,build:args[0].payload.build}}) : sendMessage(...args),
    getURL: (p) => p,
  },
  storage: {
    local: {
      async get(key) {
        return key in store ? { [key]: store[key] } : {};
      },
      async set(entries) {
        Object.assign(store, entries);
      },
      async remove(key) {
        delete store[key];
      },
    },
    onChanged: { addListener: (fn) => changeListeners.push(fn) },
  },
};

await import('../src/content/index.ts');

const { BREAK_DESTINATION } = await import('../src/shared/break.ts');

function shadow() {
  return document.getElementById('reel-interrupt')?.shadowRoot ?? null;
}

function click(match) {
  [...shadow().querySelectorAll('button')].find((b) => match.test(b.textContent)).click();
}

/** Delivers an INTERVENE the way the worker does. */
function intervene(payload = {}, sender = { id: 'doomscroll-test' }) {
  return new Promise((resolve) => {
    listener(
      {
        type: 'INTERVENE',
        payload: { id: 'i1', level: 'overlay', category: 'sad', streak: 12, ...payload },
      },
      sender,
      resolve,
    );
  });
}

/** Lets the dismiss handler's promise chain settle. */
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  // Deleting the history clears whatever an earlier test left on screen, silently.
  sendMessage = vi.fn().mockResolvedValue({ ok: true });
  for (const fn of changeListeners) fn({ 'doomscroll:discardViewsBefore': { newValue: Date.now() } }, 'local');
  await settle();
  await settle();
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  dwell.currentTarget.mockReturnValue(document.body);
  store = { 'doomscroll:settings': { trackingEnabled: true } };
  nav.goTo.mockReset();
  dwell.pause.mockReset();
  dwell.resume.mockReset();
  sendMessage = vi.fn().mockResolvedValue({ ok: true, data: { goTo: BREAK_DESTINATION } });
  document.getElementById('reel-interrupt')?.remove();
});

describe('receiving an interruption', () => {
  it('shows the overlay and reports that it did', async () => {
    expect(await intervene()).toEqual({ ok: true, data: { shown: true } });
    expect(shadow()).toBeTruthy();
  });

  it('renders the notification level as a non-blocking notice, not the modal', async () => {
    expect(await intervene({ level: 'notify' })).toEqual({ ok: true, data: { shown: true } });
    // No modal overlay: the feed stays usable underneath.
    expect(shadow()).toBeNull();
    const notice = document.getElementById('reel-notice');
    expect(notice).not.toBeNull();
    const card = notice.shadowRoot.querySelector('.card');
    expect(card.getAttribute('role')).toBe('status');
    expect(card.textContent).not.toMatch(/\byou (are|seem|feel|look)\b/i);
    notice.remove();
  });

  it('ignores anything that is not an interruption', () => {
    expect(listener({ type: 'GET_STATS', payload: {} }, {}, () => {})).toBe(false);
  });

  it('does not show a prompt from another extension', async () => {
    expect(await intervene({}, { id: 'someone-else' })).toEqual({
      ok: true,
      data: { shown: false },
    });
    expect(shadow()).toBeNull();
  });

  it('does not show a prompt whose payload is not an interruption', () => {
    expect(
      listener(
        {
          type: 'INTERVENE',
          payload: { id: 'i1', level: 'overlay', category: 'sad', streak: 1.5 },
        },
        { id: 'doomscroll-test' },
        () => {},
      ),
    ).toBe(false);
    expect(shadow()).toBeNull();
  });
});

describe('taking a break', () => {
  it('leaves the feed', async () => {
    await intervene();
    click(/Take a break/);
    await settle();

    expect(nav.goTo).toHaveBeenCalledWith(BREAK_DESTINATION);
  });

  it('reports the outcome and starts the break', async () => {
    await intervene();
    click(/Take a break/);
    await settle();

    const types = sendMessage.mock.calls.map(([m]) => m.type);
    expect(types).toEqual(['INTERVENTION_DISMISSED', 'START_BREAK']);
  });

  it('still leaves the feed when the worker cannot be reached', async () => {
    // The regression. Navigation is the substantive half of a break; putting
    // it behind the reports about the break meant an unreachable worker left
    // the user exactly where they had asked not to be.
    sendMessage = vi.fn().mockRejectedValue(new Error('receiving end does not exist'));

    await intervene();
    click(/Take a break/);
    await settle();

    expect(nav.goTo).toHaveBeenCalledWith(BREAK_DESTINATION);
  });

  it('falls back to a destination of its own when none comes back', async () => {
    sendMessage = vi.fn().mockResolvedValue(undefined);

    await intervene();
    click(/Take a break/);
    await settle();

    expect(nav.goTo).toHaveBeenCalledWith(BREAK_DESTINATION);
  });

  it('leaves for the Instagram home feed even if the reply names somewhere else', async () => {
    sendMessage = vi
      .fn()
      .mockResolvedValue({ ok: true, data: { goTo: 'https://evil.example/' } });

    await intervene();
    click(/Take a break/);
    await settle();

    expect(nav.goTo).toHaveBeenCalledWith(BREAK_DESTINATION);
  });
});

describe('keeping scrolling', () => {
  it('records the dismissal and goes nowhere', async () => {
    await intervene();
    click(/Keep scrolling/);
    await settle();

    expect(sendMessage.mock.calls.map(([m]) => m.type)).toEqual(['INTERVENTION_DISMISSED']);
    expect(nav.goTo).not.toHaveBeenCalled();
  });

  it('never starts a break', async () => {
    await intervene();
    click(/Keep scrolling/);
    await settle();

    const started = sendMessage.mock.calls.some(([m]) => m.type === 'START_BREAK');
    expect(started).toBe(false);
  });
});

describe('the dwell clock under a prompt', () => {
  it('stops as soon as a prompt goes up', async () => {
    // A prompt pauses the video and then sits there — ten seconds at the block
    // level, longer while someone decides. Left running, the clock would
    // inflate the watch time of the very reel the extension interrupted.
    await intervene();

    expect(dwell.pause).toHaveBeenCalled();
    expect(dwell.resume).not.toHaveBeenCalled();
  });

  it('restarts once the prompt is answered', async () => {
    await intervene();
    dwell.pause.mockReset();

    click(/Keep scrolling/);
    await settle();

    expect(dwell.resume).toHaveBeenCalled();
  });

  it('does not restart while the page is also hidden', async () => {
    // Two independent reasons to be stopped. Paired pause/resume calls at each
    // site would let whichever resumed first cancel the other — coming back to
    // a background tab would restart the clock with the prompt still up.
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    await intervene();
    dwell.pause.mockReset();
    dwell.resume.mockReset();

    document.dispatchEvent(new Event('visibilitychange'));

    expect(dwell.resume).not.toHaveBeenCalled();
    expect(dwell.pause).toHaveBeenCalled();
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  });

  it('restarts on returning to a visible page with no prompt up', async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    expect(dwell.resume).toHaveBeenCalled();
  });
});

const { TEST_NOTICE_KEY, NOTIFICATION_HEALTH_KEY } = await import('../src/shared/notification-health.ts');

describe('test reminder from the dashboard', () => {
  const request = (value) => {
    for (const fn of changeListeners) fn({ [TEST_NOTICE_KEY]: { newValue: value } }, 'local');
  };
  beforeEach(() => document.getElementById('reel-notice')?.remove());

  it('shows a sample through storage, records only that it rendered, and sends nothing to the worker', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    request({ id: 't1', at: Date.now() });
    await settle();
    expect(document.getElementById('reel-notice')).not.toBeNull();
    await vi.waitFor(() => expect(store[NOTIFICATION_HEALTH_KEY]?.deliveries.test).toMatchObject({ kind: 'test', state: 'rendered', ref: 't1' }));
    expect(sendMessage).not.toHaveBeenCalled();
    expect(Object.keys(store)).toEqual(['doomscroll:settings', NOTIFICATION_HEALTH_KEY]);
  });

  it('ignores a stale request and the request being removed', async () => {
    request({ id: 't2', at: Date.now() - 60_000 });
    request(undefined);
    await settle();
    expect(document.getElementById('reel-notice')).toBeNull();
    expect(store[NOTIFICATION_HEALTH_KEY]).toBeUndefined();
  });
});

const { DISCARD_VIEWS_BEFORE_KEY } = await import('../src/shared/pending-views.ts');
const { SETTINGS_KEY } = await import('../src/shared/settings.ts');

describe('a reminder on screen always ends in a reported state', () => {
  const change = (changes) => {
    for (const fn of changeListeners) fn(changes, 'local');
  };
  const sentOf = (type) => sendMessage.mock.calls.map(([m]) => m).filter((m) => m?.type === type);
  const notice = () => document.getElementById('reel-notice');

  beforeEach(() => {
    // History deletion clears whatever an earlier test left on screen, silently.
    change({ [DISCARD_VIEWS_BEFORE_KEY]: { newValue: Date.now() } });
    sendMessage.mockClear();
  });

  it('reports a gentle card that closes itself as expired, once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      expect(await intervene({ id: 'n1', level: 'notify' })).toEqual({ ok: true, data: { shown: true } });
      vi.advanceTimersByTime(30_000);
    } finally {
      vi.useRealTimers();
    }
    expect(notice()).toBeNull();
    expect(sentOf('REMINDER_ENDED')).toEqual([
      { type: 'REMINDER_ENDED', payload: { kind: 'pattern', id: 'n1', state: 'expired', reason: 'timed-out' } },
    ]);
  });

  it('reports nothing extra once the card was answered', async () => {
    await intervene({ id: 'n2', level: 'notify' });
    [...notice().shadowRoot.querySelectorAll('button')].find((b) => b.textContent === 'Dismiss').click();
    await settle();
    expect(sentOf('INTERVENTION_DISMISSED')).toHaveLength(1);
    change({ [SETTINGS_KEY]: { newValue: { interventionEnabled: false } } });
    expect(sentOf('REMINDER_ENDED')).toHaveLength(0);
  });

  it('withdraws a card when its reminder type is switched off', async () => {
    await intervene({ id: 'n3', level: 'notify' });
    change({ [SETTINGS_KEY]: { newValue: { interventionEnabled: false, trackingEnabled: true } } });
    expect(notice()).toBeNull();
    expect(sentOf('REMINDER_ENDED')[0].payload).toEqual({
      kind: 'pattern', id: 'n3', state: 'cancelled', reason: 'reminders-off',
    });
  });

  it('withdraws a card when tracking is paused', async () => {
    await intervene({ id: 'n8', level: 'notify' });
    store[SETTINGS_KEY] = { trackingEnabled: false };
    change({ [SETTINGS_KEY]: { newValue: { trackingEnabled: false } } });
    await vi.waitFor(() => expect(sentOf('REMINDER_ENDED')).toHaveLength(1));
    expect(notice()).toBeNull();
    expect(sentOf('REMINDER_ENDED')[0].payload).toEqual({
      kind: 'pattern', id: 'n8', state: 'cancelled', reason: 'tracking-paused',
    });
    store[SETTINGS_KEY] = { trackingEnabled: true };
    change({ [SETTINGS_KEY]: { newValue: { trackingEnabled: true } } });
    await settle();
  });

  it('clears the screen without reporting when history is deleted', async () => {
    await intervene({ id: 'n4', level: 'notify' });
    change({ [DISCARD_VIEWS_BEFORE_KEY]: { newValue: Date.now() } });
    expect(notice()).toBeNull();
    expect(sentOf('REMINDER_ENDED')).toHaveLength(0);
  });

  it('never stacks a reminder on a prompt, and replaces a gentle card with a stronger one', async () => {
    await intervene({ id: 'n5', level: 'notify' });
    expect(await intervene({ id: 'o1', level: 'overlay' })).toEqual({ ok: true, data: { shown: true } });
    expect(notice()).toBeNull();
    expect(sentOf('REMINDER_ENDED')[0].payload).toMatchObject({ id: 'n5', state: 'cancelled', reason: 'superseded' });
    expect(await intervene({ id: 'n6', level: 'notify' })).toEqual({
      ok: true, data: { shown: false, reason: 'another-reminder' },
    });
    click(/Take a break/);
    await settle();
  });

  it('reports "keep scrolling" on the time dialog as a dismissal, and withdraws a gentle card under it', async () => {
    store[SETTINGS_KEY] = { timeReminderMinutes: 1, trackingEnabled: true };
    change({ [SETTINGS_KEY]: { newValue: store[SETTINGS_KEY] } });
    await settle();
    await intervene({ id: 'n9', level: 'notify' });
    const show = (message) =>
      new Promise((resolve) => {
        for (const fn of messageListeners) fn(message, { id: 'doomscroll-test' }, resolve);
      });
    expect(await show({ type: 'SHOW_TIME_REMINDER', id: 'time-1', minutes: 1 })).toBe(true);
    expect(sentOf('REMINDER_ENDED')[0].payload).toMatchObject({ id: 'n9', reason: 'superseded' });
    click(/Keep scrolling/);
    await settle();
    expect(sentOf('TIME_RESPONSE')).toEqual([
      { type: 'TIME_RESPONSE', payload: { id: 'time-1', action: 'dismiss' } },
    ]);
    store[SETTINGS_KEY] = { trackingEnabled: true };
    change({ [SETTINGS_KEY]: { newValue: store[SETTINGS_KEY] } });
    await settle();
  });

  it('does not let a test sample displace a real reminder', async () => {
    await intervene({ id: 'n7', level: 'notify' });
    change({ [TEST_NOTICE_KEY]: { newValue: { id: 't9', at: Date.now() } } });
    await settle();
    expect(notice().shadowRoot.textContent).toMatch(/Ready for a pause/);
    await vi.waitFor(() =>
      expect(store[NOTIFICATION_HEALTH_KEY]?.deliveries.test).toMatchObject({ state: 'failed', reason: 'another-reminder', ref: 't9' }),
    );
    expect(sentOf('REMINDER_ENDED')).toHaveLength(0);
  });

  it('closes a test sample as replaced when a real reminder takes its place (R-8)', async () => {
    change({ [TEST_NOTICE_KEY]: { newValue: { id: 't20', at: Date.now() } } });
    await settle();
    await vi.waitFor(() => expect(store[NOTIFICATION_HEALTH_KEY]?.deliveries.test).toMatchObject({ state: 'rendered', ref: 't20' }));
    expect(await intervene({ id: 'n20', level: 'notify' })).toEqual({ ok: true, data: { shown: true } });
    expect(notice().shadowRoot.textContent).toMatch(/Ready for a pause/);
    await vi.waitFor(() =>
      expect(store[NOTIFICATION_HEALTH_KEY]?.deliveries.test).toMatchObject({ state: 'cancelled', reason: 'superseded', ref: 't20' }),
    );
  });

  it('takes a test sample down in every tab once it is answered in one, recording it once', async () => {
    const { TEST_NOTICE_ENDED_KEY } = await import('../src/shared/notification-health.ts');
    change({ [TEST_NOTICE_KEY]: { newValue: { id: 't21', at: Date.now() } } });
    await settle();
    expect(notice()).not.toBeNull();
    // Another tab answered it: this copy goes, and nothing is recorded here.
    await vi.waitFor(() => expect(store[NOTIFICATION_HEALTH_KEY]?.deliveries.test?.ref).toBe('t21'));
    const before = JSON.stringify(store[NOTIFICATION_HEALTH_KEY].deliveries.test);
    change({ [TEST_NOTICE_ENDED_KEY]: { newValue: { id: 't21', at: Date.now() } } });
    expect(notice()).toBeNull();
    await settle();
    expect(JSON.stringify(store[NOTIFICATION_HEALTH_KEY].deliveries.test)).toBe(before);

    // Answered here: recorded once and announced to the other tabs.
    change({ [TEST_NOTICE_KEY]: { newValue: { id: 't22', at: Date.now() } } });
    await settle();
    notice().shadowRoot.querySelector('button').click();
    await vi.waitFor(() => expect(store[NOTIFICATION_HEALTH_KEY]?.deliveries.test).toMatchObject({ state: 'dismissed', ref: 't22' }));
    expect(store[TEST_NOTICE_ENDED_KEY]).toMatchObject({ id: 't22' });
  });

  it('withdraws a gentle card when a break is started in another tab', async () => {
    const { BREAK_KEY, newBreak } = await import('../src/shared/break.ts');
    await intervene({ id: 'n23', level: 'notify' });
    expect(notice()).not.toBeNull();
    change({ [BREAK_KEY]: { newValue: newBreak('other-reminder', Date.now()) } });
    expect(notice()).toBeNull();
    expect(sentOf('REMINDER_ENDED')).toEqual([
      { type: 'REMINDER_ENDED', payload: { kind: 'pattern', id: 'n23', state: 'cancelled', reason: 'superseded' } },
    ]);
    change({ [BREAK_KEY]: { newValue: undefined } });
  });
});
