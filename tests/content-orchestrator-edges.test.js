// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www.instagram.com/reels/start/"}
//
// The content script's edges: messages arriving from outside, prompts that
// pause the clock, breaks, time-limit sampling, settings that cannot be read,
// and the page being hidden and restored. Same approach as
// content-orchestrator.test.js: the real module, fake timers, synthetic reel
// geometry and a recorded chrome.* surface. No Instagram, no network.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const navigations = [];
vi.mock('../src/content/navigate.ts', () => ({ goTo: (url) => navigations.push(url) }));

const H = innerHeight || 800;
const sent = [];
const storage = {};
const changeListeners = [];
const messageListeners = [];
let focused = true;
let activeIndex = 0;
let failSettingsReads = 0;
let failPendingWrites = false;

function reel(i, code, caption) {
  const section = document.createElement('section');
  section.innerHTML = `
    <div aria-label="Video player"><video src="https://cdn.example.invalid/v${i}.mp4"></video></div>
    <a aria-label="creator_${i} reels" href="/creator_${i}/reels/">creator_${i}</a>
    <div dir="auto"></div>`;
  section.querySelector('div[dir="auto"]').textContent = caption;
  section.setAttribute('data-reel-code', code);
  section.setAttribute('data-reel-code-src', 'fiber');
  section.dataset.index = String(i);
  Object.defineProperty(section, 'clientHeight', { configurable: true, get: () => H });
  section.getBoundingClientRect = () => {
    const top = (Number(section.dataset.index) - activeIndex) * H;
    return { top, bottom: top + H, height: H, width: 400, left: 0, right: 400, x: 0, y: top, toJSON() {} };
  };
  return section;
}

const logged = () => sent.filter((m) => m.type === 'REEL_VIEW_LOGGED').map((m) => m.payload);
const sentOfType = (type) => sent.filter((m) => m.type === type);
const tick = (ms) => vi.advanceTimersByTimeAsync(ms);
async function scrollTo(index) {
  activeIndex = index;
  feed.dispatchEvent(new Event('scroll'));
  await tick(20);
}
/** Delivers a message the way chrome.runtime.onMessage would; returns what was answered. */
function dispatch(message, sender = { id: 'ext' }) {
  const answers = [];
  for (const listener of messageListeners) listener(message, sender, (value) => answers.push(value));
  return answers;
}
const overlayRoot = () => document.getElementById('reel-interrupt')?.shadowRoot ?? null;
function clickButton(label) {
  const button = [...overlayRoot().querySelectorAll('button')].find((b) => b.textContent.startsWith(label));
  if (!button) throw new Error(`no button "${label}"`);
  button.click();
}
async function setSettings(patch) {
  await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: true, ...patch } });
  await tick(1100);
}
const intervention = (payload) => ({
  type: 'INTERVENE',
  payload: { id: 'iv-1', level: 'overlay', category: 'sad', streak: 6, ...payload },
});

