// Packages dist/ into an uploadable zip, after checking the things that are
// easy to get wrong and invisible until Chrome rejects the upload — or worse,
// accepts it and the extension quietly does nothing.
//
// Run via `npm run package`.

import { execFileSync } from 'node:child_process';
import {
  readFileSync,
  existsSync,
  rmSync,
  readdirSync,
  lstatSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  chmodSync,
  utimesSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { auditSourceTree } from './lib/store-permissions.mjs';
import { archiveName, engineOf, isModelManifest, modelEnabled, textModel, TEXT_MODELS } from './lib/build-variant.mjs';
import { NOTICES_FILE } from './lib/notices.mjs';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');

function fail(message) {
  console.error(`\n  ✗ ${message}\n`);
  process.exit(1);
}

if (!existsSync(join(dist, 'manifest.json'))) {
  fail('dist/manifest.json is missing. Run `npm run build` first.');
}

const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const problems = [];
const minimumChrome = Number(manifest.minimum_chrome_version?.split('.')[0]);
if (!Number.isInteger(minimumChrome) || minimumChrome < 116) {
  problems.push('minimum Chrome version must cover Promise-based notification delivery (116+)');
}

// An archive must contain only known build outputs. In particular, reject
// source maps, exports, credentials, browser profiles, and arbitrary public/
// files that Vite may have copied into dist.
const engine = engineOf();
const text = textModel(engine);
const textFiles = new Set(Object.keys(text.files).map((file) => `models/${text.folder}/${file}`));
function inspect(directory, prefix = '') {
  for (const name of readdirSync(directory)) {
    const path = prefix + name;
    const absolute = join(directory, name);
    const stat = lstatSync(absolute);
    if (stat.isSymbolicLink()) problems.push(`symlink in build: ${path}`);
    else if (stat.isDirectory()) inspect(absolute, path + '/');
    else if (
      !(
        path === 'manifest.json' ||
        textFiles.has(path) ||
        /^runtime\/ort-wasm-simd-threaded\.(?:mjs|wasm)$/.test(path) ||
        path === 'THIRD-PARTY-NOTICES.txt' ||
        path === 'MODEL-LICENSE.txt' ||
        path === 'WHISPER-LICENSE.txt' ||
        /^runtime\/(?:ocr-worker\.js|ocr-core\.wasm\.js|(?:eng|hin)\.traineddata\.gz|TESSERACT-LICENSE\.txt)$/.test(
          path,
        ) ||
        /^models\/whisper-base\/(?:config\.json|generation_config\.json|preprocessor_config\.json|tokenizer_config\.json|tokenizer\.json|onnx\/(?:encoder_model|decoder_model_merged)_quantized\.onnx)$/.test(
          path,
        ) ||
        path === 'service-worker-loader.js' ||
        /^assets\/[^/]+\.(?:js|css|wasm|mjs)$/.test(path) ||
        /^assets\/icons\/icon(?:16|48|128)\.png$/.test(path) ||
        /^src\/(?:popup|options|model)\/index\.html$/.test(path)
      )
    )
      problems.push(`unexpected file in build: ${path}`);
  }
}
inspect(dist);
// Variant-specific contents. The model build must carry every pinned, verified
// model file; the default build must carry none of it — no weights, no WASM
// runtime, no offscreen page.
const model = isModelManifest(manifest);
if (model !== modelEnabled())
  problems.push('Built manifest does not match the requested variant');
function filesUnder(directory, prefix = '') {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return lstatSync(path).isDirectory()
      ? filesUnder(path, `${prefix}${name}/`)
      : [`${prefix}${name}`];
  });
}
if (model) {
  const wasmHashes = new Set();
  for (const directory of ['assets', 'runtime']) {
    for (const file of filesUnder(join(dist, directory)).filter((name) =>
      name.endsWith('.wasm'),
    )) {
      const hash = createHash('sha256')
        .update(readFileSync(join(dist, directory, file)))
        .digest('hex');
      if (wasmHashes.has(hash)) problems.push(`duplicate WASM runtime: ${file}`);
      wasmHashes.add(hash);
    }
  }
  // Refuse a missing or tampered model even when packaging an existing dist.
  const whisper = JSON.parse(readFileSync(join(root, 'scripts/whisper-assets.json'), 'utf8'));
  for (const [modelName, files] of [[text.folder, text.files], ['whisper-base', whisper.files]]) {
    for (const [file, expected] of Object.entries(files)) {
      const path = join(dist, 'models', modelName, file);
      if (
        !existsSync(path) ||
        createHash('sha256').update(readFileSync(path)).digest('hex') !== expected
      ) {
        problems.push(`missing or altered model asset: ${file}`);
      }
    }
  }
  for (const file of [
    'WHISPER-LICENSE.txt',
    'runtime/ocr-worker.js',
    'runtime/ocr-core.wasm.js',
    'runtime/eng.traineddata.gz',
    'runtime/hin.traineddata.gz',
    'runtime/TESSERACT-LICENSE.txt',
    'src/model/index.html',
    'runtime/ort-wasm-simd-threaded.mjs',
    'runtime/ort-wasm-simd-threaded.wasm',
    'MODEL-LICENSE.txt',
  ]) {
    if (!existsSync(join(dist, file))) problems.push(`missing model runtime: ${file}`);
  }
} else {
  for (const file of filesUnder(dist)) {
    if (
      /\.(?:wasm|onnx)$/.test(file) ||
      /^(?:models|runtime)\//.test(file) ||
      file === 'src/model/index.html'
    ) {
      problems.push(`rules-only build contains experimental model file: ${file}`);
    }
  }
  for (const file of filesUnder(join(dist, 'assets')).filter((name) => name.endsWith('.js'))) {
    const text = readFileSync(join(dist, 'assets', file), 'utf8');
    if (/Experimental: personalized reminder|What counts as a pattern|Allow Doomscroll to interrupt me/.test(text)) {
      problems.push(`rules-only build contains personalized reminder controls: ${file}`);
    }
    if (/onnxruntime|huggingface\.co|cdn\.jsdelivr/.test(text)) {
      problems.push(`rules-only build bundles model runtime code: ${file}`);
    }
  }
}

