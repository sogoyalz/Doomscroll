// Someone updating from a version that saved less is asked before anything new is recorded.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

const SETTINGS = 'doomscroll:settings';
const NOTICE = 'doomscroll:dataNotice';
let store, onMessage, onInstalled, writes, failSet;
const openOptionsPage = vi.fn();
const event = () => ({ addListener() {}, removeListener() {}, hasListener: () => false });
vi.stubGlobal('chrome', {
  runtime: {
    id: 'ext', lastError: undefined, openOptionsPage, getURL: (path) => `chrome-extension://ext/${path}`,
    getManifest: () => ({ version: '1.9.2' }),
    onMessage: { addListener: (fn) => (onMessage ??= fn), removeListener() {} },
    onInstalled: { addListener: (fn) => (onInstalled = fn) }, onStartup: event(),
    sendMessage: ({ type, payload }) => new Promise((resolve) =>
      onMessage({ type, payload }, { id: 'ext', url: 'chrome-extension://ext/src/options/index.html' }, resolve)),
  },
  storage: {
    local: {
      get: vi.fn(async (keys) => keys === null ? structuredClone(store)
        : Object.fromEntries([keys].flat().filter((k) => k in store).map((k) => [k, structuredClone(store[k])]))),
      set: vi.fn(async (items) => {
        if (failSet?.(items)) throw new Error('disk full');
        writes.push(Object.keys(items)); Object.assign(store, structuredClone(items));
      }),
      remove: vi.fn(async (keys) => { for (const k of [keys].flat()) delete store[k]; }),
    },
    onChanged: event(),
  },
  alarms: { create: vi.fn(async () => {}), get: vi.fn(async () => undefined), clear: vi.fn(async () => true), onAlarm: event() },
  permissions: { contains: vi.fn(async () => false), onAdded: event() },
  tabs: { query: vi.fn(async () => []), sendMessage: vi.fn(async () => undefined), onRemoved: event() },
});
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
store = {}; writes = [];
await import('../src/background/index.ts');
const { getAllReelEvents, clearAllData } = await import('../src/background/db.ts');
const { practicesChangedSince } = await import('../src/shared/data-notice.ts');
const { Options } = await import('../src/options/Options.tsx');
const { Popup } = await import('../src/popup/Popup.tsx');

const send = (type, payload = {}) => chrome.runtime.sendMessage({ type, payload });
const view = (id) => {
  const startedAt = Date.now() - 60_000;
  return { id, reelShortcode: `code-${id}`, sessionId: 's', startedAt, endedAt: startedAt + 5000, watchDurationMs: 5000,
    captionText: 'Easy pasta recipe', hashtags: ['cooking'], audioName: null, authorHandle: 'someone' };
};
const watch = (id) => send('REEL_VIEW_LOGGED', view(id));
const update = async (previousVersion, settings) => {
  if (settings) store[SETTINGS] = settings;
  onInstalled({ reason: 'update', previousVersion });
  await send('GET_SESSIONS', { limit: 1 });
};
beforeEach(async () => {
  store = {}; writes = []; failSet = undefined;
  await clearAllData();
  openOptionsPage.mockClear();
});

it.each([
  ['1.3.0', true], ['1.0', true], ['1.9.1', true], ['1.9.1.7', true],
  ['1.9.2', false], ['1.9.2.1', false], ['1.10.0', false], ['2.0.0', false], [undefined, false], ['junk', false],
])('a change since %s: %s', (version, expected) => expect(practicesChangedSince(version)).toBe(expected));