let feed;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date', 'requestAnimationFrame'], now: Date.UTC(2026, 11, 13, 15) });
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  document.hasFocus = () => focused;
  // jsdom has no media playback; the prompts pause the video.
  HTMLMediaElement.prototype.pause = () => {};
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  globalThis.chrome = {
    runtime: {
      id: 'ext',
      async sendMessage(message) {
        if (message.type === 'CHECK_BUILD') return { ok: true, data: { compatible: true, build: message.payload.build } };
        sent.push(message);
        return { ok: true, data: message.type === 'REEL_VIEW_LOGGED' ? { queued: true } : { ok: true } };
      },
      onMessage: { addListener: (fn) => messageListeners.push(fn) },
    },
    storage: {
      local: {
        async get(key) {
          if (key === 'doomscroll:settings' && failSettingsReads > 0) {
            failSettingsReads--;
            throw new Error('storage unavailable');
          }
          if (key == null) return { ...storage };
          return key in storage ? { [key]: storage[key] } : {};
        },
        async set(values) {
          if (failPendingWrites && Object.keys(values).some((k) => k.startsWith('doomscroll:pendingView:'))) {
            throw new Error('quota exceeded');
          }
          Object.assign(storage, values);
          const changes = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { newValue: v }]));
          for (const fn of changeListeners) fn(changes, 'local');
        },
        async remove(keys) {
          for (const k of [keys].flat()) delete storage[k];
        },
      },
      onChanged: { addListener: (fn) => changeListeners.push(fn) },
    },
  };
  storage['doomscroll:settings'] = { trackingEnabled: true };
  feed = document.createElement('div');
  Object.defineProperty(feed, 'clientHeight', { configurable: true, get: () => H });
  Object.defineProperty(feed, 'scrollHeight', { configurable: true, get: () => H * 10 });
  document.body.append(feed);
  await import('../src/content/index.ts');
  await tick(1100);
});
afterAll(() => {
  // Stop the tracker's observers before the environment is torn down, or a
  // queued mutation callback runs against a missing document.
  window.dispatchEvent(new Event('pagehide'));
  vi.useRealTimers();
});
beforeEach(async () => {
  // Every test starts on a fresh page. Leaving and restoring it is the script's
  // own way to drop its state: the open view, prompts, timers and break.
  window.dispatchEvent(new Event('pagehide'));
  history.replaceState({}, '', '/reels/start/');
  for (const key of Object.keys(storage)) delete storage[key];
  storage['doomscroll:settings'] = { trackingEnabled: true };
  focused = true;
  failSettingsReads = 0;
  failPendingWrites = false;
  activeIndex = 0;
  document.querySelectorAll('body > video').forEach((stray) => stray.remove());
  feed.replaceChildren(
    reel(0, 'AAAAAAAAAAA', 'crying again tonight #sad'),
    reel(1, 'BBBBBBBBBBB', 'dal in ten minutes #food'),
    reel(2, 'CCCCCCCCCCC', 'leg day #fitness'),
  );
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  window.dispatchEvent(new Event('wheel')); // not idle
  await tick(1100);
  sent.length = 0;
  navigations.length = 0;
});

describe('messages from outside the extension', () => {
  it('ignores readiness probes and reminders whose sender is not this extension', () => {
    for (const type of ['PATTERN_REMINDER_READY', 'TIME_REMINDER_READY']) {
      expect(dispatch({ type }, { id: 'another-extension' })).toEqual([]);
      expect(dispatch({ type }, {})).toEqual([]);
    }
    expect(dispatch({ type: 'SHOW_TIME_REMINDER', id: 'x', minutes: 5 }, { id: 'another-extension' })).toEqual([]);
    expect(overlayRoot()).toBeNull();
  });

  it('refuses an intervention from another sender, or one with no sender id', () => {
    for (const sender of [{ id: 'another-extension' }, {}, { url: 'https://evil.example/' }]) {
      expect(dispatch(intervention(), sender)).toEqual([{ ok: true, data: { shown: false } }]);
    }
    expect(overlayRoot()).toBeNull();
  });

  it('drops malformed interventions without rendering anything', () => {
    const bad = [
      null,
      'INTERVENE',
      { type: 'INTERVENE' },
      { type: 'INTERVENE', payload: 'x' },
      intervention({ level: 'nuke' }),
      intervention({ id: '' }),
      intervention({ id: 'x'.repeat(129) }),
      intervention({ category: 'c'.repeat(65) }),
      intervention({ category: 7 }),
      intervention({ streak: -1 }),
      intervention({ streak: 1.5 }),
      intervention({ streak: 10_001 }),
    ];
    for (const message of bad) expect(dispatch(message)).toEqual([]);
    expect(overlayRoot()).toBeNull();
  });

  it('drops malformed time reminders', () => {
    const bad = [
      { type: 'SHOW_TIME_REMINDER' },
      { type: 'SHOW_TIME_REMINDER', id: 'x', minutes: 0 },
      { type: 'SHOW_TIME_REMINDER', id: 'x', minutes: 181 },
      { type: 'SHOW_TIME_REMINDER', id: 'x', minutes: 2.5 },
      { type: 'SHOW_TIME_REMINDER', id: '', minutes: 5 },
    ];
    for (const message of bad) expect(dispatch(message)).toEqual([false]);
    expect(overlayRoot()).toBeNull();
  });

  it('renders scraped category text as text, never as markup', async () => {
    await scrollTo(0);
    await tick(1500);
    const [answer] = dispatch(intervention({ category: '<img src=x onerror=alert(1)>' }));
    expect(answer).toEqual({ ok: true, data: { shown: true } });
    expect(overlayRoot().querySelector('img')).toBeNull();
    clickButton('Keep scrolling');
    await tick(50);
  });
});

