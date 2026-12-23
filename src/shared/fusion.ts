import { looksHinglish } from './language.js';
import { captionSignals } from './caption.js';
import type { ClassifierInput } from './classifier.js';

export function hindiHint(value: string) {
  return /\p{Script=Devanagari}/u.test(value) || looksHinglish(value);
}

export function cleanSpeech(value: string) {
  const text = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (
    /^(?:thank(s| you)( for watching)?|you|subscribe|\[.*\]|\(.*\)|धन्यवाद|देखने के लिए धन्यवाद)[.! ।]*$/iu.test(
      text,
    ) ||
    (text.match(/\p{L}[\p{L}\p{M}]+/gu)?.length ?? 0) < 2 ||
    /(.{4,})\1{2}/iu.test(text)
  )
    return '';
  return text.slice(0, 350);
}

function words(value: string) {
  return (
    value
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  );
}

// Read each channel once. Suppress subtitle echoes and near-duplicates, and
// keep unrelated channels on separate lines to avoid creating new phrases.
export function fuseText(input: ClassifierInput, ocr: string, speech: string) {
  const { captionText, hashtags } = captionSignals(input.captionText, input.hashtags);
  const seen = new Set(words([captionText, ...hashtags].join(' ')));
  const sources: string[] = [];
  const kept: string[] = [];
  for (const [source, value] of [
    ['page', input.screenText],
    ['speech', speech],
    ['ocr', ocr],
  ] as const) {
    if (!value) continue;
    const tokens = new Set(words(value));
    if (
      source === 'ocr' &&
      [...tokens].filter((t) => /\p{L}/u.test(t) && t.length >= 2).length < 2
    )
      continue;
    const novel = [...tokens].filter((t) => !seen.has(t));
    if (!novel.length || (tokens.size >= 5 && novel.length / tokens.size < 0.2)) continue;
    const text = value.replace(/\s+/g, ' ').trim().slice(0, 320);
    if (!text) continue;
    kept.push(text);
    sources.push(source);
    for (const token of words(text)) seen.add(token);
  }
  return { screenText: kept.join('\n') || null, sources };
}

// Reserve space for every independent source even on very long captions.
export function balanceText(parts: string[], limit = 600) {
  const active = parts.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  let remaining = limit - Math.max(0, active.length - 1);
  const sizes = active.map(() => 0);
  const order = active
    .map((s, i) => ({ i, length: s.length }))
    .sort((a, b) => a.length - b.length);
  order.forEach(({ i, length }, k) => {
    const n = Math.min(length, Math.floor(remaining / (order.length - k)));
    sizes[i] = n;
    remaining -= n;
  });
  return active.map((s, i) => s.slice(0, sizes[i])).join(' ');
}
