// The made-up clips: what is in them, and when. The truth comes from here, so
// no person or program had to label anything. Drawn by make-clips.mjs.
import { CLIP } from './choices.mjs';

/** Different sentences for choosing and for measuring. */
const SAY = {
  train: {
    en: ['Three ways to fold a shirt', 'Never skip breakfast again', 'This bridge took nine years', 'Water your plants at night', 'The quiet side of the city', 'Best notes for maths class', 'Slow mornings are the best', 'I built this from old wood', 'Train rides in the rain', 'One pan dinner in minutes', 'Learn this chord today', 'She painted the whole wall'],
    hi: ['सुबह की सैर के फायदे', 'पुराने शहर की गलियां', 'आसान गणित सीखें', 'बारिश में गरम चाय', 'मिट्टी के सुंदर बर्तन', 'रात को पौधों को पानी दें', 'नई किताब की कहानी', 'पहाड़ों पर पहली बर्फ', 'बिना तेल का नाश्ता', 'गांव का पुराना मेला', 'साइकिल से लंबा सफर', 'लकड़ी से बनी नाव'],
    hinglish: ['subah ki sair ke fayde', 'purane sheher ki galiyan', 'aasan maths seekho', 'barish mein garam chai', 'mitti ke sundar bartan', 'raat ko paudhon ko paani do', 'nayi kitaab ki kahani', 'pahadon par pehli barf', 'bina tel ka nashta', 'gaon ka purana mela', 'cycle se lamba safar', 'lakdi se bani naav'],
  },
  test: {
    en: ['Fix a flat tyre yourself', 'The oldest tree in town', 'Read ten pages every day', 'Homemade bread without yeast', 'Night sky over the desert', 'Why cats love small boxes', 'Clean your desk in one go', 'A river that runs backwards', 'First day at the new school', 'Street art you should see', 'Pack light and walk more', 'Grandmother still sings this', 'Two minutes of deep focus', 'Paper planes that fly far', 'Morning market by the sea', 'Draw a face step by step', 'Old radios brought to life', 'Winter soup for the family', 'Half the class got it wrong', 'Follow your own path'],
    hi: ['खुद साइकिल ठीक करें', 'शहर का सबसे पुराना पेड़', 'रोज दस पन्ने पढ़ें', 'बिना खमीर की रोटी', 'रेगिस्तान की रात का आसमान', 'छोटे डिब्बे और बिल्लियां', 'अपनी मेज साफ रखें', 'उल्टी बहने वाली नदी', 'नए स्कूल का पहला दिन', 'दीवारों पर सुंदर चित्र', 'कम सामान ज्यादा सफर', 'दादी का पुराना गीत', 'दो मिनट का ध्यान', 'कागज के हवाई जहाज', 'समुद्र किनारे सुबह का बाजार', 'चेहरा बनाना सीखें', 'पुराने रेडियो की मरम्मत', 'सर्दियों का गरम सूप', 'आधी कक्षा गलत थी', 'अपना रास्ता खुद चुनें'],
    hinglish: ['khud cycle theek karo', 'sheher ka sabse purana ped', 'roz das panne padho', 'bina khameer ki roti', 'registan ki raat ka aasman', 'chhote dibbe aur billiyan', 'apni mez saaf rakho', 'ulti behne wali nadi', 'naye school ka pehla din', 'deewaron par sundar chitra', 'kam samaan zyada safar', 'dadi ka purana geet', 'do minute ka dhyan', 'kagaz ke hawai jahaz', 'samudra kinare subah ka bazaar', 'chehra banana seekho', 'purane radio ki marammat', 'sardiyon ka garam soup', 'aadhi class galat thi', 'apna rasta khud chuno'],
  },
};
/** Made-up buttons and labels in the places where a short-video app puts them. */
const APP = [['Follow', 300, 830, 20], ['quiet.lane.studio', 70, 830, 20], ['Original audio', 40, 905, 17], ['1,204', 478, 560, 16], ['86', 490, 640, 16], ['Liked by moss_and_fern and others', 40, 868, 17], ['Send message', 40, 942, 18]];

