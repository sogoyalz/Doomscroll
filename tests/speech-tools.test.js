import { expect, it } from 'vitest';
import { shortenWhisper } from '../scripts/lib/shorten-whisper.mjs';
import { distance, kept, score, spread, words } from '../scripts/lib/speech-score.mjs';

const field = (id, body) => Buffer.concat([Buffer.from([id * 8 + 2, body.length]), body]);
const text = (id, value) => field(id, Buffer.from(value));
const step = (inputs, output, type) => field(1, Buffer.concat([...inputs.map((i) => text(1, i)), text(2, output), text(4, type)]));
const model = (...nodes) => Buffer.concat([Buffer.from([8, 8]), field(7, Buffer.concat([...nodes, text(2, 'graph')])), text(2, 'maker')]);
const add = step(['sound', 'embed_positions.weight'], 'placed', 'Add');

it('makes the position table follow the length of the sound, and changes nothing else', () => {
  const before = model(step(['x'], 'sound', 'Conv'), add, step(['placed'], 'y', 'Relu'));
  const after = shortenWhisper(before).toString('latin1');
  const order = ['Conv', 'Shape', 'Gather', 'Slice', 'Add', 'Relu', 'window_dim', 'maker'].map((w) => (w === 'window_dim' ? after.lastIndexOf(w) : after.indexOf(w)));
  expect(order.every((at, i) => at > (order[i - 1] ?? -1))).toBe(true);
  // The table is still read, but only by the step that cuts it.
  expect(after.split('embed_positions.weight')).toHaveLength(2);
  expect(after.startsWith('\b\b')).toBe(true);
});

it('refuses a model it does not know', () => {
  expect(() => shortenWhisper(model(step(['x'], 'y', 'Conv')))).toThrow('found 0');
  expect(() => shortenWhisper(model(add, add))).toThrow('found 2');
});

it('compares words, not spelling habits', () => {
  expect(words("Um, OKAY — it's 25 <LAUGH> gonna")).toEqual(['ok', 'its', 'twenty', 'five', 'going', 'to']);
  expect(distance(['a', 'b', 'c'], ['a', 'x', 'c', 'd'])).toBe(2);
  expect(distance(['a', 'b'], [])).toBe(2);
});

it('counts a refused English clip as every word lost, and any words from another language as a mistake', () => {
  const clean = (t) => t.trim();
  const answer = { language: 'en', english: 0.7, quiet: 0.2, text: ' a good meal ' };
  expect(kept(answer, clean)).toBe('a good meal');
  expect(kept({ ...answer, language: 'hi' }, clean)).toBe('');
  expect(kept(answer, clean, { english: 0.8 })).toBe('');
  expect(kept(answer, clean, { quiet: 0.1 })).toBe('');
  expect(kept({ ...answer, sure: -1 }, clean, { sure: -0.5 })).toBe('');
  // A limit is used instead of the likeliest language, not as well as it.
  expect(kept({ ...answer, language: 'hi', english: 0.3 }, clean, { english: 0.2 })).toBe('a good meal');
  // Nearly called silence, but English is clearly the language.
  const hushed = { ...answer, language: 'unknown', languages: { en: 0.9, hi: 0.1 } };
  expect(kept(hushed, clean)).toBe('');
  expect(kept(hushed, clean, { share: 0.5 })).toBe('a good meal');
  expect(kept(hushed, clean, { top: 1 })).toBe('a good meal');
  expect(kept({ ...hushed, languages: { en: 0.4, hi: 0.6 } }, clean, { top: 1 })).toBe('');
  expect(kept(hushed, clean, { share: 0.5, quiet: 0.1 })).toBe('');
  expect(kept({ ...hushed, languages: { hi: 1 } }, clean, { share: 0.5 })).toBe('');
  const clips = [
    { file: '1', group: 'english', text: 'a good meal' },
    { file: '2', group: 'english', text: 'some more words here' },
    { file: '3', group: 'hindi', text: '' },
  ];
  const [today, other] = score(clips, { today: { 1: 'a good meal', 2: 'some more words', 3: '' }, other: { 1: 'a good meal', 2: '', 3: 'made up' } });
  expect(today.english).toMatchObject({ error: 100 / 7, change: 0, lost: 0 });
  expect(other.english.error).toBeCloseTo(400 / 7);
  expect(other.english.change).toBeCloseTo(300 / 7);
  expect(other.english.lost).toBe(1);
  expect([today.hindi.worded, other.hindi.worded]).toEqual([0, 1]);
});

it('gives the same spread every time', () => {
  const rows = [{ wrong: 1, before: 0, total: 5 }, { wrong: 0, before: 0, total: 5 }, { wrong: 2, before: 3, total: 5 }];
  expect(spread(rows)).toEqual(spread(rows));
  expect(spread(rows)[0]).toBeLessThanOrEqual(0);
});
