// Remembers which Reels were already used to shape the labels or the models,
// so that they can never be in a frozen test set, however much later it is made.
//
// One private file next to the dataset folders. Sample IDs differ in every
// dataset, so a Reel is recognised by the export row it came from and by its
// words. Only hashes are kept, but short words can be guessed from a hash:
// treat the file as private.
import { createHash } from 'node:crypto';
import { similar, words } from './annotation.mjs';

export const REGISTRY_FILE = 'development-registry.json';
const hash = (kind, value) => createHash('sha256').update(`${kind}:${value}`).digest('hex').slice(0, 20);
const hashedWords = (task) => [...new Set(words(task))].map((w) => hash('word', w)).sort();

export const emptyRegistry = () => ({ schema: 1, use: 'development only, never test', reels: [] });
export const isRegistered = (registry, rowId) => Boolean(registry?.reels.some((r) => r.row === hash('row', rowId)));

/** Adds every sample of a dataset. Nothing is ever taken out by adding again. */
export function register(registry, tasks, key, from) {
  const task = new Map(tasks.samples.map((s) => [s.id, s]));
  const added = key.samples.filter((k) => task.has(k.id) && !isRegistered(registry, k.eventId))
    .map((k) => ({ id: k.id, row: hash('row', k.eventId), words: hashedWords(task.get(k.id)), from }));
  return { registry: { ...registry, reels: [...registry.reels, ...added] }, added: added.length };
}

/** Samples of a dataset that were used before: marked in the key, the same row, or the same words. */
export function developmentIds(registry, tasks, key) {
  const task = new Map(tasks.samples.map((s) => [s.id, s]));
  const texts = (registry?.reels ?? []).map((r) => new Set(r.words));
  return key.samples.filter((k) => {
    if (!task.has(k.id)) return false;
    if (k.development || isRegistered(registry, k.eventId)) return true;
    const mine = new Set(hashedWords(task.get(k.id)));
    return texts.some((text) => similar(mine, text));
  }).map((k) => k.id);
}

/** After a withdrawal the words go. The row hash stays: that Reel must still not be tested on. */
export const forget = (registry, ids) =>
  ({ ...registry, reels: registry.reels.map((r) => (ids.includes(r.id) ? { ...r, words: [] } : r)) });
