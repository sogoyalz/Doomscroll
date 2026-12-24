// Synthetic tensors only. Arguments are pinned ResNet-18 and CLIP vision ONNX files.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
const hashes = [
  'd0e940707b362ca39ff0597cacac534daf40871f17b19c01c5bf2c314c2635b0',
  '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299',
];
for (const [i, file] of process.argv.slice(2).entries()) {
  const model = readFileSync(file);
  if (createHash('sha256').update(model).digest('hex') !== hashes[i])
    throw Error('Wrong model');
  const browser = await chromium.launch({ channel: 'chromium', headless: true });
  try {
    const page = await browser.newPage();
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://bench.invalid') return route.abort();
      if (url.pathname === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<title>Local benchmark</title>',
        });
      if (url.pathname === '/weights') {
        const offset = Number(url.searchParams.get('offset'));
        return route.fulfill({ body: model.subarray(offset, offset + 4194304) });
      }
      if (!/^\/ort[\w.-]+\.(wasm|mjs)$/.test(url.pathname)) return route.abort();
      return route.fulfill({
        path: resolve('node_modules/onnxruntime-web/dist' + url.pathname),
        contentType: url.pathname.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
      });
    });
    await page.goto('https://bench.invalid/');
    console.log(
      i,
      await page.evaluate(async (size) => {
        const ort = await import('/ort.wasm.min.mjs');
        ort.env.wasm.numThreads = 1;
        const weights = new Uint8Array(size);
        for (let offset = 0; offset < size; offset += 4194304)
          weights.set(
            new Uint8Array(await (await fetch('/weights?offset=' + offset)).arrayBuffer()),
            offset,
          );
        const t = performance.now();
        const session = await ort.InferenceSession.create(weights, {
          executionProviders: ['wasm'],
        });
        const init = performance.now() - t;
        const pixels = new ort.Tensor(
          'float32',
          Float32Array.from({ length: 3 * 224 * 224 }, (_, j) => (j % 255) / 255),
          [1, 3, 224, 224],
        );
        const times = [];
        for (let n = 0; n < 5; n++) {
          const start = performance.now();
          const outputs = await session.run({ [session.inputNames[0]]: pixels });
          times.push(Math.round(performance.now() - start));
          for (const tensor of Object.values(outputs)) tensor.dispose();
        }
        const heapMiB = Math.round(performance.memory.usedJSHeapSize / 1048576);
        await session.release();
        return { init: Math.round(init), times, heapMiB };
      }, model.length),
    );
  } finally {
    await browser.close();
  }
}
