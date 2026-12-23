import { createSerialQueue } from '@shared/serial.js';

// Run synchronous WASM off the extension renderer. Only one request owns a
// worker at a time, and tearing down the document also cancels timed-out work.
const serial = createSerialQueue();
let worker: Worker | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;
function release() {
  worker?.terminate();
  worker = undefined;
}
function infer(message: unknown) {
  clearTimeout(idle);
  const instance = (worker ??= new Worker(new URL('./inference.ts', import.meta.url), {
    type: 'module',
  }));
  return new Promise<unknown>((resolve, reject) => {
    instance.onerror = instance.onmessageerror = () => {
      release();
      reject(new Error('Inference worker failed'));
    };
    instance.onmessage = (event) => {
      instance.onmessage = null;
      idle = setTimeout(release, 60000);
      resolve(event.data);
    };
    instance.postMessage(message);
  });
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.target !== 'doomscroll-model' || sender.id !== chrome.runtime.id || sender.tab)
    return false;
  void serial(() => infer(message)).then(respond, () =>
    respond({ ok: false, error: 'Local inference unavailable' }),
  );
  return true;
});
