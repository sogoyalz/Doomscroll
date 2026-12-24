// The measures of MEASURES.md. Pure: `vector(text)` and `topic(text)` are given.
export const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const share = (list) => (list.length ? +(100 * list.filter(Boolean).length / list.length).toFixed(1) : null);
const tally = (map, key, value) => { if (!map[key]) map[key] = []; map[key].push(value); };
const shares = (map) => Object.fromEntries(Object.entries(map).map(([k, list]) => [k, share(list)]));

/** Do rewrites stay and edits move? `clean` is applied to every caption first. */
export function steadiness(items, vector, topic, clean = (text) => text) {
  const kept = {}; const moved = {}; const order = {}; const quiet = [];
  for (const item of items) {
    const base = clean(item.roman);
    const [home, at] = [topic(base), vector(base)];
    quiet.push(home === null);
    for (const [kind, text] of Object.entries(item.same)) tally(kept, kind, topic(clean(text)) === home);
    for (const [kind, text] of Object.entries(item.changed)) {
      if (kind === 'subject') moved.subject = [...(moved.subject ?? []), topic(clean(text)) !== home];
      const far = dot(at, vector(clean(text)));
      for (const other of Object.values(item.same)) tally(order, kind, dot(at, vector(clean(other))) > far);
    }
  }
  const all = (map) => share(Object.values(map).flat());
  return { topicKept: all(kept), topicKeptBy: shares(kept), topicMoved: share(moved.subject), orderRight: all(order), orderRightBy: shares(order), noSubject: share(quiet), rewrites: Object.values(kept).flat().length, pairs: Object.values(order).flat().length };
}

export const FORMS = ['en', 'hi', 'roman'];
/** Is a caption's twin the closest of all captions in another form? */
export function twins(items, vector, clean = (text) => text) {
  const out = {};
  const all = Object.fromEntries(FORMS.map((form) => [form, items.map((i) => Float32Array.from(vector(clean(i[form]))))]));
  for (const from of FORMS) for (const to of FORMS) if (from !== to) {
    out[`${from}→${to}`] = share(all[from].map((at, n) => {
      const close = all[to].map((v) => dot(v, at));
      return close.every((c, k) => k === n || c < close[n]);
    }));
  }
  const rates = Object.values(out);
  return { ...out, mean: +(rates.reduce((a, b) => a + b, 0) / rates.length).toFixed(1) };
}

/** Do the three forms of one caption get the same nearest topic? */
export const sameTopicAcross = (items, topic, clean = (text) => text) =>
  Object.fromEntries([['en', 'hi'], ['en', 'roman'], ['hi', 'roman']].map(([a, b]) => [`${a}/${b}`, share(items.map((i) => topic(clean(i[a])) === topic(clean(i[b]))))]));
