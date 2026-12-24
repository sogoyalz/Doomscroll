// The licence texts of the open-source packages inside a build. They are read
// from the modules the bundler really used, so a new dependency cannot be
// forgotten. A package without a licence file stops the build.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const NOTICES_FILE = 'THIRD-PARTY-NOTICES.txt';

// Published without its licence file. The text is from github.com/microsoft/onnxruntime.
const KEPT_HERE = {
  'onnxruntime-web': '../licences/onnxruntime.txt',
  'onnxruntime-common': '../licences/onnxruntime.txt',
};

/** The folder of the npm package a bundled module belongs to, or null for our own code. */
export function packageFolder(id) {
  const path = id.replace(/^\0/, '').replace(/\?.*$/, '').replaceAll('\\', '/');
  const at = path.lastIndexOf('/node_modules/');
  if (at < 0) return null;
  const parts = path.slice(at + '/node_modules/'.length).split('/');
  return path.slice(0, at) + '/node_modules/' + parts.slice(0, parts[0].startsWith('@') ? 2 : 1).join('/');
}

export function noticesFor(folders) {
  const entries = [...new Set(folders)].map((folder) => {
    const { name, version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const file = readdirSync(folder).sort().find((entry) => /^licen[cs]e(\.(md|txt))?$/i.test(entry));
    const text = file ? join(folder, file) : KEPT_HERE[name] && fileURLToPath(new URL(KEPT_HERE[name], import.meta.url));
    if (!text) throw new Error(`${name} has no licence file to include in ${NOTICES_FILE}`);
    return `${name} ${version} (${license})\n\n${readFileSync(text, 'utf8').replaceAll('\r\n', '\n').trim()}\n`;
  });
  const line = `\n${'-'.repeat(72)}\n\n`;
  return `Doomscroll contains the following open-source software.\n${line}${entries.sort().join(line)}`;
}

/**
 * Two plugins that share one list: the model runs in a worker, which Vite
 * bundles on its own and before the main build is written. `copied` names
 * packages whose files are copied into a build without being bundled.
 */
export function thirdPartyNotices(copied = []) {
  const folders = new Set(copied.map((name) => join(process.cwd(), 'node_modules', name)));
  const collect = (bundle) => {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== 'chunk') continue;
      for (const folder of Object.keys(chunk.modules).map(packageFolder)) {
        if (folder && existsSync(join(folder, 'package.json'))) folders.add(folder);
      }
    }
  };
  return {
    worker: { name: 'third-party-notices-worker', generateBundle: (_options, bundle) => collect(bundle) },
    main: {
      name: 'third-party-notices',
      apply: 'build',
      generateBundle(_options, bundle) {
        collect(bundle);
        this.emitFile({ type: 'asset', fileName: NOTICES_FILE, source: noticesFor(folders) });
      },
    },
  };
}
