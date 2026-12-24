// A deterministic ID for the source an extension build was made from.
//
// The version and variant alone could not tell two different edits of the same
// version apart, so an open tab from one could pass the handshake of the other.
// Hashing contents (not a commit) gives the same ID for the same source with
// or without git, and a different one for uncommitted edits.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineOf } from './build-variant.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const FILES = ['manifest.json', 'package-lock.json', 'vite.config.ts', 'scripts/model-assets.json', 'scripts/whisper-assets.json'];

export function sourceId(root = ROOT, engine = engineOf()) {
  const paths = readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'));
  const hash = createHash('sha256');
  // Two engines from the same source are two builds. The default adds nothing.
  if (engine !== 'nli') hash.update(`engine\0${engine}\0`);
  for (const path of [...FILES, ...paths].sort()) {
    const content = readFileSync(join(root, path));
    hash.update(`${path}\0${content.length}\0`).update(content);
  }
  return hash.digest('hex').slice(0, 12);
}

/** The full ID that the page, worker and model exchange (see src/shared/runtime.ts). */
export function buildId(version, model, source = sourceId()) {
  return `${version}/${model ? 'model' : 'rules'}/capture-2/${source}`;
}
