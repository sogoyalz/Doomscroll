// Nothing is recorded before the person agrees: the settings page and the popup say so.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { coverageReport } from '../src/shared/analysis.ts';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.ts';

let settings, days, sent, failUpdate, root, host;
const openOptionsPage = vi.fn();
let reports = () => ({ tuning: { totalReels: 2, neutralReels: 0 }, authors: { authors: [], unattributed: 0 }, coverage: coverageReport([
  { captionText: 'Easy pasta recipe for dinner', hashtags: ['cooking'], audioName: null, authorHandle: 'a' },
  { captionText: '', hashtags: [], audioName: null, authorHandle: 'b' },
]) });
const reply = (type, payload) => {
  if (type === 'GET_HISTORY_REPORTS') return reports();
  if (type === 'GET_SETTINGS') return settings;
  if (type === 'UPDATE_SETTINGS') { if (failUpdate) throw new Error('worker asleep'); settings = { ...settings, ...payload }; return settings; }
  if (type === 'GET_STATS') return days;
  return [];
};
vi.stubGlobal('chrome', {
  runtime: { openOptionsPage, getManifest: () => ({ version: '0' }), onMessage: { addListener() {}, removeListener() {} },
    sendMessage: vi.fn(async ({ type, payload }) => {
      sent.push([type, payload]);
      try { return { ok: true, data: reply(type, payload) }; } catch (error) { return { ok: false, error: error.message }; }
    }) },
  storage: { local: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}) }, onChanged: { addListener() {}, removeListener() {} } },
  permissions: { contains: vi.fn(async () => false) },
  tabs: { query: vi.fn(async () => []) },
});
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const { Options } = await import('../src/options/Options.tsx');
const { Popup } = await import('../src/popup/Popup.tsx');

const day = { date: '2026-12-01', totalReels: 4, sustainedReels: 4, totalMinutes: 3, longestBingeMs: 1, categoryBreakdown: { food: 4 } };
const show = async (component) => {
  await act(async () => { root.render(createElement(component)); });
  await act(async () => { await new Promise((done) => setTimeout(done, 20)); });
};
const button = (name) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === name);
const press = async (name) => { await act(async () => { button(name).click(); await new Promise((done) => setTimeout(done, 20)); }); };
beforeEach(() => {
  settings = { ...DEFAULT_SETTINGS }; days = []; sent = []; failUpdate = false;
  openOptionsPage.mockClear();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it('settings: says what will be saved before the button, and starts only when it is pressed', async () => {
  await show(Options);
  const text = host.textContent;
  for (const fact of ['Nothing is recorded until you start', 'which Reels you watched', 'creator name', 'Nothing is sent anywhere', '30 days'])
    expect(text.indexOf(fact), fact).toBeGreaterThan(-1);
  expect(text.indexOf('creator name')).toBeLessThan(text.indexOf('Start tracking'));
  expect(text).not.toContain('Tracking has started');
  // One question at a time: reminders come after this.
  expect(text).not.toContain('Choose your reminders');
  expect(sent.some(([type]) => type === 'UPDATE_SETTINGS')).toBe(false);
  await press('Start tracking');
  expect(sent.filter(([type]) => type === 'UPDATE_SETTINGS')).toEqual([['UPDATE_SETTINGS', { trackingEnabled: true }]]);
  expect(button('Start tracking')).toBeUndefined();
  expect(host.textContent).toContain('Tracking has started');
  expect(host.textContent).toContain('Choose your reminders');
  expect(document.activeElement.id).toBe('welcome');
});

it('settings: keeps asking when the choice could not be saved', async () => {
  await show(Options);
  failUpdate = true;
  await press('Start tracking');
  expect(button('Start tracking')).toBeDefined();
  expect(host.textContent).toContain('Couldn’t save that setting');
});

it('settings: someone with history who paused is not asked again', async () => {
  days = [day];
  await show(Options);
  expect(button('Start tracking')).toBeUndefined();
});

it('popup: a new install is sent to Settings, where it says what is saved', async () => {
  await show(Popup);
  expect(host.textContent).toContain('Tracking is off');
  expect(host.textContent).not.toContain('Tracking is paused');
  await press('Start tracking');
  expect(openOptionsPage).toHaveBeenCalledTimes(1);
  expect(sent.some(([type]) => type === 'UPDATE_SETTINGS')).toBe(false);
});

it('popup: a pause can still be ended there', async () => {
  days = [day];
  await show(Popup);
  expect(host.textContent).toContain('Tracking is paused');
  await press('Resume tracking');
  expect(settings.trackingEnabled).toBe(true);
  expect(openOptionsPage).not.toHaveBeenCalled();
});

it('the listed data matches the privacy policy', () => {
  const policy = readFileSync('docs/privacy-1.9.2.md', 'utf8');
  for (const kind of ['Caption text, hashtags, audio track name', 'On-screen text', 'Focused watch duration', 'Creator handle']) expect(policy).toContain(kind);
  expect(policy).toMatch(/nothing is recorded until you\s+press \*\*Start tracking\*\*/i);
});

it('settings: a history report that fails says so, and asking again works', async () => {
  settings = { ...settings, trackingEnabled: true };
  await show(Options);
  const real = reports;
  reports = () => { throw new Error('worker asleep'); };
  await press('Why no label?');
  expect(host.querySelector('[role=alert]').textContent).toContain('worker asleep');
  reports = real;
  await press('Why no label?');
  expect(host.querySelector('[role=alert]')).toBeNull();
  expect(host.textContent).toContain('1 of 2 Reels got a label.');
  expect(host.textContent).toContain('1 had no caption, hashtags or sound name to read.');
  expect(button('Check again')).toBeDefined();
});
