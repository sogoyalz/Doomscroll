import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { fromEvent, effective, UNKNOWN_REASONS } from '../src/shared/content-contract.ts';
import { summarize } from '../src/shared/content-summary.ts';
import { ContentInsights, correct, LabelCorrection, WHY_UNKNOWN } from '../src/options/ContentInsights.tsx';
import fixtures from './fixtures/content/contract-v3.json';

const items = () => fixtures.map(({ event }) => ({ record: fromEvent(event), watchMs: event.watchDurationMs, reelShortcode: event.reelShortcode }));
const base = items()[0];
const withTopic = (topic, change = {}) => ({ ...base, ...change, record: { ...base.record, automatic: { ...base.record.automatic, topic: { status: 'known', group: 'living', topic, secondary: [], score: null, calibrated: false, ...change.decision } } } });
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0);

describe('totals', () => {
  it('put every view and every watched second in exactly one row of each table', () => {
    const list = items(), s = summarize(list);
    expect(s.views).toBe(list.length);
    for (const axis of [s.topic, s.tone, s.format, s.language]) {
      expect(sum([...axis.known, ...axis.unknown], 'views')).toBe(s.views);
      expect(sum([...axis.known, ...axis.unknown], 'watchMs')).toBe(s.watchMs);
      expect(axis.knownViews + axis.unknownViews).toBe(s.views);
    }
  });
  it('keep secondary topics out of the topic totals', () => {
    const s = summarize([withTopic('food', { decision: { secondary: ['travel', 'travel', 'food'] } }), withTopic('travel')]);
    expect(s.topic.known.map((r) => [r.key, r.views])).toEqual([['food', 1], ['travel', 1]]);
    expect(s.alsoAbout).toEqual([{ key: 'travel', views: 1 }]);
  });
  it('count a Reel seen twice as two views of one Reel, and say when a Reel has no ID', () => {
    const s = summarize([withTopic('food', { reelShortcode: 'AAAAAAAA' }), withTopic('food', { reelShortcode: 'AAAAAAAA' }), withTopic('food', { reelShortcode: 'unknown|' })]);
    expect(s).toMatchObject({ views: 3, uniqueReels: 1, unidentified: 1 });
  });
  it('keep a broad answer apart from a specific one', () => {
    expect(summarize([withTopic(null)]).topic.known[0].key).toBe('group:living');
  });
  it('use the correction, and count it once', () => {
    const fixed = { ...base, record: { ...base.record, correction: correct(base.record, { topic: 'travel' }) } };
    const s = summarize([fixed, base]);
    expect(s.corrected).toBe(1);
    expect(s.topic.known.map((r) => r.key).sort()).toEqual(['food', 'travel']);
  });
});

describe('one correction', () => {
  it('changes only the chosen axis', () => {
    const record = { ...base.record, correction: correct(base.record, { topic: 'travel' }) };
    expect(effective(record).topic).toMatchObject({ topic: 'travel', group: 'living' });
    expect(effective(record).tone).toEqual(base.record.automatic.tone);
    const both = { ...record, correction: correct(record, { tone: 'unsure' }) };
    expect(effective(both).topic.topic).toBe('travel');
    expect(effective(both).tone).toEqual({ status: 'unknown', reason: 'person-unsure' });
  });
});

describe('the page', () => {
  let host, root;
  beforeEach(() => { globalThis.IS_REACT_ACT_ENVIRONMENT = true; host = document.body.appendChild(document.createElement('div')); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  const show = (element) => act(() => root.render(element));
  const pick = (index, value) => act(async () => {
    const box = host.querySelectorAll('select')[index];
    box.value = value; box.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const undo = () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Undo');

  it('says so when there is nothing yet', () => {
    show(createElement(ContentInsights, { summary: summarize([]) }));
    expect(host.textContent).toContain('Nothing recorded yet');
  });
  it('lists unknown views apart, with a reason in words, and never calls them neutral', () => {
    show(createElement(ContentInsights, { summary: summarize(items()) }));
    expect(host.textContent).toContain('Unknown: 7');
    expect(host.textContent).toContain('Not looked at when this was saved');
    expect(host.textContent).toContain('Labels describe the Reels, not you.');
    expect(host.textContent).not.toMatch(/neutral|productive|NaN|undefined/i);
    for (const reason of UNKNOWN_REASONS) expect(WHY_UNKNOWN[reason]).toBeTruthy();
  });
  it('saves on choosing, undoes one step and keeps the keyboard in place', async () => {
    let record = base.record;
    const onChange = vi.fn(async (correction) => { record = { ...record, correction }; draw(); });
    const draw = () => root.render(createElement(LabelCorrection, { record, title: 'Pasta', onChange }));
    show(createElement(LabelCorrection, { record, title: 'Pasta', onChange }));
    expect(undo()).toBeUndefined();
    await pick(0, 'travel');
    expect(host.querySelector('[role=status]').textContent).toContain('Saved.');
    expect(effective(record).topic.topic).toBe('travel');
    await pick(1, 'sad');
    await act(async () => undo().click());
    expect(effective(record)).toMatchObject({ topic: { topic: 'travel' }, tone: base.record.automatic.tone });
    expect(undo()).toBeUndefined();
    expect(document.activeElement).toBe(host.querySelector('select'));
  });
  it('says when saving failed and offers no undo', async () => {
    show(createElement(LabelCorrection, { record: base.record, title: 'Pasta', onChange: async () => { throw new Error('full'); } }));
    await pick(0, 'travel');
    expect(host.querySelector('[role=status]').textContent).toContain('Nothing was changed');
    expect(undo()).toBeUndefined();
    expect(host.querySelector('select').value).toBe('food');
  });
});

it('stays out of the extension until it is wired in on purpose', () => {
  for (const file of ['src/options/Options.tsx', 'src/options/main.tsx', 'src/popup/Popup.tsx', 'src/background/index.ts']) {
    expect(readFileSync(file, 'utf8')).not.toMatch(/ContentInsights|content-summary/);
  }
});
