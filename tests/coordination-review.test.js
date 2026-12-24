import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getInterventionLog, clearAllData } from '../src/background/db.ts';
import { endReminder, maybeIntervene, recordOutcome } from '../src/background/intervene.ts';
import { tickBudget } from '../src/background/time-reminder.ts';
import { NOTIFICATION_HEALTH_KEY } from '../src/shared/notification-health.ts';
import { TIME_REMINDER_KEY } from '../src/shared/time-reminder.ts';
import { SETTINGS_KEY } from '../src/shared/settings.ts';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.ts';

const settings = {
  ...DEFAULT_SETTINGS,
  trackingEnabled: true,
  repetitionEnabled: true,
  interventionEnabled: true,
  timeReminderMinutes: 1,
};
const cold = { detected: false, category: null, streak: 0, windowCount: 0, recentCount: 0 };
const personal = {
  detected: true,
  category: 'sad',
  streak: 20,
  windowCount: 20,
  recentCount: 5,
  share: 1,
  ratio: 4,
};
let store;
let now;
let prompts;

beforeEach(async () => {
  await clearAllData();
  now = Date.now();
  store = {
    [SETTINGS_KEY]: settings,
    [TIME_REMINDER_KEY]: {
      limitMinutes: 1,
      spentMs: 59000,
      targetMs: 60000,
      lastEnd: now - 1000,
      delivered: false,
      reminderId: null,
    },
  };
  prompts = [];
  globalThis.chrome = {
    storage: {
      local: {
        get: async (keys) => Object.fromEntries([keys].flat().map((key) => [key, store[key]])),
        set: vi.fn(async (values) => Object.assign(store, values)),
        remove: async (keys) => [keys].flat().forEach((key) => delete store[key]),
      },
    },
    tabs: {
      sendMessage: vi.fn(async (tab, message, target) => {
        if (message.type.endsWith('_READY')) return true;
        prompts.push({ tab, message, target });
        return message.type === 'INTERVENE' ? { ok: true, data: { shown: true } } : true;
      }),
    },
  };
});

const repeat = (at = now, options = settings) =>
  maybeIntervene(cold, options, 'session', 12, at, 'doc-A', true);
const time = () => tickBudget(13, now - 1000, now, now, 'doc-B');
const health = () => store[NOTIFICATION_HEALTH_KEY];

describe('reminder arbitration under the worker’s serialized delivery order', () => {
  it('keeps time due when repetition wins and prevents cross-tab escalation', async () => {
    expect(await repeat()).toBe('notify');
    await time();
    await maybeIntervene(personal, settings, 'session', 13, now + 1000, 'doc-B', false);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toMatchObject({
      tab: 12,
      target: { documentId: 'doc-A' },
      message: { type: 'INTERVENE', payload: { level: 'notify', category: null } },
    });
    expect(store[TIME_REMINDER_KEY].delivered).toBe(false);
    expect(health().decisions.time.reason).toBe('cooling-down');
    expect(health().decisions.pattern.reason).toBe('cooling-down');
    expect(await getInterventionLog()).toHaveLength(1);
  });

  it('keeps repetition silent when a due timer wins, including a different document', async () => {
    await time();
    expect(await repeat()).toBeNull();
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toMatchObject({
      tab: 13,
      target: { documentId: 'doc-B' },
      message: { type: 'SHOW_TIME_REMINDER' },
    });
    expect(health().decisions.repetition.reason).toBe('cooling-down');
    expect(await getInterventionLog()).toHaveLength(0);
  });

  it('records one gentle reminder through final dismissal and rejects late duplicate endings', async () => {
    await repeat();
    const { id } = (await getInterventionLog())[0];
    await recordOutcome(id, 'bypassed', now + 1000);
    expect(await endReminder(id, 'cancelled', 'reminders-off', now + 2000)).toBe(false);
    expect(await repeat(now + 1000 * 60 * 12)).toBeNull();
    expect(prompts).toHaveLength(1);
    expect(health().deliveries.repetition).toMatchObject({ state: 'dismissed', ref: id });
    expect(health().totals).toEqual({ requested: 1, rendered: 1, dismissed: 1 });
  });

  it('delivers no automatic prompt while paused and spends no session allowance', async () => {
    const paused = { ...settings, remindersPausedUntil: now + 60_000 };
    store[SETTINGS_KEY] = paused;
    await repeat(now, paused);
    await time();
    expect(prompts).toHaveLength(0);
    expect(await repeat(now + 61_000)).toBe('notify');
  });

  it('never escalates an immediate match even with a long streak when personal is off', async () => {
    expect(
      await maybeIntervene(
        personal,
        { ...settings, interventionEnabled: false },
        'session',
        12,
        now,
        'doc-A',
        true,
      ),
    ).toBe('notify');
    expect(health().deliveries.repetition.state).toBe('rendered');
    expect(health().deliveries.pattern).toBeUndefined();
  });
});

