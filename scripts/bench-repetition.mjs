// node --expose-gc scripts/bench-repetition.mjs
// Isolate per-observation demand from the browser history benchmark.
import { loadModule } from './lib/sheet.mjs';
const { RepetitionWindow } = await loadModule('src/shared/repetition.ts');
const { classify } = await loadModule('src/shared/classifier.ts');
const samples = ['dil toot gaya','main udas nahi hoon','प्यार','मैं उदास नहीं हूँ','piyar',
  'dil tut gaya','bohot udas','नहीं उदास','sad','anxiety','happy'];
for (const scenario of ['classifier', 'typical', 'long', 'fast', 'missing', 'tabs']) {
  const detector = new RepetitionWindow();
  const n = scenario === 'long' ? 50000 : 2000;
  const times = [];
  const dt = scenario === 'fast' ? 260 : 4500;
  for (let i = 0; i < n+200; i++) {
    const event = { reelShortcode: 'source'+i, startedAt: i*dt, endedAt: (i+1)*dt, sessionId:'s',
      captionText: scenario === 'missing' ? null : scenario === 'classifier' ? samples[i%samples.length] :
        'volcano eruption evacuation update from the mountain village ' + i,
      hashtags: [], audioName: null };
    const start = performance.now();
    if (scenario === 'classifier') classify(event);
    else detector.observe(event, scenario === 'tabs' ? 'doc'+(i%2) : 'doc', 120000);
    if (i>=200) times.push(performance.now()-start);
  }
  times.sort((a,b)=>a-b);
  console.log(scenario, n, 'median/p95 ms', times[n/2], times[n*0.95]);
}
if (globalThis.gc) {
  const windows = [];
  globalThis.gc();
  const start = process.memoryUsage();
  for (let i=0; i<500; i++) {
    const window = new RepetitionWindow();
    for (let j=0;j<6;j++) window.observe({reelShortcode:'sample'+j,sessionId:'s',startedAt:j,endedAt:j+1,
      captionText:'volcano eruption evacuation update from the mountain village '+i}, 'doc',120000);
    windows.push(window);
  }
  globalThis.gc();
  const end = process.memoryUsage();
  console.log('approx. retained heap + typed array bytes per full window',
    (end.heapUsed - start.heapUsed + end.arrayBuffers - start.arrayBuffers)/windows.length);
}
