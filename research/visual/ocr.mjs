// The recognizer and data files the experimental build uses, run in Node.
import { mkdirSync, copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createWorker, OEM } from 'tesseract.js';
import { loadModule } from '../../scripts/lib/sheet.mjs';

export const { confidentText, keepNearWhite, PAGE_MODE, readFrame } = await loadModule('src/shared/reading.ts');

/** The language files of scripts/prepare-model.mjs, straight from node_modules. */
function languages() {
  const to = resolve('.dev/visual/ocr');
  mkdirSync(to, { recursive: true });
  for (const l of ['eng', 'hin']) copyFileSync(`node_modules/@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`, `${to}/${l}.traineddata.gz`);
  return to;
}

/** Runs `work(reader, job)` over all jobs with at most three recognizers. */
export async function withReaders(jobs, work, count = 3) {
  const langPath = languages();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(count, jobs.length) }, async () => {
    const worker = await createWorker(['eng', 'hin'], OEM.LSTM_ONLY, { langPath, cacheMethod: 'none' });
    const read = async (image, mode) => {
      await worker.setParameters({ tessedit_pageseg_mode: mode });
      return (await worker.recognize(image, {}, { text: true, blocks: true })).data;
    };
    try {
      while (next < jobs.length) await work(read, jobs[next++]);
    } finally {
      await worker.terminate();
    }
  }));
}

/** Exactly what the experimental build does: blocks first, then scattered words on near-white pixels. */
export const shipped = (read, asIs, nearWhite) => readFrame(async (look) => read(look === 'blocks' ? asIs : await nearWhite(), PAGE_MODE[look]));