describe('after an update from 1.3.0', () => {
  it.each([
    ['never opened Settings', undefined, true],
    ['had tracking on', { trackingEnabled: true, retentionDays: 90 }, true],
    ['had paused', { trackingEnabled: false, retentionDays: 30 }, false],
  ])('waits and opens Settings for someone who %s', async (_, settings, wasTracking) => {
    await update('1.3.0', settings);
    expect(store[NOTICE]).toEqual({ wasTracking });
    expect(store[SETTINGS].trackingEnabled).toBe(false);
    expect(writes.some((keys) => keys.includes(SETTINGS) && keys.includes(NOTICE))).toBe(true);
    expect(openOptionsPage).toHaveBeenCalledTimes(1);
    await watch('early');
    expect(await getAllReelEvents()).toHaveLength(0);
  });

  it('cannot be skipped with the ordinary switch', async () => {
    await update('1.3.0');
    expect(await send('UPDATE_SETTINGS', { trackingEnabled: true })).toMatchObject({ ok: false });
    expect(store[SETTINGS].trackingEnabled).toBe(false);
    // Other settings still work meanwhile.
    expect(await send('UPDATE_SETTINGS', { retentionDays: 7 })).toMatchObject({ ok: true, data: { retentionDays: 7 } });
  });

  it('keeps asking through later updates and remembers that tracking was on', async () => {
    await update('1.3.0');
    await update('1.9.2');
    await update('1.9.1');
    expect(store[NOTICE]).toEqual({ wasTracking: true });
    expect(store[SETTINGS].trackingEnabled).toBe(false);
  });

  it.each([
    ['keep', true, 'standard', 'Easy pasta recipe'],
    ['minimal', true, 'minimal', null],
  ])('%s: tracking goes on as chosen', async (choice, tracking, mode, caption) => {
    await update('1.3.0');
    expect((await send('ANSWER_DATA_NOTICE', { choice })).data).toMatchObject({ trackingEnabled: tracking, collectionMode: mode });
    expect(store[NOTICE]).toBeUndefined();
    await watch('after');
    const [saved] = await getAllReelEvents();
    expect(saved.captionText).toBe(caption);
  });

  it('off: stays off, and can be started later like any pause', async () => {
    await update('1.3.0');
    await send('ANSWER_DATA_NOTICE', { choice: 'off' });
    await watch('no');
    expect(await getAllReelEvents()).toHaveLength(0);
    expect(await send('UPDATE_SETTINGS', { trackingEnabled: true })).toMatchObject({ ok: true });
  });

  it('a view waiting since before the update is kept until the answer', async () => {
    const waiting = view('waiting');
    const key = 'doomscroll:pendingView:waiting';
    store[key] = { event: waiting, queuedAt: Date.now() };
    await update('1.3.0');
    expect(await watch('waiting')).toMatchObject({ ok: false });
    expect(store[key]).toBeDefined();
    await send('ANSWER_DATA_NOTICE', { choice: 'keep' });
    await vi.waitFor(async () => expect(await getAllReelEvents()).toHaveLength(1));
    expect(store[key]).toBeUndefined();
  });

  it('asks again when the choice could not be saved, and ignores an old card or a bad answer', async () => {
    await update('1.3.0');
    failSet = (items) => SETTINGS in items;
    expect(await send('ANSWER_DATA_NOTICE', { choice: 'keep' })).toMatchObject({ ok: false });
    failSet = undefined;
    expect(store[NOTICE]).toEqual({ wasTracking: true });
    for (const choice of ['yes', 'constructor', undefined])
      expect(await send('ANSWER_DATA_NOTICE', { choice })).toMatchObject({ ok: false });
    expect(store[SETTINGS].trackingEnabled).toBe(false);
    await send('ANSWER_DATA_NOTICE', { choice: 'off' });
    // A second Settings tab still shows the card.
    expect((await send('ANSWER_DATA_NOTICE', { choice: 'keep' })).data.trackingEnabled).toBe(false);
  });
});

it('asks nobody who installs now or already saw the full list', async () => {
  onInstalled({ reason: 'install' });
  await send('GET_SESSIONS', { limit: 1 });
  expect(store[NOTICE]).toBeUndefined();
  openOptionsPage.mockClear();
  await update('1.9.2', { trackingEnabled: true, retentionDays: 30 });
  expect(store[NOTICE]).toBeUndefined();
  expect(store[SETTINGS].trackingEnabled).toBe(true);
  expect(openOptionsPage).not.toHaveBeenCalled();
});