describe('prompts pause the reel clock', () => {
  it('does not bank the time an intervention is on screen, and reports the dismissal', async () => {
    await scrollTo(1);
    await tick(2000);
    const [answer] = dispatch(intervention({ id: 'iv-pause' }));
    expect(answer.data.shown).toBe(true);
    await tick(30_000); // prompt up for half a minute
    clickButton('Keep scrolling');
    await tick(2000);
    await scrollTo(2);
    await tick(50);

    const view = logged().filter((e) => e.reelShortcode === 'BBBBBBBBBBB').at(-1);
    expect(view.watchDurationMs).toBeGreaterThanOrEqual(3500);
    expect(view.watchDurationMs).toBeLessThan(6000);
    expect(sentOfType('INTERVENTION_DISMISSED').at(-1).payload.id).toBe('iv-pause');
  });

  it('accepting starts a break and leaves the feed, even if the worker cannot be reached', async () => {
    await tick(1500);
    dispatch(intervention({ id: 'iv-accept' }));
    const original = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = async (message) => {
      sent.push(message);
      throw new Error('worker unreachable');
    };
    clickButton('Take a break');
    await tick(50);
    chrome.runtime.sendMessage = original;

    expect(sentOfType('INTERVENTION_DISMISSED').at(-1).payload).toEqual({ id: 'iv-accept', userAction: 'accepted' });
    expect(sentOfType('START_BREAK').at(-1).payload).toEqual({ id: 'iv-accept' });
    expect(navigations.at(-1)).toBe('https://www.instagram.com/');
    expect(overlayRoot()).toBeNull();
  });

  it('shows nothing while the window is unfocused', async () => {
    focused = false;
    window.dispatchEvent(new Event('blur'));
    await tick(50);
    expect(dispatch(intervention())).toEqual([{ ok: true, data: { shown: false, reason: 'tab-not-ready' } }]);
    expect(dispatch({ type: 'PATTERN_REMINDER_READY' })).toEqual([false]);
    focused = true;
    window.dispatchEvent(new Event('focus'));
    await tick(1100);
    expect(dispatch({ type: 'PATTERN_REMINDER_READY' })).toEqual([true]);
  });
});

describe('the computer sleeps with a reel on screen', () => {
  // Asleep: the clock moves on and no timer runs. What runs first on waking
  // is not known, so both orders have to give the same answer.
  it.each([
    ['40 seconds', 40_000, 'a scroll'],
    ['40 seconds', 40_000, 'the heartbeat'],
    ['three minutes', 180_000, 'a scroll'],
    ['three minutes', 180_000, 'the heartbeat'],
    ['a night', 8 * 3_600_000, 'a scroll'],
    ['a night', 8 * 3_600_000, 'the heartbeat'],
  ])('%s of sleep (%i ms) are not watched when %s comes first', async (_, asleepMs, first) => {
    await scrollTo(0);
    await scrollTo(1);
    const from = logged().length;
    await tick(4000);
    const slept = Date.now();
    vi.setSystemTime(slept + asleepMs);
    if (first === 'the heartbeat') await tick(1000);
    await scrollTo(2);
    await tick(2000);
    await scrollTo(0);
    const views = logged().slice(from).map((m) => m.event ?? m);
    const [before] = views.filter((v) => v.reelShortcode === 'BBBBBBBBBBB');
    expect(before.watchDurationMs).toBeGreaterThan(2900);
    expect(before.watchDurationMs).toBeLessThan(5200);
    const [after] = views.filter((v) => v.reelShortcode === 'CCCCCCCCCCC');
    expect(after.watchDurationMs).toBeGreaterThan(1900);
    expect(after.watchDurationMs).toBeLessThan(2200);
    expect(after.startedAt).toBeGreaterThanOrEqual(slept + asleepMs);
  });
});