export const KINDS = ['still', 'pan', 'cuts', 'fade', 'subtitles', 'moving', 'hard', 'app'];
export const BLANK = ['blank-still', 'blank-pan', 'blank-cuts'];
const END = CLIP.seconds * 1000;

export function random(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}

/** Every clip of one seed. `photos` are file names of backgrounds. */
export function planClips(set, seed, photos) {
  const r = random(seed), out = [];
  const pick = (list) => list[Math.floor(r() * list.length)];
  for (const language of ['en', 'hi', 'hinglish']) {
    const pool = (SAY[set] ?? SAY.test)[language].map((t) => [r(), t]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    let at = 0;
    const say = () => pool[at++ % pool.length];
    const text = (from, to, more = {}) => ({ text: say(), role: 'overlay', from, to, size: 30 + r() * 16, y: 200 + r() * 480, style: pick(['outlined', 'boxed', 'shadow', 'yellow']), turn: 0, fade: 0, ...more });
    const scene = (from, to, more = {}) => ({ photo: pick(photos), from, to, move: 0, dim: 0.75 + r() * 0.35, ...more });
    for (const kind of KINDS) {
      let scenes = [scene(0, END)], texts = [];
      if (kind === 'still') texts = [text(0, END)];
      if (kind === 'pan') { scenes = [scene(0, END, { move: 18 })]; texts = [text(0, END)]; }
      if (kind === 'cuts') {
        scenes = [0, 1, 2, 3, 4].map((n) => scene(n * 2000, (n + 1) * 2000));
        const silent = Math.floor(r() * 5);
        texts = scenes.filter((_, n) => n !== silent).map((s) => text(s.from, s.to));
      }
      if (kind === 'fade') {
        scenes = [scene(0, 3400), scene(3400, 6800), scene(6800, END)].map((s) => ({ ...s, fade: 800 }));
        texts = [text(900, 3000, { fade: 400 }), text(4300, 6400, { fade: 400 }), text(7600, END, { fade: 400 })];
      }
      if (kind === 'subtitles') {
        scenes = [{ ...scene(0, END), head: true }];
        texts = [text(0, END, { y: 130, role: 'static', style: 'boxed' }), ...[0, 1, 2, 3, 4].map((n) => text(n * 2000, (n + 1) * 2000, { y: 790, role: 'subtitle', style: 'outlined', size: 34 }))];
      }
      if (kind === 'moving') { scenes = [scene(0, END, { move: 150, shapes: true })]; texts = [text(0, 5000), text(5000, END)]; }
      if (kind === 'hard') texts = [text(0, 3300, { size: 17, style: 'shadow' }), text(3300, 6600, { style: 'pale' }), text(6600, END, { turn: (r() < 0.5 ? -1 : 1) * (8 + r() * 10) })];
      if (kind === 'app') texts = [text(0, END), ...APP.map(([t, x, y, size]) => ({ text: t, x, y, size, role: 'interface', style: 'shadow', from: 0, to: END, turn: 0, fade: 0 }))];
      out.push({ id: `${set}-${seed}-${language}-${kind}`, set, seed, language, kind, scenes, texts });
    }
  }
  const scene = (from, to, move = 0) => ({ photo: pick(photos), from, to, move, dim: 0.75 + r() * 0.35 });
  for (const kind of BLANK) {
    const scenes = kind === 'blank-cuts' ? [0, 1, 2, 3, 4].map((n) => scene(n * 2000, (n + 1) * 2000)) : [scene(0, END, kind === 'blank-pan' ? 60 : 0)];
    out.push({ id: `${set}-${seed}-none-${kind}`, set, seed, language: 'none', kind, scenes, texts: [] });
  }
  return out;
}

/** How strongly something is shown at a moment, 0 to 1. */
export const strength = (item, t) => {
  if (t < item.from || t >= item.to) return 0;
  return item.fade ? Math.min(1, (t - item.from) / item.fade, item.to < END ? (item.to - t) / item.fade : 1) : 1;
};
/** The scene that fills most of the frame. A crossfade runs over the first `fade` ms of the later scene. */
export const sceneAt = (clip, t) => clip.scenes.findIndex((s, i) => t >= s.from + (i && s.fade ? s.fade / 2 : 0) && t < s.to + (i < clip.scenes.length - 1 && s.fade ? s.fade / 2 : 0));

/** Paints one moment. Runs in the browser page; `photos` maps a name to a picture. */
export function paint(x, clip, t, photos, W, H) {
  const photo = (s) => {
    const p = photos[s.photo], zoom = Math.max(H / p.height, (W * (s.move ? 1.25 : 1)) / p.width) * 1.02;
    const spare = p.width * zoom - W, slide = ((s.move * t) / 1000) % (2 * spare || 1);
    x.filter = `brightness(${s.dim})`;
    x.drawImage(p, -(s.move ? (slide > spare ? 2 * spare - slide : slide) : spare / 2), (H - p.height * zoom) / 2, p.width * zoom, p.height * zoom);
    x.filter = 'none';
  };
  x.fillStyle = '#222'; x.fillRect(0, 0, W, H);
  clip.scenes.forEach((s, i) => {
    if (t < s.from || t >= s.to) return;
    if (i && s.fade && t < s.from + s.fade) { photo(clip.scenes[i - 1]); x.globalAlpha = (t - s.from) / s.fade; }
    photo(s); x.globalAlpha = 1;
    if (s.shapes) for (let n = 0; n < 9; n++) { x.fillStyle = `hsl(${n * 40} 55% ${30 + n * 5}%)`; x.beginPath(); x.arc((n * 131 + t * (0.05 + n * 0.02)) % (W + 160) - 80, 140 + n * 85, 26 + n * 5, 0, 7); x.fill(); }
    if (s.head) { // A drawn figure, not a person.
      const nod = Math.sin(t / 300) * 6;
      x.fillStyle = '#3d5a80'; x.beginPath(); x.ellipse(W / 2, 800, 210, 230, 0, 0, 7); x.fill();
      x.fillStyle = '#d9a07a'; x.beginPath(); x.ellipse(W / 2, 430 + nod, 115, 150, 0, 0, 7); x.fill();
      x.fillStyle = '#2b1d14'; x.fillRect(W / 2 - 55, 400 + nod, 22, 12); x.fillRect(W / 2 + 33, 400 + nod, 22, 12);
      x.beginPath(); x.ellipse(W / 2, 505 + nod, 32, 4 + 12 * Math.abs(Math.sin(t / 110)), 0, 0, 7); x.fill();
    }
  });
  for (const item of clip.texts) {
    const on = item.from <= t && t < item.to ? Math.min(1, item.fade ? (t - item.from) / item.fade : 1, item.fade && item.to < clip.scenes.at(-1).to ? (item.to - t) / item.fade : 1) : 0;
    if (on <= 0) continue;
    let size = item.size; const left = item.x ?? 28;
    x.font = `bold ${size}px sans-serif`;
    const wide = x.measureText(item.text).width;
    if (item.x === undefined && wide > W - 56) { size *= (W - 56) / wide; x.font = `bold ${size}px sans-serif`; }
    x.save(); x.globalAlpha = on; x.translate(left, item.y); x.rotate((item.turn * Math.PI) / 180);
    if (item.style === 'boxed') { x.fillStyle = 'white'; x.fillRect(-10, -size, x.measureText(item.text).width + 20, size * 1.45); x.fillStyle = '#111'; }
    if (item.style === 'outlined') { x.lineWidth = size / 6; x.lineJoin = 'round'; x.strokeStyle = 'black'; x.strokeText(item.text, 0, 0); x.fillStyle = 'white'; }
    if (item.style === 'yellow') { x.lineWidth = size / 8; x.lineJoin = 'round'; x.strokeStyle = '#222'; x.strokeText(item.text, 0, 0); x.fillStyle = '#ffd60a'; }
    if (item.style === 'shadow') { x.shadowColor = 'rgba(0,0,0,.7)'; x.shadowBlur = 4; x.fillStyle = 'white'; }
    if (item.style === 'pale') { x.fillStyle = 'rgba(120,120,120,.85)'; x.fillRect(-10, -size, x.measureText(item.text).width + 20, size * 1.45); x.fillStyle = 'rgb(175,175,175)'; }
    x.fillText(item.text, 0, 0); x.restore();
  }
}
