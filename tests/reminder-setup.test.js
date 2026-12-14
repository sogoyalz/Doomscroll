// The reminder setup card: shown once, saves only what the person picked.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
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