describe('time limit', () => {
  it('samples focused reel time in bounded ticks only while a limit is set', async () => {
    await setSettings({ timeReminderMinutes: 0 });
    const before = sentOfType('TIME_TICK').length;
    await tick(12_000);
    expect(sentOfType('TIME_TICK').length).toBe(before);

    await setSettings({ timeReminderMinutes: 30 });
    window.dispatchEvent(new Event('wheel'));
    await tick(12_000);
    const ticks = sentOfType('TIME_TICK').slice(before).map((m) => m.payload);
    expect(ticks.length).toBeGreaterThanOrEqual(1);
    for (const { start, end } of ticks) {
      expect(end).toBeGreaterThan(start);
      expect(end - start).toBeLessThanOrEqual(10_000);
    }
  });

  it('flushes the partial sample on blur and stops sampling while unfocused', async () => {
    await setSettings({ timeReminderMinutes: 30 });
    await tick(2000);
    const before = sentOfType('TIME_TICK').length;
    focused = false;
    window.dispatchEvent(new Event('blur'));
    await tick(50);
    expect(sentOfType('TIME_TICK').length).toBe(before + 1);
    await tick(20_000);
    expect(sentOfType('TIME_TICK').length).toBe(before + 1);
    focused = true;
    window.dispatchEvent(new Event('focus'));
  });

  it('says once why the clock stopped, and once that it runs again', async () => {
    await setSettings({ timeReminderMinutes: 30 });
    await tick(2000);
    const before = sentOfType('TIMER_STATE').length;
    focused = false;
    window.dispatchEvent(new Event('blur'));
    await tick(20_000);
    focused = true;
    window.dispatchEvent(new Event('focus'));
    await tick(3000);
    expect(sentOfType('TIMER_STATE').slice(before).map((m) => m.payload.state)).toEqual(['other-window', 'counting']);
  });

  it('answers the readiness probe and shows the reminder; snooze is reported', async () => {
    await setSettings({ timeReminderMinutes: 30 });
    expect(dispatch({ type: 'TIME_REMINDER_READY' })).toEqual([true]);
    expect(dispatch({ type: 'SHOW_TIME_REMINDER', id: 'tr-1', minutes: 30 })).toEqual([true]);
    expect(overlayRoot().textContent).toContain('Time for your Reels break?');
    clickButton('Snooze 5 minutes');
    await tick(50);
    expect(sentOfType('TIME_RESPONSE').at(-1).payload).toEqual({ id: 'tr-1', action: 'snooze' });
    expect(overlayRoot()).toBeNull();
  });

  it('confirms a reminder it already showed instead of showing it twice', async () => {
    await setSettings({ timeReminderMinutes: 30 });
    expect(dispatch({ type: 'SHOW_TIME_REMINDER', id: 'tr-again', minutes: 30 })).toEqual([true]);
    clickButton('Snooze 5 minutes');
    await tick(50);
    expect(dispatch({ type: 'SHOW_TIME_REMINDER', id: 'tr-again', minutes: 30 })).toEqual([true]);
    expect(overlayRoot()).toBeNull();
  });

  it('accepting the time reminder reports a break and leaves the feed', async () => {
    await setSettings({ timeReminderMinutes: 30 });
    expect(dispatch({ type: 'SHOW_TIME_REMINDER', id: 'tr-accept', minutes: 30 })).toEqual([true]);
    const before = navigations.length;
    clickButton('Take a break');
    await tick(50);
    expect(sentOfType('TIME_RESPONSE').at(-1).payload).toEqual({ id: 'tr-accept', action: 'break' });
    expect(navigations.length).toBe(before + 1);
    expect(overlayRoot()).toBeNull();
  });

  it('a reminder replaced in another tab closes here', async () => {
    await setSettings({ timeReminderMinutes: 30 });
    expect(dispatch({ type: 'SHOW_TIME_REMINDER', id: 'tr-2', minutes: 30 })).toEqual([true]);
    await chrome.storage.local.set({ 'doomscroll:timeReminder': { reminderId: 'tr-other', minutes: 30, usedMs: 0, day: '2026-12-13' } });
    await tick(50);
    expect(overlayRoot()).toBeNull();
    await setSettings({ timeReminderMinutes: 0 });
  });
});