describe('what the person sees', { timeout: 20_000 }, () => {
  let host, root;
  const settle = () => new Promise((done) => setTimeout(done, 40));
  const show = async (component) => { await act(async () => { root.render(createElement(component)); await settle(); }); };
  const button = (name) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === name);
  const press = (name) => act(async () => { button(name).click(); await settle(); });
  // Waits for the page, not for a fixed time: a busy computer is slow, not wrong.
  const until = async (ready) => { for (let i = 0; i < 100 && !ready(); i++) await act(settle); };
  beforeEach(() => { host = document.body.appendChild(document.createElement('div')); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

  it('settings: says what is new before any button, instead of the new-install card', async () => {
    await update('1.3.0');
    await show(Options);
    await until(() => button('Continue tracking'));
    const text = host.textContent;
    for (const fact of ['now saves more than before', 'words shown in a Reel', 'the full caption', 'got its label', 'when a reminder was shown', 'creator name', 'nothing is sent anywhere']) {
      expect(text.indexOf(fact), fact).toBeGreaterThan(-1);
      expect(text.indexOf(fact), fact).toBeLessThan(text.indexOf('Continue tracking'));
    }
    expect(button('Start tracking')).toBeUndefined();
    expect(text).not.toContain('Choose your reminders');
    await press('Continue tracking');
    await until(() => !button('Continue tracking') && document.activeElement !== document.body);
    expect(host.textContent).not.toContain('now saves more than before');
    expect(document.activeElement.textContent).toContain('Tracking is on.');
    expect(store[SETTINGS].trackingEnabled).toBe(true);
  });

  it('settings: someone who saves no text is not told that captions are saved', async () => {
    await update('1.3.0', { trackingEnabled: true, retentionDays: 30, collectionMode: 'minimal' });
    await show(Options);
    await until(() => button('Continue tracking'));
    expect(host.textContent).not.toContain('words shown in a Reel');
    expect(host.textContent).toContain('You save no captions or creator names');
    expect(button('Continue, but save no captions or names')).toBeUndefined();
    await press('Continue tracking');
    await until(() => store[SETTINGS].trackingEnabled);
    expect(store[SETTINGS]).toMatchObject({ trackingEnabled: true, collectionMode: 'minimal' });
  });

  it('settings: a choice that could not be saved keeps the card and says so', async () => {
    await update('1.3.0');
    await show(Options);
    await until(() => button('Continue tracking'));
    failSet = (items) => SETTINGS in items;
    await press('Continue tracking');
    await until(() => host.textContent.includes('Couldn’t save'));
    expect(button('Continue tracking')).toBeDefined();
    expect(host.textContent).toContain('Couldn’t save your choice');
  });

  it('popup: points to Settings and does not resume by itself', async () => {
    await update('1.3.0');
    await show(Popup);
    await until(() => host.textContent !== 'Loading');
    expect(host.textContent).toContain('now saves more than before');
    openOptionsPage.mockClear();
    await press('See what changed');
    expect(openOptionsPage).toHaveBeenCalledTimes(1);
    expect(store[SETTINGS].trackingEnabled).toBe(false);
  });

  it('the card matches the privacy policy', () => {
    const policy = readFileSync('docs/privacy-1.9.2.md', 'utf8').replace(/\s+/g, ' ');
    expect(policy).not.toContain('deciding future personalized reminders');
    expect(policy).toContain('If you update from a version before 1.9.2, tracking waits');
    for (const kind of ['On-screen text', 'a longer version already present', 'Per-reel analysis', 'Reminder status', 'optional Reel limit', 'in session details and exports']) expect(policy).toContain(kind);
  });
});
