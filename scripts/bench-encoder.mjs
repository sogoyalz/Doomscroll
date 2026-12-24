// How long a text model takes inside Chrome (roadmap B12, step 7).
//
//   node scripts/bench-encoder.mjs --models FOLDER [--model multilingual-e5-small] [--nli public/models] [--views 60] [--session JSON] [--runtime graphics]
//
// Runs one model in a worker of a plain local page, on the same single-thread
// WASM runtime the experimental extension uses. Made-up captions only. The
// page can reach nothing but this script's own server. Measures this computer:
// load time, time per caption, and memory of all browser processes. It says
// nothing about quality.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { cpus, totalmem } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { checkFiles, pinnedEncoders } from './lib/encoder.mjs';
import { fail, flagsOf } from './lib/prediction-run.mjs';
import { loadModule } from './lib/sheet.mjs';

const flag = flagsOf(process.argv.slice(2));
const nli = flag('--nli');
const folder = resolve(nli ?? flag('--models') ?? fail('--models or --nli must name a folder'));
const views = Number(flag('--views', 60));
/** Settings for the runtime, for example '{"enableCpuMemArena":false}'. */
const session = JSON.parse(flag('--session', '{}'));
const { MODEL_ID, TOPIC_LABELS, TONE_LABELS } = await loadModule('src/shared/model-labels.ts');
const id = nli ? MODEL_ID : flag('--model', 'multilingual-e5-small');
const spec = nli
  ? { prefix: '', ...JSON.parse(readFileSync(new URL('./model-assets.json', import.meta.url), 'utf8')) }
  : pinnedEncoders()[id] ?? fail('unknown model');
try { checkFiles(join(folder, id), spec.files); } catch (error) { fail(error.message); }

const parts = ['made up caption about cooking pasta at home', 'ghar pe banaya paneer butter masala, recipe comments mein', 'दोस्तों के साथ पहाड़ों की यात्रा',
  'five tips for your first internship interview', 'last over of the match was unreal', 'my cat refuses to move from the keyboard'];
/** Short, medium and long captions in turn, as captions really vary in length. */
const captions = Array.from({ length: views }, (_, i) => Array.from({ length: [1, 3, 8][i % 3] }, (_, j) => parts[(i + j) % parts.length]).join('. ') + ` ${i}`);

/** The extension ships the runtime without graphics card support. `graphics` is the larger one it used before. */
const plain = flag('--runtime', 'plain') === 'plain';
const page = '<!doctype html><title>Local benchmark</title>';
const worker = `
import { env, pipeline } from '/lib/transformers.js';
env.allowRemoteModels = false; env.allowLocalModels = true; env.localModelPath = '/models/'; env.useBrowserCache = false;
Object.assign(env.backends.onnx.wasm, { numThreads: 1, proxy: false, wasmPaths: '/ort/' });
onmessage = async ({ data: { id, nli, prefix, captions, topics, tones, session } }) => {
  try {
    const started = performance.now();
    const model = await pipeline(nli ? 'zero-shot-classification' : 'feature-extraction', id, { dtype: 'q8', device: 'wasm', session_options: session });
    const loadMs = performance.now() - started;
    postMessage({ loaded: true });
    await new Promise((done) => setTimeout(done, 1500));
    const times = [];
    for (const text of captions) {
      const t = performance.now();
      if (nli) for (const labels of [topics, tones]) await model(text, labels, { hypothesis_template: 'This text is about {}.', multi_label: false });
      else await model(prefix + text, { pooling: 'mean', normalize: true });
      times.push(performance.now() - t);
    }
    postMessage({ loadMs, times });
  } catch (error) { postMessage({ error: String(error) }); }
};`;
const roots = { '/models/': folder, '/ort/': resolve('node_modules/onnxruntime-web/dist') };
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.html': 'text/html' };
const library = readFileSync('node_modules/@huggingface/transformers/dist/transformers.web.js', 'utf8')
  .replace(/(from\s*)"onnxruntime-web\/webgpu"/g, `$1"/ort/${plain ? 'ort.wasm.min.mjs' : 'ort.webgpu.min.mjs'}"`).replace(/(from\s*)"onnxruntime-common"/g, '$1"/common/index.js"');
const server = createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://local').pathname));
  const send = (type, body) => { response.writeHead(200, { 'content-type': type }); response.end(body); };
  if (path === '/') return send('text/html', page);
  if (path === '/worker.js') return send('text/javascript', worker);
  if (path === '/lib/transformers.js') return send('text/javascript', library);
  const root = Object.keys({ ...roots, '/common/': 1 }).find((r) => path.startsWith(r));
  const file = root && join(roots[root] ?? resolve('node_modules/onnxruntime-common/dist/esm'), path.slice(root.length));
  if (!file || !existsSync(file)) { response.writeHead(404); return response.end(); }
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(response);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--user-agent=doomscroll-encoder-bench'] });
/** Resident memory of this browser's own processes, in MB. */
const memory = () => {
  const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').map((l) => l.trim().split(/\s+/));
  const own = new Set([String(process.pid)]);
  for (let size = 0; size !== own.size;) { size = own.size; for (const [pid, parent] of rows) if (own.has(parent)) own.add(pid); }
  own.delete(String(process.pid));
  return Math.round(rows.filter(([pid]) => own.has(pid)).reduce((s, r) => s + Number(r[2]), 0) / 1000);
};
try {
  const tab = await browser.newPage();
  const outside = [];
  await tab.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : (outside.push(1), route.abort())));
  await tab.goto(origin);
  const before = memory();
  let peak = before;
  let peakLoading = before;
  let loaded = false;
  const timer = setInterval(async () => {
    const now = memory();
    peak = Math.max(peak, now);
    if (!loaded) peakLoading = Math.max(peakLoading, now);
    loaded ||= await tab.evaluate(() => window.loaded === true).catch(() => true);
  }, 150);
  const result = await tab.evaluate((message) => new Promise((done) => {
    const w = new Worker('/worker.js', { type: 'module' });
    w.onmessage = ({ data }) => { if (data.loaded) window.loaded = true; else done(data); };
    w.onerror = (event) => done({ error: event.message });
    w.postMessage(message);
  }), { id, nli: Boolean(nli), prefix: spec.prefix, captions, topics: Object.values(TOPIC_LABELS), tones: Object.values(TONE_LABELS), session });
  clearInterval(timer);
  await new Promise((done) => setTimeout(done, 1500));
  const after = memory();
  if (result.error) fail(result.error);
  const sorted = [...result.times].sort((a, b) => a - b);
  const at = (q) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]);
  console.log(JSON.stringify({
    model: id, revision: spec.revision, browser: browser.version(), computer: `${cpus()[0].model}, ${Math.round(totalmem() / 2 ** 30)} GB`,
    runtime: `WASM${plain ? ' without graphics support' : ''}, one thread, in a worker`, captions: views, loadMs: Math.round(result.loadMs), firstMs: Math.round(result.times[0]),
    medianMs: at(0.5), p95Ms: at(0.95), slowestMs: at(1), browserMemoryMB: { before, peakLoading, peak, after }, blockedOutsideRequests: outside.length,
  }, null, 2));
} finally {
  await browser.close();
  server.close();
}
