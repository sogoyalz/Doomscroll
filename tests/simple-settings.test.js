// Settings has one place per reminder: the setup card or the controls, never both.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.ts';

let settings, stored, root, host;
vi.stubGlobal('chrome', {
  runtime: { getManifest: () => ({ version: '0' }), onMessage: { addListener() {}, removeListener() {} },
    sendMessage: vi.fn(async ({ type, payload }) => {
      if (type === 'UPDATE_SETTINGS') settings = { ...settings, ...payload };
      return { ok: true, data: type.endsWith('_SETTINGS') ? settings : [] };
    }) },
  storage: { local: {
    get: vi.fn(async (keys) => Object.fromEntries([keys].flat().filter((k) => k in stored).map((k) => [k, stored[k]]))),
    set: vi.fn(async (values) => { Object.assign(stored, values); }) },
  onChanged: { addListener() {}, removeListener() {} } },
  permissions: { contains: vi.fn(async () => false), request: vi.fn(async () => false) },
});
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const { Options } = await import('../src/options/Options.tsx');
const { REMINDER_SETUP_KEY } = await import('../src/options/ReminderSetup.tsx');

const settle = () => new Promise((done) => setTimeout(done, 20));
const open = async (change) => {
  settings = { ...DEFAULT_SETTINGS, trackingEnabled: true, ...change };
  await act(async () => { root.render(createElement(Options)); await settle(); });
};
const button = (name) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === name);
const press = (name) => act(async () => { button(name).click(); await settle(); });
const label = (text) => [...host.querySelectorAll('label')].filter((l) => l.textContent.includes(text));
const heading = (text) => [...host.querySelectorAll('h2')].find((h) => h.textContent.trim() === text);
const pick = (text, value) => act(async () => {
  const select = label(text)[0].querySelector('select');
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
});

beforeEach(() => {
  stored = {};
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it('shows the setup card or the reminder controls, never both, and moves focus between them', async () => {
  await open();
  expect(heading('Choose your reminders')).toBeDefined();
  expect(heading('Reminders')).toBeUndefined();
  for (const control of ['Remind me after', 'Remind me once I reach', 'Show reminders']) expect(label(control)).toHaveLength(0);

  await press('Not now');
  expect(heading('Choose your reminders')).toBeUndefined();
  for (const control of ['Remind me after', 'Remind me once I reach', 'Show reminders']) expect(label(control)).toHaveLength(1);
  expect(document.activeElement).toBe(heading('Reminders'));

  await press('Walk me through choosing reminders');
  expect(heading('Reminders')).toBeUndefined();
  expect(document.activeElement).toBe(heading('Choose your reminders'));
});

it('switching the last reminder off leaves the controls where they are', async () => {
  await open({ timeReminderMinutes: 15 });
  await pick('Remind me after', '0');
  expect(settings.timeReminderMinutes).toBe(0);
  expect(heading('Choose your reminders')).toBeUndefined();
  expect(label('Remind me after')).toHaveLength(1);
  expect(stored[REMINDER_SETUP_KEY]).toMatchObject({ choice: 'saved' });
});

it('looking at Settings is not recorded as a choice', async () => {
  await open({ timeReminderMinutes: 15 });
  expect(stored[REMINDER_SETUP_KEY]).toBeUndefined();
});

it('offers one test button, for the place reminders are set to appear', async () => {
  await open({ timeReminderMinutes: 15 });
  expect(button('Test reminder on the Instagram page')).toBeDefined();
  expect(button('Test desktop notification')).toBeUndefined();
  await pick('Show reminders', 'desktop');
  expect(button('Test reminder on the Instagram page')).toBeUndefined();
  await press('Test desktop notification');
  expect(host.textContent).toContain('Allow the notification permission when prompted');
  expect(host.textContent).toContain('Until then, reminders appear on the Instagram page.');
});

it('has three groups and keeps the rest, including the technical export, under Advanced', async () => {
  await open({ timeReminderMinutes: 15 });
  const advanced = host.querySelector('details.advanced');
  expect(advanced.open).toBe(false);
  expect([...host.querySelectorAll('h2')].filter((h) => !advanced.contains(h)).map((h) => h.textContent))
    .toEqual(['You’re set up. Tracking has started.', 'Reminders', 'Tracking and your data', 'What you watched']);
  expect(advanced.contains(heading('Categories worth flagging'))).toBe(true);
  expect(advanced.contains(button('Export detection log'))).toBe(true);
  expect(advanced.contains(button('Export reels'))).toBe(false);
  // Why a Reel has no label is said without pressing anything.
  expect(host.textContent).toContain('Some Reels stay “Unknown”');
});

it('folds the unproven reminder away, marked as experimental, in both places', async () => {
  const folded = () => [...host.querySelectorAll('details')].find((d) => d.querySelector('summary').textContent === 'Experimental: personalized reminder');
  await open();
  expect(folded().open).toBe(false);
  expect(folded().contains(label('Turn on once there is enough history')[0])).toBe(true);
  await press('Not now');
  expect(folded().open).toBe(false);
  expect(folded().contains(label('Allow Doomscroll to interrupt me')[0])).toBe(true);
  // The limits stay in sight.
  for (const control of ['Remind me after', 'Remind me once I reach']) expect(label(control)[0].closest('details')).toBeNull();
});

it('stays open for someone who uses it, also right after they switch it off', async () => {
  await open({ interventionEnabled: true });
  const toggle = () => label('Allow Doomscroll to interrupt me')[0].querySelector('input');
  expect(toggle().closest('details').open).toBe(true);
  await act(async () => { toggle().click(); await settle(); });
  expect(settings.interventionEnabled).toBe(false);
  expect(toggle().closest('details').open).toBe(true);
});
