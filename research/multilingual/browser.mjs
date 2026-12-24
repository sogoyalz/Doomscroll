// Local encoders inside Chromium: how long, how much memory, and what a broken file does.
//
//   node research/multilingual/browser.mjs time  --encoder A,B [--runs 3] [--views 60]
//   node research/multilingual/browser.mjs break --encoder A
//
// The same runtime as the test builds: WASM without graphics support, one
// thread, in a worker. Made-up captions; the page reaches only this script's
// server. `time` takes the models in turn, because other work on the computer
// changes the numbers. `break` spoils one file, tries, repairs it and tries
// again in the same worker, then in a replacement worker on the same page.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { cpus, loadavg, totalmem } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { checkFiles } from '../../scripts/lib/encoder.mjs';
import { fail, flagsOf } from '../../scripts/lib/prediction-run.mjs';
import { items } from './lib/data.mjs';
import { known } from './lib/encoders.mjs';

const [command, ...rest] = process.argv.slice(2);
const flag = flagsOf(rest);
const models = resolve(flag('--models', '.dev/multi/set'));
const names = (flag('--encoder') ?? fail('--encoder is missing')).split(',');
for (const name of names) try { checkFiles(join(models, name), (known()[name] ?? fail(`unknown encoder ${name}`)).files); } catch (error) { fail(error.message); }
const captions = items().flatMap((i, n) => [i.roman, `${i.hi}. ${i.en}. ${i.roman}`, Array.from({ length: 8 }, (_, k) => items()[(n + k) % items().length].roman).join('. ')]);

const WORKER = `
import { env, pipeline } from '/lib/transformers.js';
env.allowRemoteModels = false; env.allowLocalModels = true; env.localModelPath = '/models/'; env.useBrowserCache = false;
Object.assign(env.backends.onnx.wasm, { numThreads: 1, proxy: false, wasmPaths: '/ort/' });
const real = WebAssembly.validate;
let model;
onmessage = async ({ data: { id, prefix, captions, simd = true } }) => {
  WebAssembly.validate = simd ? real : () => false;
  const started = performance.now();
  try {
    model ??= await pipeline('feature-extraction', id, { dtype: 'q8', device: 'wasm' });
    const loadMs = performance.now() - started;
    postMessage({ loaded: true });
    if (captions.length > 1) await new Promise((done) => setTimeout(done, 1000));
    const times = []; let vector;
    for (const text of captions) { const t = performance.now(); vector = (await model(prefix + text, { pooling: 'mean', normalize: true })).data; times.push(performance.now() - t); }
    postMessage({ loadMs, times, vector: Array.from(vector) });
  } catch (error) { model = undefined; postMessage({ error: String(error?.message ?? error), afterMs: performance.now() - started }); }
};`;
const LIBRARY = readFileSync('node_modules/@huggingface/transformers/dist/transformers.web.js', 'utf8')
  .replace(/(from\s*)"onnxruntime-web\/webgpu"/g, '$1"/ort/ort.wasm.min.mjs"').replace(/(from\s*)"onnxruntime-common"/g, '$1"/common/index.js"');
const FOLDERS = { '/models/': models, '/ort/': resolve('node_modules/onnxruntime-web/dist'), '/common/': resolve('node_modules/onnxruntime-common/dist/esm') };
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
/** What to do to the next request for a path: { path, how }. */
let spoil = null;
const server = createServer((request, response) => {
  if (request.headers.host !== server.address().address + ':' + server.address().port) { response.writeHead(403); return response.end(); }
  let path;
  try { path = normalize(decodeURIComponent(new URL(request.url, 'http://local').pathname)); } catch { response.writeHead(400); return response.end(); }
  const own = { '/': ['text/html', '<!doctype html><title>Local benchmark</title>'], '/worker.js': ['text/javascript', WORKER], '/lib/transformers.js': ['text/javascript', LIBRARY] }[path];
  const root = Object.keys(FOLDERS).find((r) => path.startsWith(r));
  if (root === '/models/' && !names.some((id) => path.startsWith('/models/' + id + '/'))) { response.writeHead(404); return response.end(); }
  let body; let type;
  try { [type, body] = own ?? [TYPES[extname(path)] ?? 'application/octet-stream', readFileSync(join(FOLDERS[root], path.slice(root.length)))]; } catch { response.writeHead(404); return response.end(); }
  const how = spoil && path.endsWith(spoil.path) ? spoil.how : null;
  if (how === 'missing') { response.writeHead(404); return response.end(); }
  if (how === 'cut') body = body.subarray(0, body.length >> 1);
  if (how === 'changed') { body = Buffer.from(body); for (let i = 0; i < 2000; i++) body[Math.floor(body.length * (0.2 + 0.0002 * i))] ^= 0x55; }
  response.writeHead(200, { 'content-type': type, 'content-length': Buffer.byteLength(body) });
  if (how === 'dropped') { response.write(body.subarray(0, body.length >> 1)); return setTimeout(() => response.destroy(), 200); }
  response.end(body);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

/** Resident memory of this script's browser processes, in MB. */
const memory = () => {
  const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' }).split('\n').map((l) => l.trim().split(/\s+/));
  const own = new Set([String(process.pid)]);
  for (let size = 0; size !== own.size;) { size = own.size; for (const [pid, parent] of rows) if (own.has(parent)) own.add(pid); }
  own.delete(String(process.pid));
  return Math.round(rows.filter(([pid]) => own.has(pid)).reduce((s, r) => s + Number(r[2]), 0) / 1000);
};
/** Opens a clean browser with one worker. `ask` gives the worker's answer, or { hung } after 30 seconds. */
async function page(work) {
  const browser = await chromium.launch({ channel: 'chromium', headless: true });
  try {
    const tab = await browser.newPage();
    const outside = [];
    await tab.route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : (outside.push(1), route.abort())));
    tab.on('console', (m) => { if (m.type() === 'error') console.error(m.text()); });
    tab.on('requestfailed', (r) => console.error(r.url(), r.failure()));
    await tab.goto(origin);
    const restart = () => tab.evaluate(() => {
      window.worker?.terminate();
      window.failure = window.report = undefined;
      window.loaded = false;
      window.worker = new Worker('/worker.js', { type: 'module' });
      window.worker.onerror = (e) => { window.failure = { error: e.message || 'Worker module could not start', afterMs: 0 }; window.report?.(window.failure); }; });
    await restart();
    const ask = (message) => tab.evaluate((m) => Promise.race([new Promise((done) => {
      window.report = done;
      if (window.failure) return done(window.failure);
      window.worker.onmessage = ({ data }) => { if (data.loaded) window.loaded = true; else done(data); };
      window.worker.postMessage(m);
    }), new Promise((done) => setTimeout(() => done({ hung: true }), 30000))]), message);
    return { ...await work(ask, tab, restart), browser: browser.version(), blockedOutsideRequests: outside.length };
  } finally { await browser.close(); }
}
const at = (list, q) => { const s = [...list].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };
const message = (id, texts) => ({ id, prefix: known()[id].prefix, captions: texts });

