// A private copy of tools/annotate.html with one task file inside, so that a
// person opens one file and starts. scripts/annotation.mjs does the file handling.
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const SLOT = /(<script type="application\/json" id="embedded">)([\s\S]*?)(<\/script>)/;

/** `<` is escaped, so a caption can never close the script element. */
export function embedTasks(html, tasks, annotator) {
  if (!SLOT.test(html)) throw new Error('This page has no place for a task file.');
  const data = JSON.stringify({ annotator, tasks }).replaceAll('<', '\\u003c');
  return html.replace(SLOT, (_, open, _old, close) => open + data + close);
}

/** The task file inside a private page, or null for the empty public page and any other file. */
export function readEmbedded(html) {
  const inside = SLOT.exec(html)?.[2].trim();
  return inside ? JSON.parse(inside) : null;
}

/** Whether a folder belongs to any Git repository, this one or another. */
export function insideGit(dir) {
  let start = resolve(dir);
  while (!existsSync(start)) start = dirname(start); // a folder that is still to be made
  for (let at = realpathSync(start); ; at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return true;
    if (at === dirname(at)) return false;
  }
}

/** The one short guide lives in ANNOTATION_WORKFLOW.md. This is its plain-text copy for the private folder. */
export function howTo(workflow, { dir, page, reader, samples, root }) {
  const text = /<!-- how-to -->\n([\s\S]*?)<!-- \/how-to -->/.exec(workflow)?.[1];
  if (!text) throw new Error('The guide is missing from ANNOTATION_WORKFLOW.md.');
  const typed = (path) => (/\s/.test(path) ? `"${path}"` : path);
  return text.replaceAll('~/doomscroll-data/pilot-1/annotate.html', `${dir}/${page}`).replaceAll('~/doomscroll-data/pilot-1', typed(dir)).replaceAll('reader-1', reader)
    .replace('label the first 50', `label the ${samples} Reels`).replaceAll('50 labels', `${samples} labels`)
    .replaceAll('<repository>/scripts/evaluate-pilot.mjs', typed(`${root}/scripts/evaluate-pilot.mjs`)).replace(/^```\w*\n/gm, '').replace(/^#+ /gm, '').replaceAll('**', '').replaceAll('`', '').trim() + '\n';
}