const notices = existsSync(join(dist, NOTICES_FILE)) ? readFileSync(join(dist, NOTICES_FILE), 'utf8') : '';
for (const name of ['react', 'react-dom', 'scheduler', 'idb', ...(model ? ['@huggingface/transformers', 'onnxruntime-web'] : [])]) {
  if (!notices.includes(`\n${name} `)) problems.push(`no licence notice for ${name}`);
}

if (manifest.version !== pkg.version) {
  // Chrome uses the manifest version; package.json is what everything else
  // reads. Letting them drift makes released builds hard to identify.
  problems.push(`manifest version ${manifest.version} != package.json ${pkg.version}`);
}

for (const size of ['16', '48', '128']) {
  const icon = manifest.icons?.[size];
  if (!icon) problems.push(`manifest declares no ${size}px icon`);
  else if (!existsSync(join(dist, icon))) problems.push(`icon missing from build: ${icon}`);
}

const scripts = manifest.content_scripts ?? [];
if (scripts.length < 2) {
  problems.push('expected two content scripts (isolated + MAIN world)');
}
if (!scripts.some((s) => s.world === 'MAIN')) {
  // Without this the React fiber bridge never runs and every reel falls back
  // to a derived identity — the extension still "works" but loses shortcodes.
  problems.push('no content script registered with "world": "MAIN"');
}
for (const script of scripts) {
  for (const file of script.js ?? []) {
    if (!existsSync(join(dist, file))) problems.push(`content script missing: ${file}`);
  }
}

const worker = manifest.background?.service_worker;
if (!worker) problems.push('no background service worker declared');
else if (!existsSync(join(dist, worker))) problems.push(`service worker missing: ${worker}`);

// The store form is reviewed against the manifest. A permission the code does
// not use, or a network call the listing denies, is a rejection.
problems.push(...auditSourceTree(manifest, join(root, 'src')));

if (problems.length) {
  console.error('\n  Packaging checks failed:');
  for (const problem of problems) console.error(`    ✗ ${problem}`);
  console.error('');
  process.exit(1);
}

const zipName = archiveName(pkg.version, model, engine);
const zipPath = join(root, zipName);
rmSync(zipPath, { force: true });

// Stable order, timestamps, permissions and stripped host metadata make the
// archive reproducible without changing the working build's file metadata.
const staging = mkdtempSync(join(tmpdir(), 'doomscroll-package-'));
const archiveFiles = [];
function stage(directory, prefix = '') {
  for (const name of readdirSync(directory).sort()) {
    const relative = prefix + name;
    const source = join(directory, name);
    const target = join(staging, relative);
    if (lstatSync(source).isDirectory()) {
      mkdirSync(target, { recursive: true });
      stage(source, relative + '/');
    } else {
      copyFileSync(source, target);
      chmodSync(target, 0o644);
      const timestamp = new Date('2000-01-01T00:00:00Z');
      utimesSync(target, timestamp, timestamp);
      archiveFiles.push(relative);
    }
  }
}
try {
  stage(dist);
  execFileSync('zip', ['-Xq', zipPath, ...archiveFiles], {
    cwd: staging,
    env: { ...process.env, TZ: 'UTC' },
    stdio: 'inherit',
  });
} catch (err) {
  rmSync(zipPath, { force: true });
  if (err.code === 'ENOENT') fail('`zip` is not installed or not on PATH.');
  throw err;
} finally {
  rmSync(staging, { recursive: true, force: true });
}

// Only the experimental local bundle includes both language models and OCR.
const budgetMiB = model ? TEXT_MODELS[engine].budgetMiB : 75;
if (lstatSync(zipPath).size > budgetMiB * 1024 * 1024)
  fail(`Archive exceeds the ${budgetMiB} MiB release budget`);
console.log(`\n  ✓ ${zipName}`);
const checksum = createHash('sha256').update(readFileSync(zipPath)).digest('hex');
writeFileSync(zipPath + '.sha256', `${checksum}  ${zipName}\n`);
console.log(`    SHA-256 ${checksum}`);
console.log(`    ${scripts.length} content scripts, icons 16/48/128, worker ${worker}`);

// The store listing blocks on assets that live outside this repo, so nothing
// here can verify them. What it can do is say so at the one moment it matters:
// the zip is built and the next step is uploading it. A warning rather than a
// failure — the build is fine, the submission is not yet.
const listing = join(root, 'docs', 'store-listing.md');
if (existsSync(listing)) {
  const outstanding = readFileSync(listing, 'utf8')
    .split('\n')
    .filter((line) => line.includes('TODO'))
    .map((line) => line.split('|')[1]?.trim())
    .filter(Boolean);

  if (outstanding.length) {
    console.log('\n  Still needed before this can be submitted:');
    for (const item of outstanding) console.log(`    • ${item}`);
    console.log('    (docs/store-listing.md)');
  }
}
console.log('');
