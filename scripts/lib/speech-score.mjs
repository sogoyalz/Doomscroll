// Scoring for scripts/compare-speech.mjs. Every option is scored the same way.
const SAME = { okay: 'ok', yeah: 'yes', yep: 'yes', wanna: 'want to', gonna: 'going to', gotta: 'got to', cause: 'because', cuz: 'because', mr: 'mister', dr: 'doctor' };
const FILLER = new Set(['uh', 'um', 'umm', 'uhm', 'hmm', 'mm', 'mmm', 'mhm', 'hm', 'er', 'erm', 'ah', 'oh', 'huh', 'eh']);
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const number = (n) => (n < 20 ? ONES[n] : n < 100 ? `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}` : String(n));

export function words(text) {
  return text
    .toLowerCase()
    .replace(/<[^>]*>|\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[’']/g, '')
    .replace(/\d+/g, (d) => ` ${number(Number(d))} `)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .flatMap((w) => (SAME[w] ?? w).split(' '))
    .filter((w) => w && !FILLER.has(w));
}

/** Fewest words to change, add or drop. */
export function distance(a, b) {
  let row = b.map((_, i) => i + 1);
  row.unshift(0);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

function random(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Middle 95% of the word-error difference over 2,000 redraws of the clips. */
export function spread(rows, seed = 20261223) {
  const next = random(seed);
  const all = [];
  for (let n = 0; n < 2000; n++) {
    let diff = 0;
    let total = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[Math.floor(next() * rows.length)];
      diff += r.wrong - r.before;
      total += r.total;
    }
    all.push((100 * diff) / total);
  }
  all.sort((a, b) => a - b);
  return [all[49], all[1949]];
}

/**
 * What the extension would keep: nothing when the clip is refused.
 *
 * `top`: English must be the likeliest language, leaving out "no speech". This is
 * what the extension does, because the library never lets the model answer "no speech".
 * `share`: English needs that share of the scores of all languages instead.
 * `quiet`: refuse when "no speech" scores higher than this. `sure`: refuse unsure words.
 * With neither `top` nor `share`, "no speech" counts as another language.
 */
export function kept(answer, clean, { english, share, top, quiet = 1, sure = -Infinity } = {}) {
  const heard = answer.languages ?? {};
  if (top) {
    if (!heard.en || Object.values(heard).some((p) => p > heard.en)) return '';
  } else if (share !== undefined) {
    if (!((heard.en ?? 0) >= share)) return '';
  } else if (english === undefined ? answer.language && answer.language !== 'en' : answer.english < english) return '';
  if (answer.quiet > quiet || answer.sure < sure) return '';
  return clean(answer.text ?? '');
}

/** One table row per option: word error rate per English group, then clips that wrongly gave words. */
export function score(clips, options, base = 'today') {
  const groups = [...new Set(clips.map((c) => c.group))];
  const wrongFor = (name, clip) => {
    const truth = words(clip.text);
    return { total: truth.length, wrong: distance(truth, words(options[name][clip.file])) };
  };
  return Object.keys(options).map((name) => {
    const row = { name };
    for (const group of groups) {
      const mine = clips.filter((c) => c.group === group && options[name][c.file] !== undefined);
      if (!mine.length) continue;
      if (mine[0].text) {
        const rows = mine.map((c) => ({ ...wrongFor(name, c), before: options[base] ? wrongFor(base, c).wrong : 0 }));
        const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
        row[group] = {
          clips: mine.length,
          error: (100 * sum('wrong')) / sum('total'),
          change: (100 * (sum('wrong') - sum('before'))) / sum('total'),
          spread: spread(rows),
          lost: mine.filter((c) => !options[name][c.file]).length,
        };
      } else row[group] = { clips: mine.length, worded: mine.filter((c) => options[name][c.file]).length };
    }
    return row;
  });
}
