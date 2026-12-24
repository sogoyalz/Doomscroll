// Blind annotation data: preparation, validation, agreement, splits.
// Pure functions; scripts/annotation.mjs does the file handling.
import { createHash, createHmac } from 'node:crypto';
import { cohensKappa } from './metrics.mjs';
import { isRegistered } from './registry.mjs';

export const SCHEMA = 1;
export const NO_TOPIC = 'no-clear-subject';
/** The person looked and could not say. Different from "there is no subject". */
export const CANNOT_TELL = 'cannot-tell';
/**
 * The short form of tools/annotate.html. Label files made with it say so in
 * `form`. A question that was not answered is stored as null, never as a value.
 */
export const PILOT_FORM = 'pilot-1';

/** A person's answer on one axis, or null when they gave none or could not say. */
export const answered = (label, axis) =>
  [undefined, null, 'unknown', CANNOT_TELL].includes(label[axis]) ? null : label[axis];

const sha = (text) => createHash('sha256').update(text).digest('hex');
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Text as shown to an annotator: no handles, links, e-mail addresses or long numbers. */
export function redact(text) {
  return String(text ?? '')
    .replace(/https?:\/\/\S+|www\.\S+/giu, '[link]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/gu, '[email]')
    .replace(/@[\w.]+/gu, '[handle]')
    .replace(/\+?\d[\d\s()-]{7,}\d/gu, '[number]')
    .trim();
}

/**
 * Export rows → blind tasks plus a private key.
 *
 * Tasks carry no prediction, handle, exact time or Reel ID. The key links a
 * sample back to the export row and must stay with the coordinator; deleting
 * it makes the samples unlinkable.
 *
 * With a `registry` (lib/registry.mjs) Reels already used for development are
 * left out, and other Reels by their creators are marked in the key, so that
 * they never reach a test set.
 */
export function prepare(rows, { labels, secret, basis = 'text', limit = Infinity, synthetic = false, registry = null }) {
  if (!['text', 'reel'].includes(basis)) throw new Error('basis must be text or reel');
  if (!secret) throw new Error('a secret is required to pseudonymise creators');
  const mac = (kind, value) => createHmac('sha256', secret).update(`${kind}:${value}`).digest('hex').slice(0, 16);
  const reelOf = (row) => row.reelShortcode || row.id;
  const creatorOf = (row) => row.authorHandle?.toLowerCase() || null;
  const used = rows.filter((row) => row.id && isRegistered(registry, row.id));
  const usedReels = new Set(used.map(reelOf));
  const usedCreators = new Set(used.map(creatorOf).filter(Boolean));
  const seen = new Set(usedReels);
  const entries = [];
  for (const row of rows) {
    if (!row.id) throw new Error('every row needs an id');
    const reel = reelOf(row);
    // One task per Reel, however often it was viewed.
    if (seen.has(reel)) continue;
    seen.add(reel);
    const shortcode = /^[\w-]{5,20}$/.test(row.reelShortcode ?? '') ? row.reelShortcode : null;
    // Judging the Reel itself needs a way to open it.
    if (basis === 'reel' && !shortcode) continue;
    const id = `s-${mac('sample', reel)}`;
    entries.push({
      task: {
        id,
        caption: redact(row.captionText),
        hashtags: String(row.hashtags ?? '').split(/\s+/).filter(Boolean),
        audio: redact(row.audioName),
        captionState: ['complete', 'truncated', 'missing'].includes(row.captionCompleteness)
          ? row.captionCompleteness
          : 'unknown',
        ...(basis === 'reel' && { shortcode }),
      },
      key: {
        id,
        eventId: row.id,
        // An unknown creator is its own group: never assume two are the same person.
        group: `g-${mac('creator', row.authorHandle ? row.authorHandle.toLowerCase() : `unknown:${reel}`)}`,
        month: /^\d{4}-\d{2}/.exec(row.startedAt ?? '')?.[0] ?? null,
        ...(usedCreators.has(creatorOf(row)) && { development: true }),
      },
    });
  }
  // The order says nothing about when a Reel was watched.
  entries.sort((a, b) => compare(a.task.id, b.task.id));
  const kept = entries.slice(0, limit);
  return {
    tasks: { schema: SCHEMA, synthetic, basis, guidelineVersion: labels.guidelineVersion, labels, samples: kept.map((e) => e.task) },
    key: { schema: SCHEMA, synthetic, samples: kept.map((e) => e.key) },
  };
}

/**
 * Problems in one annotator's file, as readable strings. Empty means valid.
 * `groupOf` (content-contract.ts) also checks that a topic sits in its group.
 */
export function validate(file, tasks, groupOf = null) {
  const problems = [];
  const { labels } = tasks;
  const pilot = file.form === PILOT_FORM;
  if (file.schema !== SCHEMA) problems.push('unknown schema');
  if (file.form !== undefined && !pilot) problems.push('made with an unknown form');
  if (!/^[a-z0-9-]{2,20}$/.test(file.annotator ?? '')) problems.push('annotator must be a short pseudonym');
  if (file.guidelineVersion !== tasks.guidelineVersion) problems.push('guideline version differs from the tasks');
  const known = new Set(tasks.samples.map((s) => s.id));
  const seen = new Set();
  for (const a of file.annotations ?? []) {
    const at = (text) => problems.push(`${a.id}: ${text}`);
    if (!known.has(a.id)) at('not in the task file');
    if (seen.has(a.id)) at('annotated twice');
    seen.add(a.id);
    (pilot ? pilotProblems(a, labels, groupOf) : fullProblems(a, labels)).forEach(at);
    if (typeof a.ambiguous !== 'boolean') at('ambiguous must be true or false');
    const extra = Object.keys(a).filter((k) => !FIELDS.has(k) && !(pilot && k === 'group'));
    if (extra.length) at(`unexpected fields: ${extra.join(', ')}`);
  }
  return problems;
}
const FIELDS = new Set(['id', 'topic', 'secondary', 'tone', 'format', 'language', 'neededSignal', 'confidence', 'ambiguous']);

function secondaryProblems(a, secondary, labels) {
  if (!Array.isArray(secondary) || secondary.some((t) => !labels.topic.includes(t) || t === a.topic) || new Set(secondary).size !== secondary.length)
    return ['secondary topics must be known, distinct and differ from the primary'];
  if (a.topic === NO_TOPIC && secondary.length) return ['no clear subject cannot have secondary topics'];
  return [];
}

function fullProblems(a, labels) {
  const problems = [];
  if (a.topic !== NO_TOPIC && !labels.topic.includes(a.topic)) problems.push('unknown topic');
  problems.push(...secondaryProblems(a, a.secondary, labels));
  for (const axis of ['tone', 'format', 'language', 'confidence'])
    if (!labels[axis].includes(a[axis])) problems.push(`unknown ${axis}`);
  if (!Array.isArray(a.neededSignal) || a.neededSignal.some((s) => !labels.neededSignal.includes(s))) problems.push('unknown needed signal');
  return problems;
}

/** The short form: topic, tone, language and evidence are required; the rest may be null. */
function pilotProblems(a, labels, groupOf) {
  const problems = [];
  const silent = a.topic === NO_TOPIC || a.topic === CANNOT_TELL;
  if (a.topic === null || a.topic === undefined) {
    if (!a.group) problems.push('no topic was chosen');
    else if (groupOf && !labels.topic.some((t) => groupOf(t) === a.group)) problems.push('unknown topic group');
  } else if (!silent && !labels.topic.includes(a.topic)) problems.push('unknown topic');
  else if (silent && a.group) problems.push('an answer without a topic cannot have a topic group');
  else if (!silent && (!a.group || (groupOf && groupOf(a.topic) !== a.group))) problems.push('the topic is not in that group');
  if (a.secondary !== null) problems.push(...secondaryProblems(a, a.secondary, labels));
  if (a.topic === CANNOT_TELL && a.secondary?.length) problems.push('"cannot tell" cannot have secondary topics');
  if (a.language === null || a.language === undefined) problems.push('no language was chosen');
  else if (!labels.language.includes(a.language)) problems.push('unknown language');
  if (a.tone === null || a.tone === undefined) problems.push('no tone was chosen');
  else if (a.tone !== 'unknown' && !labels.tone.includes(a.tone)) problems.push('unknown tone');
  for (const axis of ['format', 'confidence'])
    if (a[axis] !== null && !labels[axis].includes(a[axis])) problems.push(`unknown ${axis}`);
  const evidence = [...labels.neededSignal, 'hashtags'];
  if (a.topic === CANNOT_TELL) {
    if (a.neededSignal !== null) problems.push('"cannot tell" has no evidence');
  } else if (!a.neededSignal?.length) problems.push('it does not say what told you the topic');
  else if (!Array.isArray(a.neededSignal) || a.neededSignal.some((s) => !evidence.includes(s))) problems.push('unknown evidence');
  return problems;
}

/** What two people are compared on. A broad group without a topic is its own answer. */
const compared = {
  topic: (a) => a.topic ?? (a.group ? `only ${a.group}` : null),
  group: (a) => a.group ?? null,
  tone: (a) => a.tone ?? null,
  format: (a) => a.format ?? null,
  language: (a) => a.language ?? null,
};
const JUDGED = ['topic', 'tone', 'format', 'language'];

/** No two people gave different answers. Leaving a question open contradicts nobody. */
const same = (all, axis) => new Set(all.map(compared[axis]).filter((v) => v !== null)).size <= 1;

/** Agreement between two annotators, per axis, and the samples they disagree on. */
export function agreement(a, b) {
  if (a.annotator === b.annotator) throw new Error('two different annotators are needed');
  if (a.guidelineVersion !== b.guidelineVersion) throw new Error('labels made under different guidelines are not comparable');
  const other = new Map(b.annotations.map((x) => [x.id, x]));
  const both = a.annotations.filter((x) => other.has(x.id)).map((x) => [x, other.get(x.id)]);
  const axes = {};
  const inGroups = both.some(([x, y]) => x.group || y.group);
  for (const axis of inGroups ? ['topic', 'group', 'tone', 'format', 'language'] : JUDGED) {
    const value = compared[axis];
    const clear = both.filter(([x, y]) => !x.ambiguous && !y.ambiguous);
    const kappa = (pairs) => {
      // Samples where either person left this question open are not compared.
      const result = cohensKappa(pairs.map(([x]) => value(x)), pairs.map(([, y]) => value(y)));
      return { kappa: result.kappa, observed: result.observed, n: result.n };
    };
    axes[axis] = { all: kappa(both), withoutAmbiguous: kappa(clear) };
  }
  return {
    shared: both.length,
    onlyOne: a.annotations.length + b.annotations.length - 2 * both.length,
    axes,
    disagreements: both
      .map(([x, y]) => ({ id: x.id, axes: JUDGED.filter((axis) => !same([x, y], axis)) }))
      .filter((d) => d.axes.length),
  };
}

/** The first person's label, with questions only another person answered filled in. */
const filled = ([first, ...others]) =>
  Object.fromEntries(Object.entries(first).map(([k, v]) => [k, v ?? others.map((o) => o[k]).find((x) => x !== null && x !== undefined) ?? v]));

/**
 * Final labels. Samples where every annotator agrees on every axis pass
 * through; the rest need a decision. Nothing is settled by majority or by
 * picking the first annotator.
 */
export function adjudicate(files, decisions = []) {
  const byId = new Map();
  for (const f of files) for (const a of f.annotations) byId.set(a.id, [...(byId.get(a.id) ?? []), a]);
  const decided = new Map(decisions.map((d) => [d.id, d]));
  const gold = [];
  const open = [];
  for (const [id, all] of [...byId].sort(([x], [y]) => compare(x, y))) {
    const agreed = JUDGED.every((axis) => same(all, axis));
    const label = decided.get(id) ?? (agreed ? filled(all) : null);
    if (!label) { open.push(id); continue; }
    gold.push({
      ...label,
      id,
      status: decided.has(id) ? 'adjudicated' : all.length > 1 ? 'agreed' : 'single-annotator',
      annotators: all.length,
    });
  }
  return { gold, open };
}

export const words = (task) =>
  `${task.caption} ${task.hashtags.join(' ')}`.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);

