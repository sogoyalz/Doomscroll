// Experiment 4: small image-text models on a small set of openly licensed
// pictures, run inside Chromium.
//
//   node research/visual/images.mjs tinyclip|clip-b32|siglip2-b16 [--gpu] [--image fp16] [--json out.json]
//
// The group sentences are turned into numbers once, in Node, as a product could
// do before release. Pictures run one at a time in the page, on one WASM thread
// or, with --gpu, on WebGPU. Each picture is scored twice: as it is, and cut to
// a tall frame with a caption and an app's buttons over it. `--image` picks
// another file of the image half: SigLIP2's small ones answer much worse.
import { chromium } from '@playwright/test';
import { AutoTokenizer, env } from '@huggingface/transformers';
import { InferenceSession, Tensor } from 'onnxruntime-node';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { GROUPS, MIN_PICTURES, SURE } from './choices.mjs';
import { report } from './video.mjs';

const id = process.argv[2], gpu = process.argv.includes('--gpu');
const folder = resolve('.dev/visual/models', id);
const siglip = id.startsWith('siglip');
const image = process.argv.includes('--image') ? process.argv[process.argv.indexOf('--image') + 1] : gpu ? (id === 'tinyclip' ? 'fp16' : 'q4f16') : 'quantized';
const file = `onnx/vision_model_${image}.onnx`;
const names = Object.keys(GROUPS);

// 1. The group sentences.
Object.assign(env, { allowRemoteModels: false, localModelPath: resolve('.dev/visual/models') });
const tokenizer = await AutoTokenizer.from_pretrained(id);
const textModel = await InferenceSession.create(join(folder, 'onnx/text_model_quantized.onnx'));
const unit = (v) => { const n = Math.hypot(...v); return Array.from(v, (x) => x / n); };
const sentences = [];
for (const sentence of Object.values(GROUPS)) {
  const t = tokenizer([sentence], siglip ? { padding: 'max_length', max_length: 64, truncation: true } : { padding: true });
  const feeds = Object.fromEntries(textModel.inputNames.map((n) => [n, new Tensor('int64', t[n].data, t[n].dims)]));
  const out = await textModel.run(feeds);
  sentences.push(unit((out.text_embeds ?? out.pooler_output).data));
}
await textModel.release();

// 2. The pictures, as the model expects them.
const { image_mean: mean, image_std: std } = JSON.parse(readFileSync(join(folder, 'preprocessor_config.json'), 'utf8'));
const pictures = JSON.parse(readFileSync(new URL('./pictures.json', import.meta.url), 'utf8')).filter((p) => p.group !== 'background');
const overlay = Buffer.from(`<svg width="540" height="960" font-family="sans-serif" font-weight="bold" fill="white">
<text x="30" y="250" font-size="40" stroke="black" stroke-width="6" paint-order="stroke">wait for the end</text>
<text x="70" y="830" font-size="20">quiet.lane.studio</text><text x="300" y="830" font-size="20">Follow</text><text x="40" y="905" font-size="17">Original audio</text>
<text x="478" y="560" font-size="16">1,204</text><text x="490" y="640" font-size="16">86</text></svg>`);
async function tensor(image) {
  const small = sharp(image).resize(224, 224, siglip ? { fit: 'fill' } : { fit: 'cover', kernel: 'cubic' });
  const { data } = await small.removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  return Array.from({ length: 3 * 224 * 224 }, (_, i) => { const c = Math.floor(i / 50176); return (data[(i % 50176) * 3 + c] / 255 - mean[c]) / std[c]; });
}
const inputs = [];
for (const p of pictures) {
  const picture = await sharp(`.dev/visual/pictures/${p.file}`).flatten({ background: 'white' }).png().toBuffer();
  inputs.push({ p, look: 'as it is', data: await tensor(picture) });
  inputs.push({ p, look: 'as a tall frame with captions', data: await tensor(await sharp(picture).resize(540, 960, { fit: 'cover' }).composite([{ input: overlay }]).png().toBuffer()) });
}

// 3. The image model, in the page. Nothing but this server can be reached.
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://local').pathname;
  const target = path === '/weights' ? join(folder, file) : /^\/ort[\w.-]+\.(wasm|mjs)$/.test(path) ? resolve('node_modules/onnxruntime-web/dist' + path) : null;
  if (path === '/') return response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>Local benchmark</title>');
  if (!target || !existsSync(target)) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': path.endsWith('.wasm') ? 'application/wasm' : path.endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream' });
  createReadStream(target).pipe(response);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