describe('the daily limit', () => {
  const day = (change = {}) => ({ limit: 30, firm: false, warning: false, ...change });
  const show = (id, change, minutes = 30) => dispatch({ type: 'SHOW_TIME_REMINDER', id, minutes, day: day(change) });
  const card = () => document.getElementById('reel-notice')?.shadowRoot;

  it('runs the clock without a session limit, and says it is about the whole day', async () => {
    await setSettings({ timeReminderMinutes: 0, dailyMinutes: 30 });
    window.dispatchEvent(new Event('wheel'));
    const before = sentOfType('TIME_TICK').length;
    await tick(6100);
    expect(sentOfType('TIME_TICK').length).toBeGreaterThan(before);
    expect(show('d-1')).toEqual([true]);
    expect(overlayRoot().textContent).toContain('You reached your daily limit');
    expect(overlayRoot().textContent).toContain('You reached 30 minutes of active Reel time today.');
    clickButton('Snooze 5 minutes');
    await tick(50);
    expect(sentOfType('TIME_RESPONSE').at(-1).payload).toEqual({ id: 'd-1', action: 'snooze' });
  });

  it('warns with a card that leaves the Reel running, and the dialog replaces it', async () => {
    await setSettings({ dailyMinutes: 30 });
    expect(show('d-2', { warning: true }, 27)).toEqual([true]);
    expect(card().textContent).toContain('27 of 30 minutes of Reels today.');
    expect(overlayRoot()).toBeNull();
    expect(dispatch({ type: 'TIME_REMINDER_READY' })).toEqual([true]);
    expect(show('d-3')).toEqual([true]);
    expect(card()).toBeFalsy();
    expect(sentOfType('REMINDER_ENDED').at(-1).payload).toMatchObject({ id: 'd-2', state: 'cancelled', reason: 'superseded' });
  });

  it('stays while the day keeps counting, and closes once it is answered elsewhere', async () => {
    await setSettings({ dailyMinutes: 30 });
    expect(show('d-6')).toEqual([true]);
    const saved = (reminderId) => chrome.storage.local.set({ 'doomscroll:dailyLimit': { days: [{ date: '2026-10-14', reels: 1, spentMs: 5, lastEnd: 1,
      time: { limit: 1, target: 1, reminderId, delivered: false, warningId: null, warned: false } }] } });
    await saved('d-6');
    await tick(50);
    expect(overlayRoot()).not.toBeNull();
    await saved(null);
    await tick(50);
    expect(overlayRoot()).toBeNull();
  });

  it('made harder to pass: ten seconds before it can be closed, and it says that it will ask again', async () => {
    await setSettings({ dailyMinutes: 30 });
    expect(show('d-4', { firm: true })).toEqual([true]);
    const buttons = () => [...overlayRoot().querySelectorAll('button')].map((b) => [b.textContent, b.disabled]);
    expect(buttons()).toEqual([['Take a break', false], ['Keep scrolling (10)', true]]);
    expect(overlayRoot().textContent).toContain('It asks again after 5 more minutes');
    await tick(10_100);
    clickButton('Keep scrolling');
    await tick(50);
    expect(sentOfType('TIME_RESPONSE').at(-1).payload).toEqual({ id: 'd-4', action: 'dismiss' });
  });

  it('is withdrawn when the daily limit is switched off', async () => {
    await setSettings({ dailyMinutes: 30 });
    expect(show('d-5')).toEqual([true]);
    await setSettings({ dailyMinutes: 0 });
    await tick(50);
    expect(overlayRoot()).toBeNull();
    expect(sentOfType('REMINDER_ENDED').at(-1).payload).toMatchObject({ id: 'd-5', reason: 'reminders-off' });
  });
});

