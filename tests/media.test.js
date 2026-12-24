import { expect, it } from 'vitest';
import { validSample } from '../src/shared/media.ts';
import { clampNewReelEvent } from '../src/shared/pending-views.ts';

it('accepts bounded local samples and rejects remote or oversized media', () => {
  const audio = 'unavailable';
  expect(validSample({ audio, frame: 'data:image/jpeg;base64,AA==' })).toBe(true);
  expect(validSample({ audio, frame: 'https://example.com/frame' })).toBe(false);
  expect(validSample({ audio, frame: 'data:image/jpeg;base64,' + 'A'.repeat(400001) })).toBe(
    false,
  );
  expect(validSample({ audio: 'sampled', pcm: 'A'.repeat(80000) })).toBe(false);
  expect(validSample({ audio: 'sampled', pcm: 'A'.repeat(85336) })).toBe(true);
  expect(validSample({ audio: 'sampled', pcm: 'A'.repeat(230000) })).toBe(false);
  expect(validSample({ audio, pcm: 'A'.repeat(80000) })).toBe(false);
});

it('keeps transient samples out of the durable pending view', () => {
  const copy = clampNewReelEvent({
    id: 'test',
    sessionId: 'test',
    startedAt: 1,
    endedAt: 500,
    watchDurationMs: 499,
    reelShortcode: 'test',
    hashtags: [],
    captionText: null,
    audioName: null,
    authorHandle: null,
    media: { frame: 'data:image/jpeg;base64,AA==' },
  });
  expect(copy).not.toHaveProperty('media');
});