/** Resident memory of this browser's own processes, in MB. Counts shared memory more than once. */
const memory = () => {
  const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' }).split('\n').map((l) => l.trim().split(/\s+/));
  const own = new Set([String(process.pid)]);
  for (let size = 0; size !== own.size;) { size = own.size; for (const [pid, parent] of rows) if (own.has(parent)) own.add(pid); }
  own.delete(String(process.pid));
  return Math.round(rows.filter(([pid]) => own.has(pid)).reduce((s, r) => s + Number(r[2]), 0) / 1000);
};
let result, browser, timer;
try {
  browser = await chromium.launch({ channel: 'chromium', headless: true, args: gpu ? ['--enable-unsafe-webgpu', '--use-angle=metal'] : [] });
  const page = await browser.newPage();
  await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
  await page.goto(origin);
  const before = memory();
  let peak = before;
  timer = setInterval(() => { peak = Math.max(peak, memory()); }, 250);
  const loaded = await page.evaluate(async ({ gpu }) => {
    if (gpu && !(await navigator.gpu?.requestAdapter())) return { error: 'no WebGPU adapter' };
    const ort = await import(gpu ? '/ort.webgpu.min.mjs' : '/ort.wasm.min.mjs');
    ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = '/';
    const weights = new Uint8Array(await (await fetch('/weights')).arrayBuffer());
    const from = performance.now();
    window.session = await ort.InferenceSession.create(weights, { executionProviders: [gpu ? 'webgpu' : 'wasm'] });
    window.look = async (data) => {
      const t = performance.now();
      const out = await window.session.run({ pixel_values: new ort.Tensor('float32', Float32Array.from(data), [1, 3, 224, 224]) });
      const key = out.image_embeds ? 'image_embeds' : 'pooler_output';
      const v = Array.from(await out[key].getData());
      return { v, ms: performance.now() - t };
    };
    return { loadMs: performance.now() - from };
  }, { gpu });
  if (loaded.error) throw new Error(loaded.error);
  const times = [], answers = [];
  for (const { p, look, data } of inputs) {
    const { v, ms } = await page.evaluate((d) => window.look(d), data);
    times.push(ms);
    const e = unit(v), raw = sentences.map((s) => 100 * s.reduce((sum, x, i) => sum + x * e[i], 0)), top = Math.max(...raw);
    const soft = raw.map((x) => Math.exp(x - top)), all = soft.reduce((a, b) => a + b, 0);
    const order = names.map((n, i) => [n, soft[i] / all]).sort((a, b) => b[1] - a[1]);
    answers.push({ file: p.file, group: p.group, look, first: order[0][0], share: order[0][1], second: order[1][0] });
  }
  const first = times.shift(); times.sort((a, b) => a - b);
  result = { fileMB: +(statSync(join(folder, file)).size / 1e6).toFixed(1), loadMs: Math.round(loaded.loadMs), firstMs: Math.round(first), medianMs: Math.round(times[times.length >> 1]), p95Ms: Math.round(times[Math.floor(times.length * 0.95)]), memoryMB: { before, peak, added: peak - before }, answers };
} finally {
  clearInterval(timer);
  server.close();
  await browser?.close();
}

const table = {};
for (const a of result.answers) for (const key of ['all', a.group]) {
  const row = ((table[a.look] ??= {})[key] ??= { pictures: 0, right: 0, inFirstTwo: 0, sure: 0, sureAndRight: 0 });
  row.pictures++; row.right += a.first === a.group; row.inFirstTwo += a.first === a.group || a.second === a.group;
  if (a.share >= SURE) { row.sure++; row.sureAndRight += a.first === a.group; }
}
const { answers, ...speed } = result;
console.log(id, gpu ? 'WebGPU' : 'WASM, one thread', JSON.stringify(speed));
for (const [look, by] of Object.entries(table)) { console.log(look); console.table(by); }
report({ experiment: 'images', model: id, image, runtime: gpu ? 'webgpu' : 'wasm', ...speed, notMeasured: names.filter((n) => pictures.filter((p) => p.group === n).length < MIN_PICTURES), table, mistakes: answers.filter((a) => a.first !== a.group).map((a) => `${a.file} (${a.look}): ${a.first}`) });