/** Same text, or nearly: four in five distinct words shared, and at least five of them. */
export function nearDuplicate(a, b) {
  return similar(new Set(words(a)), new Set(words(b)));
}
export function similar(x, y) {
  if (x.size < 5 || y.size < 5) return x.size > 1 && sha([...x].sort().join(' ')) === sha([...y].sort().join(' '));
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared) >= 0.8;
}

/** Samples that must stay in one split: same creator, or near-duplicate text. */
export function linkedGroups(tasks, key) {
  const parent = new Map(tasks.samples.map((s) => [s.id, s.id]));
  const root = (id) => { while (parent.get(id) !== id) id = parent.get(id); return id; };
  const join = (a, b) => { const [x, y] = [root(a), root(b)].sort(compare); parent.set(y, x); };
  const creator = new Map();
  for (const k of key.samples) {
    if (!parent.has(k.id)) continue;
    if (creator.has(k.group)) join(creator.get(k.group), k.id);
    else creator.set(k.group, k.id);
  }
  const list = tasks.samples;
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) if (nearDuplicate(list[i], list[j])) join(list[i].id, list[j].id);
  const groups = new Map();
  for (const s of list) groups.set(root(s.id), [...(groups.get(root(s.id)) ?? []), s.id]);
  return [...groups.values()];
}

