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

export const MODEL_FLAG = 'DOOMSCROLL_MODEL';

export function modelEnabled(env = process.env) {
  return env[MODEL_FLAG] === '1';
}

export function archiveName(version, model) {
  return `doomscroll-${version}${model ? '-model' : ''}.zip`;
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
