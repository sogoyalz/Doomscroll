import { expect, it } from 'vitest';
import { createHistoryQueue } from '../src/background/history-queue.ts';

it('allows captures between batches without overtaking a pause or deletion', async () => {
  const { enqueue, yieldToCaptures } = createHistoryQueue();
  const order = [];
  const prune = enqueue(async () => {
    order.push('first');
    await yieldToCaptures();
    order.push('last');
  });
  const submit = (name, live) => enqueue(async () => { order.push(name); }, live);
  await Promise.all([prune, submit('pending copy', true), submit('view', true),
    submit('pause', false), submit('later view', true)]);
  expect(order).toEqual(['first', 'pending copy', 'view', 'last', 'pause', 'later view']);
});

it('isolates failed captures and bounds work admitted between commits', async () => {
  const { enqueue, yieldToCaptures } = createHistoryQueue();
  let attempts = 0;
  const prune = enqueue(async () => {
    await yieldToCaptures();
    expect(attempts).toBe(8);
  });
  const saves = Array.from({ length: 12 }, () => enqueue(async () => {
    if (++attempts === 1) throw new Error('refused');
  }, true));
  const outcomes = await Promise.allSettled(saves);
  await prune;
  expect(outcomes.filter(x => x.status === 'rejected')).toHaveLength(1);
  expect(attempts).toBe(12);
});