/**
 * sample id → train, dev or test.
 *
 * With `testFrom` (YYYY-MM) the test set is every group seen only from that
 * month on, and a group that spans the boundary stays out of test. Without
 * it, whole groups are drawn by a seeded hash.
 *
 * `exclude` drops samples. `development` keeps them, but they and everything
 * linked to them can never be in test.
 */
export function split(tasks, key, { seed, test = 0.3, dev = 0.2, testFrom = null, exclude = [], development = [] }) {
  if (!seed) throw new Error('a seed is required');
  if (!(test >= 0 && dev >= 0 && test + dev < 1)) throw new Error('test and dev shares must leave room for training');
  if (testFrom && !/^\d{4}-\d{2}$/.test(testFrom)) throw new Error('testFrom must be YYYY-MM');
  const month = new Map(key.samples.map((k) => [k.id, k.month]));
  const skip = new Set(exclude);
  const used = new Set(development);
  const assigned = {};
  for (const group of linkedGroups(tasks, key)) {
    const kept = group.filter((id) => !skip.has(id));
    // A pilot sample shaped the guidelines, so its whole group stays out of test.
    const piloted = kept.length !== group.length || group.some((id) => used.has(id));
    const draw = parseInt(sha(`${seed}:${[...group].sort(compare)[0]}`).slice(0, 12), 16) / 2 ** 48;
    let name;
    if (testFrom) {
      name = group.every((id) => (month.get(id) ?? '') >= testFrom) ? 'test' : draw < dev / (1 - test) ? 'dev' : 'train';
    } else name = draw < test ? 'test' : draw < test + dev ? 'dev' : 'train';
    if (piloted && name === 'test') name = 'dev';
    for (const id of kept) assigned[id] = name;
  }
  return assigned;
}