describe('the Reel limit dialog', () => {
  const show = (id, reels = 25) => dispatch({ type: 'SHOW_TIME_REMINDER', id, reels });

  it('works with the time reminder off, and reports a snooze', async () => {
    await setSettings({ timeReminderMinutes: 0, reelReminderCount: 25 });
    await tick(1100);
    expect(dispatch({ type: 'SHOW_TIME_REMINDER', id: 'no-time', minutes: 5 })).toEqual([false]);
    expect(show('c-1')).toEqual([true]);
    expect(overlayRoot().textContent).toContain('You reached 25 Reels.');
    clickButton('Snooze 10 Reels');
    await tick(50);
    expect(sentOfType('TIME_RESPONSE').at(-1).payload).toEqual({ id: 'c-1', action: 'snooze' });
    expect(overlayRoot()).toBeNull();
  });

  it('is closed by its own progress changing elsewhere, not by the time reminder', async () => {
    await setSettings({ reelReminderCount: 25 });
    expect(show('c-2')).toEqual([true]);
    await chrome.storage.local.set({ 'doomscroll:timeReminder': { reminderId: 'other' } });
    await tick(50);
    expect(overlayRoot()).not.toBeNull();
    await chrome.storage.local.set({ 'doomscroll:reelCount': { reminderId: null } });
    await tick(50);
    expect(overlayRoot()).toBeNull();
  });

  it('is withdrawn when the limit is switched off', async () => {
    await setSettings({ reelReminderCount: 25 });
    expect(show('c-3')).toEqual([true]);
    await setSettings({ reelReminderCount: 0 });
    await tick(50);
    expect(overlayRoot()).toBeNull();
    expect(sentOfType('REMINDER_ENDED').at(-1).payload).toMatchObject({ kind: 'time', id: 'c-3', state: 'cancelled' });
  });

  it('is not shown on a page nobody is looking at', async () => {
    await setSettings({ reelReminderCount: 25 });
    focused = false;
    window.dispatchEvent(new Event('blur'));
    expect(show('c-4')).toEqual([false]);
    focused = true;
    window.dispatchEvent(new Event('focus'));
    await setSettings({ reelReminderCount: 0 });
  });
});

describe('breaks', () => {
  it('reminds over the feed after the grace period, banks no time, and reports an early end', async () => {
    const now = Date.now();
    await scrollTo(0);
    await tick(1500);
    await chrome.storage.local.set({
      'doomscroll:break': { startedAt: now - 10_000, endsAt: now + 10 * 60_000, interventionId: 'iv-accept' },
    });
    await tick(1100);
    expect(overlayRoot().textContent).toContain('You asked for a break');
    expect(dispatch({ type: 'PATTERN_REMINDER_READY' })).toEqual([false]);

    clickButton('End it');
    await tick(50);
    expect(sentOfType('END_BREAK').at(-1).payload).toEqual({ early: true });
    expect(overlayRoot()).toBeNull();
  });

  it('keeping the break leaves the feed', async () => {
    const now = Date.now();
    await chrome.storage.local.set({
      'doomscroll:break': { startedAt: now - 10_000, endsAt: now + 10 * 60_000, interventionId: 'iv-2' },
    });
    await tick(1100);
    const before = navigations.length;
    clickButton('Keep the break');
    await tick(50);
    expect(navigations.length).toBe(before + 1);
    await chrome.storage.local.set({ 'doomscroll:break': null });
    await tick(1100);
  });
});

