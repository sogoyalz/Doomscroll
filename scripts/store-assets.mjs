// Capture the actual packaged UI with explicitly disclosed synthetic data.
import { chromium } from '@playwright/test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const profile = await mkdtemp(join(tmpdir(), 'doomscroll-store-demo-'));
const extension = resolve('dist');
const output = resolve('store-assets');
await mkdir(output, { recursive: true });
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  // Same override the browser tests accept, for machines without Playwright's own download.
  executablePath: process.env.DOOMSCROLL_CHROME_PATH,
  headless: true,
  viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/src/options/index.html`);
  await page.getByRole('button', { name: 'Start tracking' }).click();
  await page.getByText('Tracking has started').waitFor();
  await page.evaluate(async () => {
    const now = Date.now();
    const examples = [
      ['new standup skit, try not to laugh', 'meme'],
      ['crying again tonight, feeling so lonely', 'sad'],
      ['weekend trip to the mountains', 'wanderlust'],
      ['so happy and grateful today, best day', 'blessed'],
      ['easy paneer recipe for dinner', 'streetfood'],
      ['quick python coding tutorial', 'programming'],
      // No clear topic: the picture must not promise that every Reel gets a label.
      ['you have to see this one', 'fyp'],
      ['wait for the end', 'reels'],
    ];
    for (let i = 0; i < 48; i++) {
      const [captionText, tag] = examples[i % examples.length];
      const startedAt = now - (49 - i) * 20_000;
      const response = await chrome.runtime.sendMessage({
        type: 'REEL_VIEW_LOGGED',
        payload: {
          id: `demo-${i}`,
          reelShortcode: `DEMO${i}`,
          sessionId: 'demonstration-session',
          startedAt,
          endedAt: startedAt + 12_000,
          watchDurationMs: 12_000,
          captionText,
          hashtags: [tag],
          audioName: null,
          authorHandle: 'demo_creator',
        },
      });
      if (!response?.ok) throw new Error('Demo event could not be recorded');
    }
  });
  const label = async (target) => {
    await target.evaluate(() => {
      const banner = document.createElement('div');
      banner.textContent = 'DEMONSTRATION — SYNTHETIC DATA • No personal viewing history';
      banner.style.cssText =
        'position:fixed;inset:auto 0 0 0;margin:0;border:0;width:100%;box-sizing:border-box;background:#17261f;color:#fff;padding:12px;text-align:center;font:14px system-ui;';
      document.body.append(banner);
      // Above the reminder too, which Chrome draws over everything else.
      banner.popover = 'manual';
      banner.showPopover();
    });
  };
  await page.evaluate(async () => {
    const result = await chrome.runtime.sendMessage({type: 'UPDATE_SETTINGS', payload: {timeReminderMinutes: 10, dailyMinutes: 30, dailyReels: 100, dailyWarnPercent: 75}});
    if (!result?.ok) throw new Error('Could not set the synthetic time goal');
  });
  await page.reload();
  await page.getByLabel('Record the reels I watch').waitFor();
  await label(page);
  await page.screenshot({ animations: 'disabled', path: join(output, 'settings-demo.png') });
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/src/popup/index.html`);
  await popup.locator('.hero-value').waitFor();
  await popup.evaluate(() => {
    document.body.style.margin = '30px auto';
  });
  await label(popup);
  await popup.screenshot({ animations: 'disabled', path: join(output, 'dashboard-demo.png') });
  // The reminder, on a made-up page: no Instagram design, account or video.
  await context.route('https://www.instagram.com/**', (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
<meta charset="utf-8"><title>Demonstration</title><style>html,body{margin:0;background:#0d0d10;color:#edecef;font:16px system-ui}
#feed{height:100vh;overflow-y:auto}section{height:100vh;position:relative}.wrap{height:0}
[aria-label="Video player"]{position:absolute;left:440px;top:40px;width:400px;height:660px;border-radius:12px;background:linear-gradient(#27374d,#526d82)}
video{width:400px;height:660px}p,a{color:inherit}</style><div id="feed">${[0, 1].map((i) => `<section data-reel="${i}"><div class="wrap">
<div aria-label="Video player"><video preload="none" src="https://media.example.invalid/${i}.mp4"></video></div></div>
<a aria-label="demo_creator reels" href="/demo_creator/reels/">demo_creator</a><div dir="auto">weekend trip to the mountains</div></section>`).join('')}</div>` }));
  await context.route('https://media.example.invalid/**', (route) => route.abort());
  await page.evaluate(() => chrome.storage.local.set({ 'doomscroll:timeReminder': {
    limitMinutes: 10, spentMs: 598_000, targetMs: 600_000, lastEnd: Date.now(), reminderId: null, delivered: false } }));
  const reel = await context.newPage();
  await reel.goto('https://www.instagram.com/reels/demo/');
  await reel.bringToFront();
  await reel.getByRole('dialog', { name: 'Time for your Reels break?' }).waitFor({ timeout: 30_000 });
  await label(reel);
  await reel.screenshot({ animations: 'disabled', path: join(output, 'reminder-demo.png') });
  console.log('Saved three 1280×800 screenshots of the packaged UI using synthetic data only.');
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