/** Leaks between test and the rest, as readable strings. */
export function leaks(tasks, key, assigned) {
  return linkedGroups(tasks, key)
    .map((group) => group.filter((id) => assigned[id]))
    .filter((group) => new Set(group.map((id) => assigned[id])).size > 1)
    .map((group) => `${group.length} linked samples are spread over ${[...new Set(group.map((id) => assigned[id]))].sort().join(', ')}`);
}

/** How many test samples are, or are linked to, something already used for development. */
export function usedInTest(tasks, key, assigned, development) {
  const used = new Set(development);
  return linkedGroups(tasks, key).filter((group) => group.some((id) => used.has(id)))
    .flat().filter((id) => assigned[id] === 'test').length;
}

/** Counts that describe a dataset without quoting it. */
export function summarise(tasks, gold, assigned = {}) {
  const count = (values) => Object.fromEntries(
    Object.entries(values.map((v) => v ?? 'not-answered').reduce((t, v) => ({ ...t, [v]: (t[v] ?? 0) + 1 }), {})).sort(([a], [b]) => compare(a, b)));
  return {
    schema: SCHEMA,
    synthetic: tasks.synthetic,
    basis: tasks.basis,
    guidelineVersion: tasks.guidelineVersion,
    samples: tasks.samples.length,
    labelled: gold.length,
    captionState: count(tasks.samples.map((s) => s.captionState)),
    splits: count(Object.values(assigned)),
    status: count(gold.map((g) => g.status)),
    topic: count(gold.map(compared.topic)),
    tone: count(gold.map((g) => g.tone)),
    format: count(gold.map((g) => g.format)),
    language: count(gold.map((g) => g.language)),
    neededSignal: count(gold.flatMap((g) => g.neededSignal ?? [null])),
  };
}

/** Removes samples from any file of this workflow. */
export function withdraw(file, ids) {
  const gone = new Set(ids);
  const next = { ...file };
  for (const field of ['samples', 'annotations', 'gold'])
    if (Array.isArray(next[field])) next[field] = next[field].filter((x) => !gone.has(x.id));
  if (next.splits) next.splits = Object.fromEntries(Object.entries(next.splits).filter(([id]) => !gone.has(id)));
  return next;
}