describe('settings and storage failures', () => {
  it('keeps HUD metadata behind standard debug mode and erases it on wipe', async () => {
    const text = () => document.getElementById('reel-diag')?.shadowRoot?.textContent ?? '';
    try {
      await setSettings({ debugHud: false });
      await scrollTo(0);
      await tick(1000);
      await scrollTo(1);
      await setSettings({ debugHud: true });
      expect(text()).toContain('Doomscroll HUD');
      expect(text()).not.toContain('@creator_');

      await tick(1000);
      await scrollTo(0);
      expect(text()).toContain('@creator_1');
      await chrome.storage.local.set({ 'doomscroll:discardViewsBefore': Date.now() });
      expect(text()).not.toContain('@creator_');

      await setSettings({ debugHud: true, collectionMode: 'minimal' });
      await tick(1000);
      await scrollTo(1);
      expect(text()).toContain('Doomscroll HUD');
      expect(text()).not.toContain('@creator_');
    } finally {
      await setSettings({});
    }
  });

  it('pauses tracking while settings cannot be read, then recovers on retry', async () => {
    failSettingsReads = 2;
    await chrome.storage.local.set({ 'doomscroll:settings': { trackingEnabled: true } });
    await tick(50);
    expect(document.documentElement.getAttribute('data-reel-watch')).toBe('off');
    await tick(1100); // first retry fails too
    expect(document.documentElement.getAttribute('data-reel-watch')).toBe('off');
    await tick(2100); // backoff doubled; this one succeeds
    expect(failSettingsReads).toBe(0);
    expect(document.documentElement.getAttribute('data-reel-watch')).toBe('on');
  });

  it('still delivers the view and records the failure when the backup copy cannot be written', async () => {
    failPendingWrites = true;
    await scrollTo(1);
    await tick(3000);
    const before = logged().length;
    await scrollTo(2);
    await tick(50);
    failPendingWrites = false;
    expect(logged().length).toBe(before + 1);
    expect(storage['doomscroll:storageFailure']).toBeTruthy();
  });
});

describe('a page that writes its own Reel codes', () => {
  // Watches the first Reel for five seconds while `change` runs each second,
  // then puts the Reel back. Returns what was recorded for it.
  async function watchWhile(change) {
    await scrollTo(1);
    await tick(1100);
    const first = feed.children[0];
    const before = logged().length;
    change(first, 0);
    const from = Date.now();
    await scrollTo(0);
    for (let second = 1; second <= 5; second++) {
      window.dispatchEvent(new Event('wheel'));
      await tick(1000);
      change(first, second);
    }
    await scrollTo(1);
    await tick(50);
    const elapsed = Date.now() - from;
    first.setAttribute('data-reel-code', 'AAAAAAAAAAA');
    first.setAttribute('data-reel-code-src', 'fiber');
    const views = logged().slice(before).filter((e) => e.authorHandle === 'creator_0');
    return { views, elapsed };
  }

  it.each([
    ['markup', '<img src=x onerror=alert(1)>'], ['a formula', '=HYPERLINK("x")'], ['a path', '../../direct/inbox'],
    ['too long', 'A'.repeat(33)], ['too short', 'AAAAA'], ['other letters', 'ААААААААААА'], ['a line break', 'AAAAAAAAAAA\n'],
  ])('never records %s as a Reel code', async (_, code) => {
    const { views } = await watchWhile((el) => el.setAttribute('data-reel-code', code));
    expect(views.map((e) => e.reelShortcode)).toEqual(['creator_0|v0.mp4']);
  });

  it('ignores a well-formed code that the bridge did not mark', async () => {
    const { views } = await watchWhile((el) => {
      el.setAttribute('data-reel-code', 'FALSEREEL12');
      el.setAttribute('data-reel-code-src', 'page');
    });
    expect(views.map((e) => e.reelShortcode)).toEqual(['creator_0|v0.mp4']);
  });

  it('records at most the time that passed when the code keeps changing', async () => {
    const { views, elapsed } = await watchWhile((el, second) => el.setAttribute('data-reel-code', `FALSEREEL0${second}`));
    // A known limit: each believable code counts as another Reel.
    expect(views.length).toBeGreaterThan(1);
    expect(views.reduce((sum, e) => sum + e.watchDurationMs, 0)).toBeLessThanOrEqual(elapsed);
    for (const [i, view] of views.slice(1).entries()) expect(view.startedAt).toBeGreaterThanOrEqual(views[i].endedAt);
  });

  it('still records two views when two Reels carry the same false code', async () => {
    const second = feed.children[1];
    second.setAttribute('data-reel-code', 'FALSEREEL12');
    const before = logged().length;
    await watchWhile((el) => el.setAttribute('data-reel-code', 'FALSEREEL12'));
    await tick(1000);
    await scrollTo(2);
    await tick(50);
    second.setAttribute('data-reel-code', 'BBBBBBBBBBB');
    const both = logged().slice(before).filter((e) => e.reelShortcode === 'FALSEREEL12');
    expect(new Set(both.map((e) => e.authorHandle))).toEqual(new Set(['creator_0', 'creator_1']));
  });
});

