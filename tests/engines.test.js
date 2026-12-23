// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { archiveName, engineOf, textModel, TEXT_MODELS } from '../scripts/lib/build-variant.mjs';
import { sourceId } from '../scripts/lib/build-id.mjs';
import { ENGINES, engineName, isModelEngine } from '../src/shared/engines.ts';
import { modelResult, TONE_LABELS, TOPIC_LABELS } from '../src/shared/model-labels.ts';
import { describeEvent } from '../src/shared/analysis.ts';
import { sourceOutcomes } from '../src/shared/provenance.ts';
import { byMeaning, shares } from '../src/model/engines/meaning.ts';
import { once } from '../src/model/engines/engine.ts';

describe('engine descriptions', () => {
  it('match the pinned files the build downloads and checks', () => {
    expect(Object.keys(TEXT_MODELS)).toEqual(Object.keys(ENGINES));
    for (const [key, engine] of Object.entries(ENGINES)) {
      const pinned = textModel(key);
      expect([engine.folder, engine.revision]).toEqual([pinned.folder, pinned.revision]);
      expect(Object.keys(pinned.files)).toContain('onnx/model_quantized.onnx');
    }
    expect(new Set(Object.values(ENGINES).map((e) => e.id)).size).toBe(Object.keys(ENGINES).length);
  });
  it('recognise saved rows of every engine, and never the word lists', () => {
    for (const engine of Object.values(ENGINES)) expect(isModelEngine(engine.id)).toBe(true);
    for (const other of ['local-rules', '', undefined, null, 'toString']) expect(isModelEngine(other)).toBe(false);
    expect(engineName('e5-small-q8-describe-v1')).toBe('E5 Small');
    expect(engineName(undefined)).toBe('DeBERTa'); // rows from before the engine was saved
  });
});

