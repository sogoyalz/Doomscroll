// Adversarial synthetic observations. Eligibility is distinct from delivery.
import { describe, expect, it } from 'vitest';
import { clusterReels } from '../src/shared/similarity.ts';
import { RepetitionWindow } from '../src/shared/repetition.ts';

const caption = 'monsoon floods close mountain roads';
function feed() {
  const detector = new RepetitionWindow();
  let i = 0;
  function add(overrides = {}, documentId = 'tabA', gap = 120_000) {
    const startedAt = ++i * 1_000;
    return detector.observe({
      id: String(i),
      sessionId: 'sessionA',
      startedAt,
      endedAt: startedAt + 900,
      reelShortcode: 'source' + i,
      captionText: caption,
      screenText: null,
      hashtags: [],
      ...overrides,
    }, documentId, gap);
  }
  function repeat(n, overrides) {
    return Array.from({ length: n }, () => add(overrides));
  }
  return { add, repeat, detector };
}

describe('immediate repetition evidence boundaries', () => {
  it.each([
    'Double tap if you agree',
    'Drop a ❤️ in the comments below',
    'Watch till the end and let me know in the comments',
    'swipe right for more content',
    'Real. Watch until the end. Literally me. Follow for more. Wait for it. What do you think?',
    '#mountains #monsoon #floods #roads @weatherreport',
    '💔💔💔',
    'news news news',
    'Part 2',
  ])('ignores repeated boilerplate or weak text (%s)', (captionText) => {
    const attempts = feed().repeat(8, { captionText, hashtags: ['floods', 'monsoon'], audioName: caption });
    expect(attempts.some(row => row.eligible)).toBe(false);
  });

  it('does not combine partial windows across document, session or worker boundaries', () => {
    const { add, repeat, detector } = feed();
    repeat(4);
    expect(add({}, 'tabB').eligible).toBe(false);
    repeat(4);
    expect(add({ sessionId: 'sessionB' }).eligible).toBe(false);
    repeat(4);
    detector.clear();
    expect(add().eligible).toBe(false);
    expect(feed().add().eligible).toBe(false);
  });

  it('does not bridge long gaps, overlapping views or out-of-order deliveries', () => {
    for (const t of [126_000, 4_500, 500]) {
      const { repeat, add } = feed();
      repeat(4);
      expect(add({ startedAt: t, endedAt: t + 900 }).eligible).toBe(false);
    }
  });

  it('requires a current, fresh identity even if older rows support the pattern', () => {
    for (const changed of [{ captionText: 'night sky telescope setup' }, { captionText: null },
      { reelShortcode: 'source1' }, { reelShortcode: 'author|file' }]) {
      const { repeat, add } = feed();
      expect(repeat(5).map(row => row.eligible)).toEqual([false, false, false, false, true]);
      expect(add(changed).eligible).toBe(false);
    }
  });

  it('never counts replay as another distinct exposure', () => {
    const { repeat, add } = feed();
    repeat(3);
    expect(add({ reelShortcode: 'source1' }).eligible).toBe(false);
    expect(add().eligible).toBe(false);
  });

  it('tolerates one missing caption, counts screen text and requires support within six', () => {
    const { repeat, add } = feed();
    repeat(4);
    add({ captionText: null });
    expect(add({ captionText: null, screenText: 'Mountain roads close after monsoon floods' }).eligible).toBe(true);
    add({ captionText: null });
    expect(add().eligible).toBe(false);
  });

  it('bounds the evidence and does not return identifiers, raw words or vectors', () => {
    const row = feed().repeat(100).at(-1);
    expect(row.observations).toBeLessThanOrEqual(6);
    expect(JSON.stringify(row)).not.toMatch(/source|monsoon|tabA|sessionA|vector/);
  });
});

it('does not promote repeated engagement requests to a session theme', () => {
  for (const captionText of ['Watch until the end', 'What do you think?', 'Double tap if you agree']) {
    expect(clusterReels(Array(6).fill({ captionText, hashtags: [] })) ?? []).toEqual([]);
  }
});

it('requires more than a shared two-word slogan', () => {
  expect(feed().repeat(6, { captionText: 'limited offer' }).some(r => r.eligible)).toBe(false);
});
