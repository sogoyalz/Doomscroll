// One definition of the two build variants, shared by Vite, packaging, the
// permission audit and the model-preparation script.
//
// Default ("rules"): the store build. Local keyword rules only — no model
// weights, no ONNX/WASM runtime, no offscreen document, no WASM CSP allowance,
// and no network access needed to build once dependencies are installed.
//
// Experimental ("model"): opt in with DOOMSCROLL_MODEL=1. Adds the pinned,
// checksum-verified zero-shot NLI model, its WASM runtime and the offscreen
// document it runs in. Not a store candidate until it is evaluated on real data.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MODEL_FLAG = 'DOOMSCROLL_MODEL';

export function modelEnabled(env = process.env) {
  return env[MODEL_FLAG] === '1';
}

export const ENGINE_FLAG = 'DOOMSCROLL_ENGINE';

/**
 * The text engines a model build can carry, each with its pinned files. A build
 * carries one. `nli` is the default. The others have to be asked for and have no
 * accuracy result: `e5` is over the size limit of the other builds, `e5-mini` is
 * the same model without the words of languages other than English and Hindi.
 */
export const TEXT_MODELS = {
  nli: { folder: 'nli-deberta-v3-xsmall', assets: 'model-assets.json', budgetMiB: 150 },
  e5: { folder: 'multilingual-e5-small', assets: 'encoder-models.json', budgetMiB: 200 },
  'e5-mini': { folder: 'multilingual-e5-small-en-hi-original', assets: 'small-encoder.json', budgetMiB: 150 },
};

export function engineOf(env = process.env) {
  const engine = env[ENGINE_FLAG] || 'nli';
  if (!Object.hasOwn(TEXT_MODELS, engine)) throw new Error(`${ENGINE_FLAG} must be one of: ${Object.keys(TEXT_MODELS).join(', ')}`);
  if (engine !== 'nli' && !modelEnabled(env)) throw new Error(`${ENGINE_FLAG}=${engine} needs ${MODEL_FLAG}=1`);
  return engine;
}

/** The text engine inside a finished model build, read from the one model folder it carries. */
export function builtEngine(dist) {
  const found = Object.keys(TEXT_MODELS).filter((key) => existsSync(join(dist, 'models', TEXT_MODELS[key].folder)));
  if (found.length !== 1) throw new Error(`Expected one text model in ${join(dist, 'models')}, found ${found.length}`);
  return found[0];
}

/** Repository, revision and file hashes of an engine's model. */
export function textModel(engine) {
  const { folder, assets } = TEXT_MODELS[engine];
  const pinned = JSON.parse(readFileSync(fileURLToPath(new URL(`../${assets}`, import.meta.url)), 'utf8'));
  return { folder, ...(pinned[folder] ?? pinned) };
}

export function archiveName(version, model, engine = 'nli') {
  return `doomscroll-${version}${model ? '-model' : ''}${engine === 'nli' ? '' : `-${engine}`}.zip`;
}

const RULES_CSP = "script-src 'self'; object-src 'self'; connect-src 'self'";
const MODEL_CSP = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; connect-src 'self'";

/** The manifest for a variant, derived from the source manifest without mutating it. */
export function variantManifest(base, model) {
  const manifest = structuredClone(base);
  const permissions = (manifest.permissions ?? []).filter((p) => p !== 'offscreen');
  manifest.permissions = model ? [...permissions, 'offscreen'] : permissions;
  manifest.content_security_policy = { extension_pages: model ? MODEL_CSP : RULES_CSP };
  return manifest;
}

/** A built manifest says which variant it is: only the model build declares offscreen. */
export function isModelManifest(manifest) {
  return (manifest.permissions ?? []).includes('offscreen');
}
