// The reminder setup card: shown once, saves only what the person picked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.ts';

vi.mock('@shared/desktop-notification.js', () => ({ showDesktopNotification: vi.fn() }));

const { needsReminderSetup, readReminderSetup, ReminderSetup } = await import('../src/options/ReminderSetup.tsx');

describe('when the setup card appears', () => {
  it('appears for a new install, where both reminders ship off', () => {
    expect(DEFAULT_SETTINGS.interventionEnabled).toBe(false);
    expect(DEFAULT_SETTINGS.timeReminderMinutes).toBe(0);
    expect(needsReminderSetup(DEFAULT_SETTINGS, null)).toBe(true);
  });

  it('stays away once a choice, including "not now", was recorded', () => {
    expect(needsReminderSetup(DEFAULT_SETTINGS, { decidedAt: 1, choice: 'skipped' })).toBe(false);
    expect(needsReminderSetup(DEFAULT_SETTINGS, { decidedAt: 1, choice: 'saved' })).toBe(false);
  });

  it('never nags someone who already turned a reminder on in Settings', () => {
    expect(needsReminderSetup({ ...DEFAULT_SETTINGS, timeReminderMinutes: 15 }, null)).toBe(false);
    expect(needsReminderSetup({ ...DEFAULT_SETTINGS, interventionEnabled: true }, null)).toBe(false);
    expect(needsReminderSetup({ ...DEFAULT_SETTINGS, reelReminderCount: 25 }, null)).toBe(false);
  });

  it('treats a damaged record as no record', () => {
    for (const bad of [undefined, null, 'x', {}, { decidedAt: 'now', choice: 'saved' }, { decidedAt: Infinity, choice: 'saved' }, { decidedAt: 1, choice: 'yes' }]) {
      expect(readReminderSetup(bad)).toBeNull();
    }
    expect(readReminderSetup({ decidedAt: 5, choice: 'skipped', extra: 1 })).toEqual({ decidedAt: 5, choice: 'skipped' });
  });
});

describe('the card itself', () => {
  const render = (settings = DEFAULT_SETTINGS) =>
    renderToStaticMarkup(createElement(ReminderSetup, {
      settings, patch: async () => {}, requestNotifications: async () => true, onDone: async () => {},
    }));

  it('starts with nothing selected, so saving untouched turns nothing on', () => {
    const html = render();
    expect(html).toMatch(/<option value="0" selected="">No time reminder<\/option>/);
    expect(html).not.toMatch(/<input type="checkbox" checked=""/);
    expect(html).toContain('Keep reminders off');
  });

  it('explains both kinds, the week of history and how to turn them off', () => {
    const html = render();
    expect(html).toContain('Time reminder');
    expect(html).toContain('Personalized content reminder');
    expect(html).toContain('about a week');
    expect(html).toMatch(/turn off either reminder at any time/);
  });

  it('keeps the channel the person already chose', () => {
    expect(render({ ...DEFAULT_SETTINGS, reminderChannel: 'desktop' })).toMatch(/type="radio" name="setup-channel" checked=""[^>]*\/?> ?As desktop|checked=""\/>\s*As desktop/);
  });

  it('reopened, starts from the reminders already set, so saving cannot switch them off', () => {
    const html = render({ ...DEFAULT_SETTINGS, timeReminderMinutes: 30, interventionEnabled: true });
    expect(html).toMatch(/<option value="30" selected="">30 minutes<\/option>/);
    expect(html).toMatch(/<input type="checkbox" checked=""/);
    expect(html).toContain('Save my reminders');
  });
});

describe('choices that are not saved yet', () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let host, root, patch;
  const show = (settings) => act(async () => root.render(createElement(ReminderSetup, {
    settings: { ...DEFAULT_SETTINGS, ...settings }, patch, requestNotifications: async () => true, onDone: async () => {},
  })));
  const note = () => host.querySelector('.setup-unsaved').textContent;
  const click = (find) => act(async () => find.click());
  const button = (text) => [...host.querySelectorAll('button')].find((b) => b.textContent === text);
  const chooseMinutes = (value) => act(async () => {
    const select = host.querySelector('select');
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  beforeEach(async () => {
    patch = vi.fn(async () => {});
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await show();
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

  it('offers the same times as the setting below, one minute included', () => {
    expect([...host.querySelector('select').options].map((o) => o.textContent)).toEqual(
      ['No time reminder', '1 minute', '5 minutes', '10 minutes', '15 minutes', '30 minutes', '60 minutes']);
  });

  it('are announced until they are saved or put back', async () => {
    expect(note()).toBe('');
    await chooseMinutes('1');
    expect(note()).toBe('Not saved yet. Click “Save my reminders” to use these choices.');
    expect(patch).not.toHaveBeenCalled();
    await chooseMinutes('0');
    expect(note()).toBe('');
    await chooseMinutes('1');
    await click(button('Save my reminders'));
    expect(patch).toHaveBeenCalledWith(expect.objectContaining({ timeReminderMinutes: 1 }));
    await show({ timeReminderMinutes: 1 });
    expect(note()).toBe('');
  });

  it('name the right button when a reminder is being turned off', async () => {
    await show({ timeReminderMinutes: 5 });
    await chooseMinutes('0');
    expect(note()).toContain('“Keep reminders off”');
  });

  it('do not undo a time set in the section below while the card is open', async () => {
    await click(host.querySelector('input[type=checkbox]'));
    await show({ timeReminderMinutes: 1 });
    expect(host.querySelector('select').value).toBe('1');
    await click(button('Save my reminders'));
    expect(patch).toHaveBeenCalledWith(expect.objectContaining({ timeReminderMinutes: 1, repetitionEnabled: true }));
  });
});
