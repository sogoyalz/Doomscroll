// Experiment 1: which frames are kept while a clip plays.
//
//   node research/visual/frames.mjs train|test|second [--json out.json]
//
// Compares today's fixed looks with looks that follow the picture, at the same
// budget of frames, for viewers who stay 3, 6 and 10 seconds. Counts the
// distinct texts and scenes the kept frames show, from the drawing plan.
import { CLIP, BUDGETS, FIXED_LOOKS, LOOK_EVERY, MAX_LOOKS, SELECT, VIEWS, VISIBLE } from './choices.mjs';
import { sceneAt, strength } from './clips.mjs';
import { chooser, lookAt } from './select.mjs';
import { framesOf, loadClips, report } from './video.mjs';
import { isBetterFrame, textScore } from './today.mjs';

const set = process.argv[2];
const { width: W, height: H, fps } = CLIP;
const snap = (t) => Math.min(CLIP.seconds * fps - 1, Math.round((t * fps) / 1000));

/** The numbers of the frames each way keeps, for one view length. */
export function ways(frames, view, looks) {
  const look = (n) => (looks[n] ??= { ...lookAt(frames[n], W, H), today: textScore(frames[n], W, H) });
  const fixed = FIXED_LOOKS.filter((t) => t <= view).map(snap);
  let best = null, kept = null;
  for (const n of fixed) if (isBetterFrame(look(n).today, kept)) { best = n; kept = look(n).today; }
  const out = { 'today, 1 frame': [best], 'fixed looks, up to 3': fixed, 'even spread, 3 (view length known)': [1, 3, 5].map((k) => snap((view * k) / 6)) };
  for (const budget of BUDGETS) {
    const c = chooser(budget, SELECT);
    for (let i = 0; i < MAX_LOOKS && i * LOOK_EVERY + FIXED_LOOKS[0] <= view; i++) { const n = snap(i * LOOK_EVERY + FIXED_LOOKS[0]); c.see(look(n), n); }
    out[`follows the picture, up to ${budget}`] = c.kept().map((k) => k.time);
  }
  return out;
}

const shows = (clip, n) => {
  const t = (n * 1000) / fps;
  return { scene: sceneAt(clip, t), texts: clip.texts.flatMap((x, i) => (x.role !== 'interface' && strength(x, t) >= VISIBLE ? [i] : [])) };
};

if (process.argv[1].endsWith('/frames.mjs')) {
  const rows = {};
  await loadClips(set, async (clip, file) => {
    const frames = await framesOf(file), looks = {};
    for (const view of VIEWS) for (const [way, picks] of Object.entries(ways(frames, view, looks))) {
      const seen = picks.map((n) => shows(clip, n));
      const possible = Array.from({ length: snap(view) + 1 }, (_, n) => shows(clip, n));
      const count = (list, key) => new Set(list.flatMap((s) => s[key])).size;
      const repeated = seen.length - new Set(seen.map((s) => JSON.stringify(s))).size;
      for (const key of ['all', `view ${view / 1000} s`, clip.kind]) {
        const row = ((rows[way] ??= {})[key] ??= { frames: 0, texts: 0, ofTexts: 0, scenes: 0, ofScenes: 0, repeated: 0, views: 0 });
        row.views++; row.frames += seen.length; row.repeated += repeated;
        row.texts += count(seen, 'texts'); row.ofTexts += count(possible, 'texts');
        row.scenes += count(seen, 'scene'); row.ofScenes += count(possible, 'scene');
      }
    }
  });
  const pct = (a, b) => (b ? +((100 * a) / b).toFixed(1) : null);
  const table = Object.fromEntries(Object.entries(rows).map(([way, by]) => [way, Object.fromEntries(Object.entries(by).map(([k, r]) => [k, { textsPct: pct(r.texts, r.ofTexts), scenesPct: pct(r.scenes, r.ofScenes), framesPerView: +(r.frames / r.views).toFixed(2), repeatedPct: pct(r.repeated, r.frames), views: r.views }]))]));
  console.table(Object.fromEntries(Object.entries(table).map(([way, by]) => [way, by.all])));
  report({ experiment: 'frames', set, settings: SELECT, table });
}