it('does not resend an already rendered timer after the delivered write fails', async () => {
  let failed = false;
  chrome.storage.local.set.mockImplementation(async (values) => {
    if (!failed && values[TIME_REMINDER_KEY]?.delivered === true) {
      failed = true;
      throw new Error('simulated write failure');
    }
    Object.assign(store, values);
  });
  await time().catch((error) => expect(error.message).toContain('simulated write failure'));
  expect(failed).toBe(true);
  expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
  expect(health().deliveries.time.state).toBe('rendered');
  await tickBudget(13, now, now + 1000, now + 1000, 'doc-B');
  expect(prompts).toHaveLength(1);
});

it('keeps the earlier delivery cooldown when a same-kind escalation fails', async () => {
  const gentle = { ...personal, streak: 5, windowCount: 5 };
  expect(await maybeIntervene(gentle, settings, 'session', 12, now, 'doc-A')).toBe('notify');
  chrome.tabs.sendMessage.mockResolvedValueOnce({ ok: true, data: { shown: false } });
  expect(
    await maybeIntervene(personal, settings, 'session', 12, now + 1000, 'doc-A'),
  ).toBeNull();
  await tickBudget(13, now, now + 2000, now + 2000, 'doc-B');
  expect(prompts).toHaveLength(1);
  expect(health().decisions.time.reason).toBe('cooling-down');
});

it('uses eligible repetition when a personal detection has earned no intervention', async () => {
  const tooShort = { ...personal, streak: 3, windowCount: 3, recentCount: 3 };
  expect(await maybeIntervene(tooShort, settings, 'session', 12, now, 'doc-A', true)).toBe(
    'notify',
  );
  expect(health().deliveries.repetition.state).toBe('rendered');
  expect(health().deliveries.pattern).toBeUndefined();
});

it('selects only the earned personal level when both signals qualify', async () => {
  expect(await maybeIntervene(personal, settings, 'session', 12, now, 'doc-A', true)).toBe(
    'block',
  );
  expect(health().deliveries.pattern.state).toBe('rendered');
  expect(health().deliveries.repetition).toBeUndefined();
  expect(prompts).toHaveLength(1);
});

it('keeps an ambiguous rendered timer from repeating after both persistence attempts fail', async () => {
  chrome.storage.local.set.mockImplementation(async values => {
    if (values[TIME_REMINDER_KEY]?.delivered) throw new Error('persistent quota error');
    Object.assign(store, values);
  });
  await expect(time()).rejects.toThrow('persistent quota error');
  await tickBudget(13, now, now + 1000, now + 1000, 'doc-B');
  expect(prompts).toHaveLength(1);
  expect(health().deliveries.time.state).toBe('rendered');
});

describe('a limit the person set is not lost', () => {
  it('waits one minute after an automatic reminder, not ten', async () => {
    expect(await repeat()).toBe('notify');
    const at = (ms) => tickBudget(13, now + ms - 1000, now + ms, now + ms, 'doc-B');
    vi.useFakeTimers({ now, toFake: ['Date'] });
    try {
      vi.setSystemTime(now + 59_000);
      await at(59_000);
      expect(store[TIME_REMINDER_KEY].delivered).toBe(false);
      vi.setSystemTime(now + 61_000);
      await at(61_000);
      expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
      expect(prompts.at(-1).message.type).toBe('SHOW_TIME_REMINDER');
      // The automatic ones still keep their full distance from it.
      expect(await repeat(now + 62_000)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets the time limit follow the Reel limit after one minute, not ten', async () => {
    store[TIME_REMINDER_KEY] = { ...store[TIME_REMINDER_KEY], spentMs: 60_000 };
    store['doomscroll:lastReminder'] = { kind: 'count', id: 'reels', at: now - 59_000 };
    await time();
    expect(prompts).toHaveLength(0);
    store['doomscroll:lastReminder'].at = now - 60_000;
    await tickBudget(13, now, now + 1000, now + 1000, 'doc-B');
    expect(prompts.map((p) => p.message.type)).toEqual(['SHOW_TIME_REMINDER']);
    expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
  });

  it('asks again when the worker stopped before hearing the answer', async () => {
    // What a stopped worker leaves behind: reserved, never answered.
    store[TIME_REMINDER_KEY] = { ...store[TIME_REMINDER_KEY], spentMs: 60_000, reminderId: 'interrupted' };
    store['doomscroll:lastReminder'] = { kind: 'time', id: 'interrupted', at: now - 14_000 };
    await time();
    expect(prompts).toHaveLength(0);
    store['doomscroll:lastReminder'].at = now - 15_000;
    await tickBudget(13, now, now + 1000, now + 1000, 'doc-B');
    expect(prompts.map((p) => p.message.id)).toEqual(['interrupted']);
    expect(store[TIME_REMINDER_KEY].delivered).toBe(true);
  });

  it('honours an answer to a reminder whose delivery was never written down', async () => {
    const { respondToTimer } = await import('../src/background/time-reminder.ts');
    store[TIME_REMINDER_KEY] = { ...store[TIME_REMINDER_KEY], spentMs: 60_000, reminderId: 'interrupted' };
    expect(await respondToTimer('another', 'snooze')).toBe(false);
    expect(await respondToTimer('interrupted', 'snooze')).toBe(true);
    expect(store[TIME_REMINDER_KEY]).toMatchObject({ targetMs: 60_000 + 5 * 60_000, delivered: false, reminderId: null });
    expect(await respondToTimer('interrupted', 'snooze')).toBe(false);
  });
});