describe('page lifecycle', () => {
  it('flushes the open view on pagehide and stops; resumes on a back-forward restore', async () => {
    await scrollTo(0);
    await tick(3000);
    const before = logged().length;
    const keysBefore = Object.keys(storage).filter((k) => k.startsWith('doomscroll:pendingView:')).length;
    window.dispatchEvent(new Event('pagehide'));
    // Inside the handler, before anything is awaited: an unloading page does
    // not run continuations, so both writes must already have been issued.
    expect(logged().length).toBe(before + 1);
    expect(Object.keys(storage).filter((k) => k.startsWith('doomscroll:pendingView:')).length).toBe(keysBefore + 1);
    await tick(50);
    const flushed = logged().slice(before);
    expect(flushed).toHaveLength(1);
    expect(flushed[0].watchDurationMs).toBeGreaterThanOrEqual(2500);

    await scrollTo(1);
    await tick(5000);
    await scrollTo(2);
    await tick(50);
    expect(logged().length).toBe(before + 1); // nothing while hidden

    const restore = new Event('pageshow');
    Object.defineProperty(restore, 'persisted', { value: true });
    window.dispatchEvent(restore);
    await tick(2100);
    await scrollTo(1);
    await tick(3000);
    await scrollTo(0);
    await tick(50);
    expect(logged().length).toBeGreaterThan(before + 1);
  });

  it('ignores a pageshow that is not a back-forward restore', async () => {
    const before = messageListeners.length;
    window.dispatchEvent(new Event('pageshow'));
    await tick(50);
    expect(messageListeners.length).toBe(before);
  });

  it('discards the open view, and closes any prompt, when the page moves to a private route', async () => {
    // Deliberate: nothing is recorded around Direct or account pages, at the
    // cost of the partly watched reel that was open when the user left.
    await scrollTo(1);
    await tick(3000);
    dispatch(intervention({ id: 'iv-private' }));
    expect(overlayRoot()).not.toBeNull();
    const before = logged().length;
    history.pushState({}, '', '/direct/inbox/');
    await tick(1100);
    await tick(5000);
    expect(logged().length).toBe(before);
    expect(overlayRoot()).toBeNull();
    expect(dispatch({ type: 'PATTERN_REMINDER_READY' })).toEqual([false]);

    history.pushState({}, '', '/reels/start/');
    await tick(1100);
    await tick(3000);
    await scrollTo(2);
    await tick(50);
    expect(logged().length).toBe(before + 1); // tracking resumes on return
  });
});

describe('layout change detection', () => {
  it('warns on the page when a video plays but no reel can be identified, and clears when it can', async () => {
    const notice = () => document.getElementById('reel-layout-notice');
    const stray = document.createElement('video');
    stray.getBoundingClientRect = () => ({ top: 0, bottom: H, height: H, width: 400, left: 0, right: 400, x: 0, y: 0, toJSON() {} });
    document.body.append(stray);
    await scrollTo(9); // no tracked reel at the midpoint
    await tick(3000);
    expect(notice()).toBeNull(); // not before five seconds
    await tick(3000);
    expect(notice()).not.toBeNull();
    expect(notice().shadowRoot.textContent).toContain('Reel identification is not working');

    await scrollTo(0);
    await tick(1100);
    expect(notice()).toBeNull();
    stray.remove();
  });
});
