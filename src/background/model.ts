import { BUILD, ENGINE, MODEL_REVISION, SPEECH_REVISION } from '@shared/runtime.js';
import { modelText } from '@shared/model-labels.js';
import type { ClassifierInput } from '@shared/classifier.js';
import type { ClassificationResult } from '@shared/types.js';

export const CANCELLED = 'Model cancelled';
let creating: Promise<void> | undefined;
/** Rejects the running request, if any. */
let abort: (() => void) | undefined;

/**
 * Stops running image, sound and model work and frees its memory. The view
 * being read is still saved from its text, unless history was deleted or
 * tracking stopped, which the capture path checks before writing.
 */
export function cancelInference(): void {
  abort?.();
}

async function ensureDocument(): Promise<void> {
  if (await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: 'src/model/index.html',
      reasons: [chrome.offscreen.Reason.WORKERS],
      justification:
        'Run local classification, OCR and speech recognition without sending content to a server.',
    })
    .finally(() => {
      creating = undefined;
    });
  await creating;
}

export async function classifyWithModel(
  input: ClassifierInput,
  inspectInput?: (value: string) => void,
): Promise<ClassificationResult | null> {
  if (ENGINE.reads === 'english') {
    const english = await englishPart(input);
    if (!english) return null;
    input = english;
  }
  const text = modelText(input);
  if (!/\p{L}/u.test(text)) return null;
  if (ENGINE.reads === 'english-hindi') {
    const letters = text.match(/\p{L}/gu)!;
    const known = letters.filter((letter) => /[\p{Script=Latin}\p{Script=Devanagari}]/u.test(letter)).length;
    if (known / letters.length < 0.7) throw new Error('Unsupported model language');
  }
  inspectInput?.(text);
  return infer({ input }) as Promise<ClassificationResult | null>;
}

/** What an English-only engine may read: null when there is no text, an error when there is no English. */
async function englishPart(input: ClassifierInput): Promise<ClassifierInput | null> {
  // Route independent channels separately. Non-Latin speech must not
  // disable an English caption or OCR line. Rules still see the full input.
  const original = modelText(input);
  if (/(?!\p{Script=Latin})\p{L}/u.test(original)) {
    const independent = (part: string) => !/(?!\p{Script=Latin})\p{L}/u.test(part);
    const filtered = {
      ...input,
      captionText:
        input.captionText && independent(input.captionText) ? input.captionText : null,
      screenText: input.screenText?.split('\n').filter(independent).join('\n') || null,
      hashtags: input.hashtags.filter(independent),
    };
    if ((modelText(filtered).match(/[A-Za-z]{3,}/g)?.length ?? 0) >= 3) input = filtered;
    else throw new Error('Insufficient independent English text');
  }
  const text = modelText(input);
  const letters = text.match(/\p{L}/gu) ?? [];
  if (!letters.length) return null;
  const latin = letters.filter((letter) => /\p{Script=Latin}/u.test(letter)).length;
  if (latin / letters.length < 0.7) throw new Error('Unsupported model language');
  if (chrome.i18n?.detectLanguage) {
    const language = await chrome.i18n.detectLanguage(text);
    if (language.isReliable && language.languages[0]?.language !== 'en')
      throw new Error('Unsupported model language');
  }
  return input;
}

export async function recognizeMedia(
  media: import('@shared/media.js').MediaSample,
) {
  return infer({ media }) as Promise<{
    report: import('@shared/media.js').MediaReport;
    ocr: string;
    speech: string;
  }>;
}

async function infer(request: object): Promise<unknown> {
  const revision = 'media' in request ? SPEECH_REVISION : MODEL_REVISION;
  const requestId = crypto.randomUUID();
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      ensureDocument().then(() => {
        if (cancelled) throw new Error(CANCELLED);
        return chrome.runtime.sendMessage({
          target: 'doomscroll-model',
          build: BUILD,
          revision,
          requestId,
          ...request,
        });
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Model timeout')),
          'media' in request ? 35000 : 20000,
        );
      }),
      new Promise<never>((_, reject) => {
        abort = () => reject(new Error(CANCELLED));
      }),
    ]);
    if (!response?.ok)
      throw new Error(response?.error ?? 'Local model unavailable (no response)');
    if (
      response.build !== BUILD ||
      response.revision !== revision ||
      response.requestId !== requestId
    )
      throw new Error('Mismatched inference response');
    return response.data;
  } catch (error) {
    cancelled = true;
    // Stop timed-out work so it cannot build an unbounded inference queue.
    await chrome.offscreen.closeDocument().catch(() => undefined);
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    abort = undefined;
  }
}