const COMMANDS = {
  async time() {
    const views = Number(flag('--views', 60));
    const count = Number(flag('--runs', 3));
    if (!Number.isInteger(views) || views < 1 || views > captions.length || !Number.isInteger(count) || count < 1) throw new Error('Invalid view or run count');
    const runs = [];
    for (let run = 0; run < count; run++) for (const id of run % 2 ? [...names].reverse() : names) runs.push({ id, ...await page(async (ask) => {
      const before = memory();
      let peak = before;
      const timer = setInterval(() => { peak = Math.max(peak, memory()); }, 150);
      const { loadMs, times, error, hung } = await ask(message(id, captions.slice(0, views))).finally(() => clearInterval(timer));
      if (error || hung) throw new Error(id + ': ' + (error || 'worker timed out'));
      return { loadMs: Math.round(loadMs), medianMs: Math.round(at(times, 0.5)), p95Ms: Math.round(at(times, 0.95)), addedAtPeakMB: peak - before, addedAfterMB: memory() - before };
    }) });
    const summary = names.map((id) => { const own = runs.filter((r) => r.id === id); return { id, ...Object.fromEntries(['loadMs', 'medianMs', 'p95Ms', 'addedAtPeakMB', 'addedAfterMB'].map((k) => [k, own.map((r) => r[k]).sort((a, b) => a - b)])) }; });
    return { computer: `${cpus()[0].model}, ${Math.round(totalmem() / 2 ** 30)} GB`, browser: runs[0].browser, views, load: loadavg()[0].toFixed(1), blockedOutsideRequests: runs.reduce((s, r) => s + r.blockedOutsideRequests, 0), summary };
  },
  async break() {
    const [id] = names;
    const good = await page((ask) => ask(message(id, [captions[1]])));
    if (!good.vector) throw new Error(good.error || 'Baseline timed out');
    const same = (r) => (r.vector ? +r.vector.reduce((s, x, i) => s + x * good.vector[i], 0).toFixed(4) : null);
    const cases = [['model file missing', 'model_quantized.onnx', 'missing'], ['words file missing', 'tokenizer.json', 'missing'], ['model file cut in half', 'model_quantized.onnx', 'cut'], ['words file cut in half', 'tokenizer.json', 'cut'],
      ['connection lost halfway', 'model_quantized.onnx', 'dropped'], ['2,000 bytes changed', 'model_quantized.onnx', 'changed'], ['runtime file missing', '.wasm', 'missing'], ['runtime cut in half', '.wasm', 'cut'], ['no SIMD (simulated)', null, null]];
    const tell = (r) => (r.hung ? 'hangs' : r.error ? `error after ${Math.round(r.afterMs)} ms: ${r.error.split(origin).join('').slice(0, 110)}` : `answers, cosine ${same(r)} to the right vector`);
    const results = {};
    for (const [name, path, how] of cases) {
      results[name] = await page(async (ask, _tab, restart) => {
        spoil = path && { path, how };
        const first = await ask({ ...message(id, [captions[1]]), simd: Boolean(path) });
        spoil = null;
        const repaired = await ask(message(id, [captions[1]]));
        await restart();
        const fresh = await ask(message(id, [captions[1]]));
        return { broken: tell(first), repaired: tell(repaired), replacement: tell(fresh) };
      });
      delete results[name].browser; delete results[name].blockedOutsideRequests;
    }
    return { encoder: id, browser: good.browser, results };
  },
};
if (!Object.hasOwn(COMMANDS, command ?? '')) fail(`commands: ${Object.keys(COMMANDS).join(', ')}`);
try {
  const result = await COMMANDS[command]();
  writeFileSync(new URL(`./results/browser-${command}.json`, import.meta.url), JSON.stringify(result, null, 1) + '\n');
  console.log(JSON.stringify(result, null, 1));
} finally { server.close(); }