describe('choosing the engine of a build', () => {
  it('keeps today’s engine unless another one is asked for by name in a model build', () => {
    expect(engineOf({})).toBe('nli');
    expect(engineOf({ DOOMSCROLL_MODEL: '1' })).toBe('nli');
    expect(engineOf({ DOOMSCROLL_MODEL: '1', DOOMSCROLL_ENGINE: 'e5' })).toBe('e5');
    expect(() => engineOf({ DOOMSCROLL_ENGINE: 'e5' })).toThrow(/needs DOOMSCROLL_MODEL=1/);
    for (const name of ['E5', 'other', 'toString']) expect(() => engineOf({ DOOMSCROLL_MODEL: '1', DOOMSCROLL_ENGINE: name })).toThrow(/must be one of/);
  });
  it('gives the other engine its own file name and build ID, and leaves the default ones alone', () => {
    expect(archiveName('1.0.0', true)).toBe('doomscroll-1.0.0-model.zip');
    expect(archiveName('1.0.0', true, 'e5')).toBe('doomscroll-1.0.0-model-e5.zip');
    expect(sourceId(undefined, 'e5')).not.toBe(sourceId(undefined, 'nli'));
    expect(sourceId(undefined, 'e5')).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe('comparing meanings', () => {
  // Made-up directions: one axis per topic, and one for "nothing in particular".
  const names = [...Object.values(TOPIC_LABELS), 'nothing in particular'];
  const axis = (i) => names.map((_, k) => (k === i ? 1 : 0));
  const embed = (caption) => vi.fn(async (text) => {
    const i = names.findIndex((name) => text === `This text is about ${name}.`);
    return i < 0 ? caption : axis(i);
  });

  it('ranks shares that add up to one', () => {
    const ranked = shares([0.8, 0.6], ['a', 'b'], [[0, 1], [1, 0]]);
    expect(ranked.labels).toEqual(['b', 'a']);
    expect(ranked.scores[0] + ranked.scores[1]).toBeCloseTo(1);
  });
  it('names the nearest topic, never a tone, and reads each label once', async () => {
    const read = embed(axis(names.indexOf(TOPIC_LABELS.food)));
    const engine = byMeaning(read);
    const { topic, tone } = await engine.score('made up');
    expect(tone).toBeNull();
    expect(modelResult(topic, tone, ENGINES.e5)).toMatchObject({
      category: 'food', details: { topic: 'food', tone: null, engine: 'e5-small-q8-describe-v1', status: 'classified' },
    });
    await engine.score('made up again');
    expect(read).toHaveBeenCalledTimes(names.length + 2);
  });
  it('says nothing when two topics are equally near, or no subject is nearest', async () => {
    const [food, travel] = [TOPIC_LABELS.food, TOPIC_LABELS.travel].map((l) => axis(names.indexOf(l)));
    for (const caption of [food.map((x, i) => Math.SQRT1_2 * (x + travel[i])), axis(names.length - 1)]) {
      const { topic, tone } = await byMeaning(embed(caption)).score('made up');
      expect(modelResult(topic, tone, ENGINES.e5)).toMatchObject({ category: 'neutral', confidence: 0, details: { topic: null, status: 'uncertain' } });
    }
  });
  it('tries to load again after a failed load', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('missing')).mockResolvedValue('ready');
    const get = once(load);
    await expect(get()).rejects.toThrow('missing');
    expect(await Promise.all([get(), get()])).toEqual(['ready', 'ready']);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it('ignores a tone score from an engine that is not trusted with tone', () => {
    const sure = (label) => ({ labels: [label, 'other'], scores: [0.99, 0.01] });
    expect(modelResult(sure(TOPIC_LABELS.food), sure(TONE_LABELS.angry), ENGINES.e5)).toMatchObject({ category: 'food', details: { tone: null } });
  });
});

describe('history from either engine', () => {
  it.each(Object.values(ENGINES).map((e) => e.id))('is explained with the engine that made it: %s', (engine) => {
    const event = {
      id: 'x', captionText: 'made up words', hashtags: [], audioName: null, subtags: [], category: 'food', categoryConfidence: 0.7,
      classificationDetails: { topic: 'food', tone: null, engine, status: 'classified' },
      audit: { semantic: 'ran', topic: 'food', tone: null },
    };
    expect(describeEvent(event)).toMatchObject({ engine, topic: 'food', status: 'classified' });
    expect(sourceOutcomes(event).modelContributed).toBe(true);
  });
});

describe('what each engine may read', () => {
  const hindi = { captionText: 'आज घर पर पनीर बनाया', hashtags: [], audioName: null };
  const client = async (key) => {
    vi.resetModules();
    vi.stubGlobal('__DOOMSCROLL_ENGINE__', key);
    vi.doMock('../src/shared/runtime.ts', async (original) => ({ ...(await original()), ENGINE: ENGINES[key], MODEL_REVISION: ENGINES[key].revision }));
    return import('../src/background/model.ts');
  };
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      offscreen: { hasDocument: vi.fn().mockResolvedValue(true), closeDocument: vi.fn().mockResolvedValue() },
      runtime: { sendMessage: vi.fn(async (m) => ({ ok: true, build: m.build, revision: m.revision, requestId: m.requestId, data: 'read' })) },
    });
  });
  it('sends Hindi to an engine that reads every script, with that engine’s revision', async () => {
    const { classifyWithModel } = await client('e5');
    expect(await classifyWithModel(hindi)).toBe('read');
    expect(chrome.runtime.sendMessage.mock.calls[0][0].revision).toBe(ENGINES.e5.revision);
    expect(await classifyWithModel({ ...hindi, captionText: '🎉 123' })).toBeNull();
  });
  it('sends English and Hindi to the smaller engine, and nothing it has no words for', async () => {
    const { classifyWithModel } = await client('e5-mini');
    expect(await classifyWithModel(hindi)).toBe('read');
    expect(await classifyWithModel({ ...hindi, captionText: 'paneer at home, my friend in 東京 asked' })).toBe('read');
    chrome.runtime.sendMessage.mockClear();
    for (const captionText of ['வீட்டில் சமைத்த உணவு', '東京でラーメンを食べた', 'сегодня готовим дома'])
      await expect(classifyWithModel({ ...hindi, captionText })).rejects.toThrow('Unsupported model language');
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
  });
  it('keeps Hindi from the English engine', async () => {
    const { classifyWithModel } = await client('nli');
    await expect(classifyWithModel(hindi)).rejects.toThrow(/English/);
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
  });
});
