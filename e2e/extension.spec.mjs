import {parseCSV, toObjects} from '../scripts/lib/sheet.mjs';
import { test as base, expect, chromium } from '@playwright/test';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildId } from '../scripts/lib/build-id.mjs';
import { archiveName, engineOf, isModelManifest, modelEnabled, textModel } from '../scripts/lib/build-variant.mjs';

const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);
const model = modelEnabled();
// Seeded history must carry the packaged classifier's version, or it is rightly ignored.
const classifier = Number(/LEXICON_VERSION = (\d+)/.exec(readFileSync(new URL('../src/shared/lexicon.ts', import.meta.url), 'utf8'))[1]);
const artifact = archiveName(version, model, engineOf());
/** The text engine in a model build. The usual one is nli. */
const textEngine = engineOf();
const engineIds = { nli: 'deberta-nli-q8-v1', e5: 'e5-small-q8-describe-v1', 'e5-mini': 'e5-mini-q8-describe-v1' };

const test = base.extend({
  notificationsGranted: [false, { option: true }],
  trackingStarted: [true, { option: true }],
});

let context, worker, options, extensionId, profile;
const axe = readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
/** Automatic accessibility rules on the whole page. They find only part of the possible problems. */
async function audit(page) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await window.axe.run()).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))).toEqual([]);
}
const fixture = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0}#feed{height:100vh;overflow-y:auto}section{height:100vh;position:relative}
.zero-wrap{height:0}[aria-label="Video player"]{position:absolute;height:70vh}video{width:200px;height:100px}
</style></head><body><div id="feed">${Array.from(
  { length: 7 },
  (_, i) => `
<section data-reel="${i}"><div class="zero-wrap"><div aria-label="Video player"><video preload="none" src="https://media.example.invalid/${i}.mp4"></video></div>
<a aria-label="synthetic_creator reels" href="/synthetic_creator/reels/">synthetic_creator</a>
<div dir="auto">crying again tonight, feeling so lonely <a href="/explore/tags/sad/">#sad</a></div>
<a href="/reels/audio/123/"><span dir="auto">Example Artist · Example Track</span></a></div></section>`,
).join('')}
</div><script>document.querySelectorAll('[data-reel]').forEach((el,i)=>{
el.__reactFiber$fixture={memoizedProps:{},return:null};
let stack={memoizedProps:{media:{code:'SYNTHETIC0'+i}},return:el.__reactFiber$fixture};
for(let depth=0;depth<60;depth++) stack={memoizedProps:{},return:stack};
el.querySelector('video').__reactFiber$fixture=stack;
});</script></body></html>`;

function packagedManifest() {
  return JSON.parse(readFileSync(join(profile, 'packaged-extension', 'manifest.json'), 'utf8'));
}

async function send(type, payload = {}) {
  return options.evaluate(
    async ({ type, payload }) => {
      const reply = await chrome.runtime.sendMessage({ type, payload });
      if (!reply?.ok) throw new Error(reply?.error ?? 'No reply');
      return reply.data;
    },
    { type, payload },
  );
}
/** Opens one closed part of Settings, the way a person does. */
async function openPart(name) {
  await options.locator('summary').filter({ hasText: new RegExp(`^${name}$`) }).click();
}
async function events() {
  return worker.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('doomscroll');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('reelEvents');
          const request = tx.objectStore('reelEvents').getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
          tx.oncomplete = () => db.close();
        };
      }),
  );
}
async function feed() {
  const page = await context.newPage();
  await page.goto('https://www.instagram.com/reels/synthetic/');
  await expect(page.locator('[data-reel-code]').first()).toHaveAttribute(
    'data-reel-code',
    'SYNTHETIC00',
  );
  return page;
}
async function advance(page, index) {
  await page.evaluate((i) => {
    document.getElementById('feed').scrollTop = innerHeight * i;
  }, index);
}

async function launchProfile({ install } = {}) {
  const extension = join(profile, 'packaged-extension');
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    executablePath: process.env.DOOMSCROLL_CHROME_PATH,
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: [...(process.env.DOOMSCROLL_CHROME_PATH ? ['--headless=new'] : []), ...(install ? ['--enable-unsafe-extension-debugging'] : [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`])],
    ...(install && { ignoreDefaultArgs: ['--disable-extensions'] }),
  });
  await install?.(extension);
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;
  await context.route('https://www.instagram.com/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: fixture,
    }),
  );
  await context.route('https://media.example.invalid/**', (route) => route.abort());
  options = await context.newPage();
  const optionsUrl = `chrome-extension://${extensionId}/src/options/index.html`;
  // Chrome opens this same page itself after an install, and can use this blank
  // tab for it, which stops our load. Only that collision is tried again.
  const collision = [`interrupted by another navigation to "${optionsUrl}"`, `net::ERR_ABORTED at ${optionsUrl}`];
  for (let attempt = 1; ; attempt++) {
    try {
      await options.goto(optionsUrl);
      break;
    } catch (error) {
      if (attempt === 3 || !collision.some((text) => String(error).includes(text))) throw error;
      await options.waitForTimeout(300);
    }
  }
  await expect(options.getByLabel('Record the reels I watch')).toBeVisible();
}
/**
 * The setup card stands in for the reminder controls until it is answered, so a
 * test that needs those controls answers "Not now" first, as a person would.
 */
async function showReminderControls() {
  await expect(options.locator('#reminders-heading, #reminder-setup-heading')).toBeVisible();
  const notNow = options.getByRole('button', { name: 'Not now' });
  if (await notNow.isVisible()) await notNow.click();
  await expect(options.getByRole('heading', { name: 'Reminders', exact: true })).toBeVisible();
}
/** A new profile records nothing until someone presses the button. */
async function startTracking() {
  await options.getByRole('button', { name: 'Start tracking' }).click();
  await expect.poll(async () => (await send('GET_SETTINGS')).trackingEnabled).toBe(true);
}

test.beforeEach(async ({ notificationsGranted, trackingStarted }) => {
  profile = await mkdtemp(join(tmpdir(), 'doomscroll-browser-'));
  const extracted = join(profile, 'packaged-extension');
  // Test exactly what users receive, rather than only the build directory.
  const digest = createHash('sha256').update(readFileSync(artifact)).digest('hex');
  expect(readFileSync(artifact + '.sha256', 'utf8').trim()).toBe(`${digest}  ${artifact}`);
  execFileSync('unzip', ['-q', resolve(artifact), '-d', extracted]);
  const manifestPath = join(extracted, 'manifest.json');
  const packagedManifest = readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(packagedManifest);
  expect(manifest.version).toBe(version);
  expect(isModelManifest(manifest)).toBe(model);
  expect(Number(manifest.minimum_chrome_version)).toBeGreaterThanOrEqual(116);
  if (notificationsGranted) {
    // Headless Chromium can't click the native optional-permission prompt. Seed the
    // grant in this disposable profile, then restore the exact ZIP before exercising it.
    expect(manifest.optional_permissions).toContain('notifications');
    manifest.permissions.push('notifications');
    manifest.optional_permissions = manifest.optional_permissions.filter((p) => p !== 'notifications');
    await writeFile(manifestPath, JSON.stringify(manifest));
    await launchProfile();
    await context.close();
    await writeFile(manifestPath, packagedManifest);
  }
  await launchProfile();
  if (trackingStarted) await startTracking();
});
test.afterEach(async () => {
  await context?.close();
  if (profile) await rm(profile, { recursive: true, force: true });
});

test('packaged popup and settings load with a working pause control', async () => {
  await showReminderControls();
  const toggle = options.getByLabel('Allow Doomscroll to interrupt me');
  if (packagedManifest().permissions.includes('offscreen')) await expect(toggle).toBeDisabled();
  else await expect(toggle).toHaveCount(0);
  await options.locator('label.toggle').filter({ hasText: 'Record the reels I watch' }).click();
  await expect.poll(async () => (await send('GET_SETTINGS')).trackingEnabled).toBe(false);
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  await expect(popup.getByRole('heading', { name: 'Doomscroll' })).toBeVisible();
  await expect(popup.locator('body')).not.toContainText('Couldn’t load');
  const pausedFeed = await context.newPage();
  await pausedFeed.goto('https://www.instagram.com/reels/synthetic/');
  await expect(pausedFeed.locator('html')).toHaveAttribute('data-reel-watch', 'off');
  await expect(pausedFeed.locator('[data-reel-code]')).toHaveCount(0);
});

test('reminder setup turns on only what is chosen, and "not now" changes nothing', async () => {
  const card = options.getByRole('region', { name: 'Choose your reminders' });
  await expect(card).toBeVisible();
  const before = await send('GET_SETTINGS');
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(card).toHaveCount(0);
  await options.reload();
  await expect(options.getByRole('region', { name: 'Choose your reminders' })).toHaveCount(0);
  expect(await send('GET_SETTINGS')).toEqual(before);

  await options.getByRole('button', { name: 'Walk me through choosing reminders' }).click();
  const reopened = options.getByRole('region', { name: 'Choose your reminders' });
  await reopened.getByLabel('Remind me in a session after').selectOption('15');
  await reopened.getByRole('button', { name: 'Save my reminders' }).click();
  await expect(reopened).toHaveCount(0);
  const after = await send('GET_SETTINGS');
  expect(after.timeReminderMinutes).toBe(15);
  expect(after.interventionEnabled).toBe(false);
  expect(after.reminderChannel).toBe('page');
});

test('a reminder chosen on a small screen keeps Save in view, and saving moves the keyboard on', async () => {
  await options.setViewportSize({ width: 1000, height: 600 });
  const card = options.getByRole('region', { name: 'Choose your reminders' });
  await card.getByLabel('Remind me in a session after').selectOption('15');
  const save = card.getByRole('button', { name: 'Save my reminders' });
  // Not scrolled to: it must already be there.
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(card.getByText('Not saved yet.')).toBeInViewport({ ratio: 1 });
  // The bar covers no control reached with Tab.
  await card.getByLabel('Remind me in a session after').focus();
  for (let i = 0; i < 8; i++) {
    await options.keyboard.press('Tab');
    expect(await options.evaluate(() => {
      const control = document.activeElement.getBoundingClientRect();
      const bar = document.querySelector('.setup-footer');
      return bar.contains(document.activeElement) || control.bottom <= bar.getBoundingClientRect().top;
    })).toBe(true);
  }
  await save.focus();
  await options.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await expect(options.getByRole('heading', { name: 'Reminders', exact: true })).toBeFocused();
  expect((await send('GET_SETTINGS')).timeReminderMinutes).toBe(15);
});

test('deleting history says so, and says that a limit stays on', async () => {
  await send('UPDATE_SETTINGS', { dailyMinutes: 30 });
  await options.reload();
  options.on('dialog', (dialog) => void dialog.accept());
  await options.getByRole('button', { name: 'Delete history' }).click();
  const message = options.locator('#deleted');
  await expect(message).toBeFocused();
  await expect(message).toContainText('Your history is deleted.');
  await expect(message).toContainText('Your limits and reminders stay on');
  await expect(options.locator('body')).not.toContainText('Reminders are off until you choose them');
  await audit(options);
  await options.reload();
  await expect(options.locator('#welcome')).toContainText('Your limits and reminders are on.');
  await expect(options.locator('body')).not.toContainText('Reminders are off until you choose them');
  expect((await send('GET_SETTINGS')).dailyMinutes).toBe(30);
});

test('production ignores an old personalized opt-in and saves views without running the detector', async () => {
  test.skip(packagedManifest().permissions.includes('offscreen'), 'rules build only');
  await expect(options.getByText('Experimental: personalized reminder')).toHaveCount(0);
  // An upgrade can inherit a raw preference written before the build restriction.
  await options.evaluate(async () => {
    const key = 'doomscroll:settings';
    const saved = (await chrome.storage.local.get(key))[key];
    await chrome.storage.local.set({ [key]: { ...saved, interventionEnabled: true, dailyMinutes: 30 } });
  });
  expect(await send('GET_SETTINGS')).toMatchObject({ interventionEnabled: false, dailyMinutes: 30 });
  await send('UPDATE_SETTINGS', { interventionEnabled: true });
  await options.reload();
  expect(await send('GET_SETTINGS')).toMatchObject({ interventionEnabled: false, dailyMinutes: 30 });
  await expect(options.getByText('Categories worth flagging')).toHaveCount(0);
  const page = await feed();
  await watchNext(page, 1);
  expect(await send('GET_DETECTION_LOG', { limit: 1 })).toEqual([]);
});

test('reminders can be switched off after their baseline expires', async () => {
  test.skip(!packagedManifest().permissions.includes('offscreen'), 'experimental personalized reminders');
  await send('UPDATE_SETTINGS', { interventionEnabled: true });
  await options.reload();
  const toggle = options.getByRole('checkbox', { name: /Allow Doomscroll to interrupt me/ });
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled();
  await options.locator('label.toggle').filter({ has: toggle }).click();
  await expect.poll(async () => (await send('GET_SETTINGS')).interventionEnabled).toBe(false);
  await expect(toggle).toBeDisabled();
});

test('a declined desktop notification test leaves automatic reminders and history alone', async () => {
  // The optional-permission dialog is browser UI. Simulate declining it in this page only.
  await options.evaluate(() => {
    chrome.permissions.request = async () => false;
  });
  await showReminderControls();
  await options.getByLabel('Show reminders').selectOption('desktop');
  const button = options.getByRole('button', { name: 'Test desktop notification' });
  await button.click();
  await expect(options.getByRole('status').filter({ hasText: 'Allow the notification permission' })).toBeVisible();
  await expect(button).toBeEnabled();
  expect((await send('GET_SETTINGS')).interventionEnabled).toBe(false);
  expect(await send('GET_INTERVENTION_LOG')).toHaveLength(0);
});

test('the page reminder test reaches an open Instagram page without tab access and records nothing', async () => {
  await showReminderControls();
  const button = options.getByRole('button', { name: 'Test reminder on the Instagram page' });
  await button.click();
  await expect(options.getByRole('status').filter({ hasText: 'No open Instagram page answered' })).toBeVisible();

  const page = await feed();
  const before = (await events()).length;
  await options.bringToFront();
  await button.click();
  await expect(options.getByText('A sample reminder is showing', { exact: false })).toBeVisible();
  await expect(page.locator('#reel-notice')).toHaveCount(1);
  expect(await send('GET_INTERVENTION_LOG')).toHaveLength(0);
  expect((await events()).length).toBe(before);
  expect(await options.evaluate(async () =>
    (await chrome.storage.local.get('doomscroll:testNotice'))['doomscroll:testNotice'])).toBeUndefined();
});

test('a reminder card opens above the diagnostic panel', async () => {
  await send('UPDATE_SETTINGS', { debugHud: true });
  const page = await feed();
  await expect(page.locator('#reel-diag')).toHaveCount(1);
  await options.evaluate(() => chrome.storage.local.set({ 'doomscroll:testNotice': { id: 'layer', at: Date.now() } }));
  const card = page.locator('#reel-notice');
  await expect(card).toHaveCount(1);
  // Hit testing skips the panel, which ignores the pointer, so make it count here.
  const front = await page.evaluate(() => {
    const panel = document.querySelector('#reel-diag').shadowRoot.querySelector('.panel');
    panel.style.pointerEvents = 'auto';
    const notice = document.querySelector('#reel-notice').shadowRoot.querySelector('.card').getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const x = (Math.max(box.left, notice.left) + Math.min(box.right, notice.right)) / 2;
    const y = (Math.max(box.top, notice.top) + Math.min(box.bottom, notice.bottom)) / 2;
    return { overlap: box.right > notice.left && box.bottom > notice.top, top: document.elementFromPoint(x, y)?.id };
  });
  expect(front).toEqual({ overlap: true, top: 'reel-notice' });
});

test('Settings answers why there is no reminder and no label, and keeps technical parts closed', async () => {
  await showReminderControls();
  await expect(options.getByText('Show the diagnostic panel on Instagram')).toBeHidden();
  await expect(options.getByText('No reminder is switched on.', { exact: false })).toBeHidden();
  const why = options.locator('summary').filter({ hasText: 'Why no reminder?' });
  await why.focus();
  await options.keyboard.press('Enter');
  await expect(options.getByText('No reminder is switched on.', { exact: false })).toBeVisible();
  await options.getByLabel('Remind me after').selectOption('1');
  await expect(options.getByText('Time: 0s of 1m counted.', { exact: false })).toBeVisible();

  const page = await feed();
  await page.waitForTimeout(400);
  await advance(page, 1);
  await expect.poll(async () => (await events()).length).toBe(1);
  await options.bringToFront();
  await options.getByRole('button', { name: 'Why no label?' }).click();
  await expect(options.getByText('1 of 1 Reels got a label.')).toBeVisible();
  await expect(options.getByRole('button', { name: 'Check again' })).toBeFocused();

  await openPart('Advanced');
  for (const part of ['Diagnostic panel', 'Temporary classification inspector', 'What Doomscroll could understand'])
    await expect(options.getByRole('heading', { name: part, exact: true })).toBeVisible();
  // The normal build runs no pattern check, so it offers the log only when an earlier build left entries.
  const log = options.getByRole('heading', { name: 'Detection log', exact: true });
  const exportLog = options.getByRole('button', { name: 'Export detection log' });
  if (!isModelManifest(packagedManifest())) {
    await expect(log).toHaveCount(0);
    await expect(exportLog).toHaveCount(0);
    await options.evaluate((at) => new Promise((done, fail) => {
      const open = indexedDB.open('doomscroll');
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('detectionLog', 'readwrite');
        tx.objectStore('detectionLog').put({ id: 'earlier', at, lastAt: at, occurrences: 3, sessionId: 's', detected: false,
          category: null, share: 0, baselineShare: 0, ratio: 0, windowSample: 0, chargedSample: 0, baselineSample: 0,
          streak: 0, reason: 'insufficient-history', trigger: null, baselineShareLong: 0, pacePerSec: 0, hourOfDay: 9, wouldHaveActed: false });
        tx.oncomplete = () => { open.result.close(); done(); };
      };
    }), Date.now());
    await options.reload();
    await openPart('Advanced');
  }
  await expect(log).toBeVisible();
  const saved = options.waitForEvent('download');
  await exportLog.click();
  const lines = readFileSync(await (await saved).path(), 'utf8').trim().split('\n');
  expect(lines.length).toBeGreaterThan(1);
});

test('real content scripts record scrolling, extract audio, and respect SPA privacy exclusions', async () => {
  await send('UPDATE_SETTINGS', { debugHud: true });
  const page = await feed();
  await page.waitForTimeout(400); // Exercise the real 250ms dwell threshold.
  await advance(page, 1);
  await expect.poll(async () => (await events()).length).toBe(1);
  await expect(page.locator('#reel-diag')).toContainText(
    'reels: 1  saved: 1  skipped: 0  unconfirmed: 0',
  );
  expect((await events())[0]).toMatchObject({
    reelShortcode: 'SYNTHETIC00',
    audioName: 'Example Artist · Example Track',
    category: 'sad',
  });
  await page.evaluate(() => history.pushState({}, '', '/direct/inbox/'));
  await advance(page, 2);
  await page.waitForTimeout(1200); // Includes the privacy-surface heartbeat.
  expect(await events()).toHaveLength(1);
  await page.evaluate(() => history.pushState({}, '', '/reels/synthetic/'));
  // Tracking resumes on the next one-second heartbeat, and the view then needs
  // 250 ms to count: up to 1250 ms, so a shorter wait fails now and then.
  await page.waitForTimeout(2000);
  await advance(page, 0);
  await expect.poll(async () => (await events()).length).toBe(2);
  await expect(page.locator('#reel-diag')).toContainText(
    'reels: 2  saved: 2  skipped: 0  unconfirmed: 0',
  );
  expect((await events()).map((view) => view.reelShortcode).sort()).toEqual([
    'SYNTHETIC00',
    'SYNTHETIC02',
  ]);
  await page.evaluate(() => history.pushState({}, '', '/accounts/edit/'));
  await advance(page, 1);
  await page.waitForTimeout(1200);
  expect(await events()).toHaveLength(2);
  const accounts = await context.newPage();
  await accounts.goto('https://www.instagram.com/accounts/edit/');
  await expect(accounts.locator('[data-reel-code]')).toHaveCount(0);
  await expect(accounts.locator('#reel-diag')).toHaveCount(0);
  expect(await events()).toHaveLength(2);
});

test('the default 20-reel block is delivered and its dismiss delay can always expire', async () => {
  test.skip(!packagedManifest().permissions.includes('offscreen'), 'experimental personalized reminders');
  const now = Date.now();
  await options.evaluate(async ({ now, classifier }) => {
    const open = indexedDB.open('doomscroll');
    await new Promise((resolve, reject) => {
      open.onsuccess = resolve;
      open.onerror = reject;
    });
    const db = open.result;
    const tx = db.transaction('dailyAggregates', 'readwrite');
    for (let i = 1; i <= 7; i++) {
      const date = new Date(now);
      date.setDate(date.getDate() - i);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      tx.objectStore('dailyAggregates').put({
        date: key,
        totalReels: 100,
        totalMinutes: 10,
        avgReelsPerSec: 0.1,
        longestBingeMs: 60_000,
        categoryBreakdown: { joyful: 90, sad: 10 },
        evidence: { version: classifier, counts: { joyful: 90, sad: 10 } },
      });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = reject;
    });
    db.close();
    await chrome.storage.local.set({
      'doomscroll:session': { id: 'synthetic-session', lastActivityAt: now },
    });
  }, { now, classifier });
  await send('UPDATE_SETTINGS', { interventionEnabled: true });
  for (let i = 0; i < 19; i++)
    await send('REEL_VIEW_LOGGED', {
      id: `seed-${i}`,
      reelShortcode: `seed-${i}`,
      sessionId: 'synthetic-session',
      startedAt: now - (20 - i) * 6000,
      endedAt: now - (20 - i) * 6000 + 5000,
      watchDurationMs: 5000,
      captionText: 'crying again tonight, feeling so lonely',
      hashtags: ['sad'],
      audioName: null,
      authorHandle: 'synthetic_creator',
    });
  const page = await feed();
  await page.waitForTimeout(400);
  await advance(page, 1);
  const keep = page.getByRole('button', { name: /Keep scrolling/ });
  await expect(keep).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Take a break' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(keep).toBeEnabled({ timeout: 15_000 });
  await keep.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const log = await send('GET_INTERVENTION_LOG');
  expect(log[0]).toMatchObject({ level: 'block', streak: 20, outcome: 'bypassed' });
  expect(log[0].deliveredAt).toBeGreaterThan(0);
});

test('a history with too few clear labels is told that the personalized reminder may never start', async () => {
  test.skip(!packagedManifest().permissions.includes('offscreen'), 'experimental personalized reminders');
  await options.evaluate(async (classifier) => {
    const open = indexedDB.open('doomscroll');
    await new Promise((done, fail) => { open.onsuccess = done; open.onerror = fail; });
    const tx = open.result.transaction('dailyAggregates', 'readwrite');
    for (let ago = 1; ago <= 14; ago++) {
      const at = new Date();
      at.setDate(at.getDate() - ago);
      const date = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
      const counts = { food: 4, ...(ago <= 10 && { sad: 1 }) };
      tx.objectStore('dailyAggregates').put({ date, totalReels: 60, totalMinutes: 10, avgReelsPerSec: 0.1, longestBingeMs: 60_000,
        categoryBreakdown: { ...counts, neutral: 40 }, evidence: { version: classifier, counts } });
    }
    await new Promise((done, fail) => { tx.oncomplete = done; tx.onerror = fail; });
    open.result.close();
  }, classifier);
  await send('UPDATE_SETTINGS', { interventionEnabled: true });
  await options.reload();
  const said = 'Of 840 Reel views in the last 14 days, 10 had a clear emotional tone. It needs 20.';
  const advice = 'Use a time or Reel limit instead';
  await expect(options.locator('.gate')).toContainText(said);
  await expect(options.locator('.gate')).toContainText(advice);
  await openPart('Why no reminder\\?');
  await openPart('Full status');
  await expect(options.getByText('On, but not working yet.')).toContainText(said);
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 380, height: 760 });
  await popup.goto('chrome-extension://' + extensionId + '/src/popup/index.html');
  await expect(popup.getByText('may never start', { exact: true })).toBeVisible();
  await expect(popup.locator('.strip-note')).toContainText(`${said} Labels Doomscroll is not sure of do not count. ${advice}`);
  await expect(popup.locator('.ticks')).toHaveCount(0);
  for (const page of [options, popup]) {
    await audit(page);
  }
  if (process.env.DOOMSCROLL_OUTLOOK_SHOT) {
    await popup.screenshot({ path: `${process.env.DOOMSCROLL_OUTLOOK_SHOT}-popup.png`, fullPage: true });
    await options.getByText('On, but not working yet.').scrollIntoViewIfNeeded();
    await options.screenshot({ path: `${process.env.DOOMSCROLL_OUTLOOK_SHOT}-status.png` });
    await options.locator('.gate').scrollIntoViewIfNeeded();
    await options.screenshot({ path: `${process.env.DOOMSCROLL_OUTLOOK_SHOT}-gate.png` });
  }
  // Setting a limit changes the advice, not the finding.
  await send('UPDATE_SETTINGS', { reelReminderCount: 30 });
  await options.reload();
  await expect(options.locator('.gate')).toContainText('Your time or Reel limit needs no history.');
});

async function seedBaselineAndSession(now) {
  await options.evaluate(async ({ now, classifier }) => {
    const open = indexedDB.open('doomscroll');
    await new Promise((resolve, reject) => {
      open.onsuccess = resolve;
      open.onerror = reject;
    });
    const db = open.result;
    const tx = db.transaction('dailyAggregates', 'readwrite');
    for (let i = 1; i <= 7; i++) {
      const date = new Date(now);
      date.setDate(date.getDate() - i);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      tx.objectStore('dailyAggregates').put({
        date: key,
        totalReels: 100,
        totalMinutes: 10,
        avgReelsPerSec: 0.1,
        longestBingeMs: 60_000,
        categoryBreakdown: { joyful: 90, sad: 10 },
        evidence: { version: classifier, counts: { joyful: 90, sad: 10 } },
      });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = reject;
    });
    db.close();
    await chrome.storage.local.set({
      'doomscroll:session': { id: 'synthetic-session', lastActivityAt: now },
    });
  }, { now, classifier });
}
async function seedSadRun(now, from, to) {
  for (let i = from; i < to; i++)
    await send('REEL_VIEW_LOGGED', {
      id: `run-${i}`,
      reelShortcode: `run-${i}`,
      sessionId: 'synthetic-session',
      startedAt: now - (40 - i) * 6000,
      endedAt: now - (40 - i) * 6000 + 5000,
      watchDurationMs: 5000,
      captionText: 'crying again tonight, feeling so lonely',
      hashtags: ['sad'],
      audioName: null,
      authorHandle: 'synthetic_creator',
    });
}

test('popup shows whether automatic reminders are off, enabled, or paused', async () => {
  test.skip(!packagedManifest().permissions.includes('offscreen'), 'experimental personalized reminders');
  await seedBaselineAndSession(Date.now());
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  await expect(popup.getByText('Automatic reminders are off.', { exact: false })).toBeVisible();
  await send('UPDATE_SETTINGS', { interventionEnabled: true });
  await popup.reload();
  await expect(popup.getByText('Automatic reminders are on', { exact: false })).toBeVisible();
  await popup.getByRole('button', { name: 'Pause tracking' }).click();
  await expect(popup.getByText('Automatic reminders are paused', { exact: false })).toBeVisible();
});

test('reminders can be paused for an hour from the popup and resumed, with tracking left on', async () => {
  await send('UPDATE_SETTINGS', { trackingEnabled: true, dailyMinutes: 30, remindersPausedUntil: 0 });
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  const before = Date.now();
  await popup.getByRole('button', { name: 'Pause for 1 hour' }).click();
  await expect(popup.getByRole('status').filter({ hasText: 'Paused until' })).toBeVisible();
  const paused = (await send('GET_SETTINGS')).remindersPausedUntil;
  expect(paused).toBeGreaterThanOrEqual(before + 3_590_000);
  expect(paused).toBeLessThanOrEqual(Date.now() + 3_600_000);
  expect((await send('GET_SETTINGS')).trackingEnabled).toBe(true);
  // Keyboard users keep their place: the button that replaced the one pressed has focus.
  await expect(popup.getByRole('button', { name: 'Resume reminders now' })).toBeFocused();
  await popup.keyboard.press('Enter');
  await expect(popup.getByRole('button', { name: 'Pause for 1 hour' })).toBeFocused();
  await expect(popup.getByRole('button', { name: 'Pause for the rest of today' })).toBeVisible();
  expect((await send('GET_SETTINGS')).remindersPausedUntil).toBe(0);
  await popup.close();
});
/** Scrolls to a reel and waits until the view that just ended is stored. */
async function watchNext(page, index) {
  const before = (await events()).length;
  await page.waitForTimeout(400);
  await advance(page, index);
  await expect.poll(async () => (await events()).length).toBeGreaterThan(before);
}

test('interruptions stay silent when off, then escalate once per level in the packaged extension', async () => {
  test.skip(!packagedManifest().permissions.includes('offscreen'), 'experimental personalized reminders');
  const now = Date.now();
  await seedBaselineAndSession(now);
  await seedSadRun(now, 0, 9);
  const page = await feed();

  // Switched off (the default): a qualifying run is logged but never shown.
  await watchNext(page, 1);
  await page.waitForTimeout(800);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await send('GET_INTERVENTION_LOG')).toHaveLength(0);
  const [latest] = await send('GET_DETECTION_LOG', { limit: 1 });
  expect(latest).toMatchObject({ detected: true, category: 'sad', wouldHaveActed: false });

  // Switched on, but the run's category is not one the user watches.
  await send('UPDATE_SETTINGS', { interventionEnabled: true, watchedCategories: ['angry'] });
  await watchNext(page, 2);
  await page.waitForTimeout(800);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await send('GET_INTERVENTION_LOG')).toHaveLength(0);

  // Watching sad: the next reel in the run earns the overlay, with no delay.
  await send('UPDATE_SETTINGS', { watchedCategories: ['sad'] });
  await watchNext(page, 1);
  const keep = page.getByRole('button', { name: /Keep scrolling/ });
  await expect(keep).toBeEnabled();
  await keep.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  let log = await send('GET_INTERVENTION_LOG');
  expect(log).toHaveLength(1);
  expect(log[0]).toMatchObject({ level: 'overlay', outcome: 'bypassed', category: 'sad' });
  expect(log[0].deliveredAt).toBeGreaterThan(0);

  // The same level does not fire twice in one session.
  await watchNext(page, 2);
  await page.waitForTimeout(800);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await send('GET_INTERVENTION_LOG')).toHaveLength(1);

  // A run long enough for the block level escalates to the delayed prompt.
  // Reels 1 and 2 were watched more than once above; a run counts each Reel once.
  const different = new Set((await events()).map((event) => event.reelShortcode)).size;
  await seedSadRun(now, 9, 9 + (20 - different));
  await watchNext(page, 1);
  await expect(keep).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Take a break' })).toBeEnabled();
  log = await send('GET_INTERVENTION_LOG');
  expect(log).toHaveLength(2);
  expect(log[0]).toMatchObject({ level: 'block', outcome: 'pending' });
  expect(log[0].streak).toBeGreaterThanOrEqual(20);
});

test.describe('with desktop notification permission', () => {
  test.use({ notificationsGranted: true });

  test('a sample and an automatic reminder both reach the Chrome notifications API', async () => {
  test.skip(!packagedManifest().permissions.includes('offscreen'), 'experimental personalized reminders');
    expect(await options.evaluate(() => chrome.permissions.contains({ permissions: ['notifications'] }))).toBe(true);
    const active = () => options.evaluate(async () => Object.keys(await chrome.notifications.getAll()));
    await chooseDesktopChannel();
    await options.getByRole('button', { name: 'Test desktop notification' }).click();
    await expect(options.getByText('Chrome accepted the test notification.', { exact: false })).toBeVisible();
    const samples = await active();
    expect(samples).toHaveLength(1);
    expect(await send('GET_INTERVENTION_LOG')).toHaveLength(0);
    expect((await send('GET_SETTINGS')).interventionEnabled).toBe(false);
    await options.evaluate((id) => chrome.notifications.clear(id), samples[0]);

    const now = Date.now();
    await seedBaselineAndSession(now);
    await options.reload();
    await chooseDesktopChannel();
    await openPart('Experimental: personalized reminder');
    await options.locator('label.toggle').filter({ hasText: 'Allow Doomscroll to interrupt me' }).click();
    await expect.poll(async () => (await send('GET_SETTINGS')).interventionEnabled).toBe(true);
    await seedSadRun(now, 0, 7);
    const page = await feed();
    await watchNext(page, 1);
    await expect.poll(active).toHaveLength(1);
    const [reminder] = await active();
    expect(reminder).not.toBe(samples[0]);
    await watchNext(page, 2);
    const rows = await send('GET_INTERVENTION_LOG');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ level: 'notify', category: 'sad', streak: 8 });
    expect(rows[0].deliveredAt).toBeGreaterThan(0);
    expect(await active()).toEqual([reminder]);
  });
});

test('a gentle reminder card on the page is recorded as rendered, then withdrawn when tracking is paused', async () => {
  test.skip(!packagedManifest().permissions.includes('offscreen'), 'experimental personalized reminders');
  const now = Date.now();
  await seedBaselineAndSession(now);
  await send('UPDATE_SETTINGS', { interventionEnabled: true });
  await seedSadRun(now, 0, 7);
  const page = await feed();
  await watchNext(page, 1);
  const card = page.locator('#reel-notice');
  await expect(card).toHaveCount(1);
  await expect.poll(async () => (await send('GET_INTERVENTION_LOG'))[0]?.deliveryState).toBe('rendered');
  const [shown] = await send('GET_INTERVENTION_LOG');
  expect(shown).toMatchObject({ level: 'notify', channel: 'page', outcome: 'pending' });

  await send('UPDATE_SETTINGS', { trackingEnabled: false });
  await expect(card).toHaveCount(0);
  await expect.poll(async () => (await send('GET_INTERVENTION_LOG'))[0]?.deliveryState).toBe('cancelled');
  expect((await send('GET_INTERVENTION_LOG'))[0]).toMatchObject({ deliveryReason: 'tracking-paused', outcome: 'pending' });
  // The Reminder status panel says the same thing in words.
  await options.reload();
  await openPart('Full status');
  await expect(options.getByText('it was withdrawn (tracking was paused)', { exact: false })).toBeVisible();
});

test('tracking restarts after a persisted page restoration', async () => {
  const page = await feed();
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })),
  );
  await expect.poll(async () => (await events()).length).toBe(1);
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await page.waitForTimeout(400);
  await advance(page, 1);
  await expect.poll(async () => (await events()).length).toBe(2);
});

test('accepting a break leaves the feed and reminds on return', async () => {
  const page = await feed();
  await options.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://www.instagram.com/reels/*' });
    const reply = await chrome.tabs.sendMessage(tab.id, {
      type: 'INTERVENE',
      payload: {
        id: 'synthetic-break',
        level: 'overlay',
        category: 'sad',
        streak: 10,
      },
    });
    if (!reply?.data?.shown) throw new Error('Overlay was not delivered');
  });
  await page.getByRole('button', { name: 'Take a break', exact: true }).click();
  await expect(page).toHaveURL('https://www.instagram.com/');
  await page.goto('https://www.instagram.com/reels/synthetic/');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: /End it/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('exports recorded views and deletion removes the persisted data', async () => {
  const page = await feed();
  await page.waitForTimeout(400);
  await advance(page, 1);
  await expect.poll(async () => (await events()).length).toBe(1);
  const exported = await send('EXPORT_DATA', { which: 'reels' });
  expect(exported.filename).toBe('doomscroll-reels.csv');
  expect(exported.csv).toContain('SYNTHETIC00');
  const downloadReady = options.waitForEvent('download');
  await options.getByRole('button', { name: 'Export reels', exact: true }).click();
  const download = await downloadReady;
  expect(readFileSync(await download.path(), 'utf8')).toBe(exported.csv);
  await send('CLEAR_DATA');
  expect(await events()).toHaveLength(0);
  await options.reload();
  expect((await send('EXPORT_DATA', { which: 'reels' })).csv).not.toContain('SYNTHETIC00');
});

test('browser restart recovers pending views exactly once and restores missing alarms', async () => {
  test.setTimeout(120_000);
  const page = await feed();
  await page.waitForTimeout(400);
  await advance(page, 1);
  await expect.poll(async () => (await events()).length).toBe(1);
  // Closing the tab saves the Reel on screen once it has been there long enough.
  // Wait for that, or a slow computer adds it later and the counts below differ.
  await page.waitForTimeout(700);
  await page.close();
  // Chrome 116 often stops the page before the view arrives. Its durable copy
  // is then saved by the retry, which runs a minute later.
  await expect.poll(async () => (await events()).length, { timeout: 75_000 }).toBe(2);
  // Pending writes contain only the capture fields, never worker decisions.
  const saved = (await events()).find((event) => event.reelShortcode === 'SYNTHETIC00');
  const original = Object.fromEntries(Object.entries(saved).filter(([k]) =>
    !['analysis','audit','classificationDetails','category','categoryConfidence','subtags','mediaReport','captureDays'].includes(k)));
  await options.evaluate(async (event) => {
    const recovered = { ...event, id: 'synthetic-restart-recovery' };
    await chrome.storage.local.set({
      ['doomscroll:pendingView:' + event.id]: { event, queuedAt: Date.now() },
      ['doomscroll:pendingView:' + recovered.id]: { event: recovered, queuedAt: Date.now() },
    });
    await chrome.alarms.clearAll();
  }, original);
  await context.close();
  await launchProfile();
  await expect.poll(async () => (await events()).length).toBe(3);
  expect((await events()).filter((event) => event.id === original.id)).toHaveLength(1);
  expect(
    (await events()).filter((event) => event.id === 'synthetic-restart-recovery'),
  ).toHaveLength(1);
  await expect
    .poll(() =>
      options.evaluate(
        async () =>
          Object.keys(await chrome.storage.local.get(null)).filter((key) =>
            key.startsWith('doomscroll:pendingView:'),
          ).length,
      ),
    )
    .toBe(0);
  // The prune alarm is always restored. The delivery retry alarm exists only
  // while views are pending (DS-MV3-001), and recovery just emptied the queue.
  await expect
    .poll(async () =>
      options.evaluate(async () => (await chrome.alarms.getAll()).map((alarm) => alarm.name)),
    )
    .toEqual(expect.arrayContaining(['doomscroll:prune']));
  await expect
    .poll(async () =>
      options.evaluate(async () => Boolean(await chrome.alarms.get('doomscroll:delivery'))),
    )
    .toBe(false);
  await send('CLEAR_DATA');
  // Simulate an old content script writing its durable copy after deletion.
  await options.evaluate(async (event) => {
    await chrome.storage.local.set({
      ['doomscroll:pendingView:' + event.id]: { event, queuedAt: Date.now() },
    });
  }, original);
  await context.close();
  await launchProfile();
  await expect
    .poll(() =>
      options.evaluate(
        async () =>
          Object.keys(await chrome.storage.local.get(null)).filter((key) =>
            key.startsWith('doomscroll:pendingView:'),
          ).length,
      ),
    )
    .toBe(0);
  expect(await events()).toHaveLength(0);
});

test('numeric media IDs in the new Instagram player layout remain stable while scrolling', async () => {
  const page = await feed();
  await page.evaluate(() => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    for (const [i, el] of [...document.querySelectorAll('[data-reel]')].entries()) {
      const shortcode = 'SYNTHETIC0' + i;
      const id = [...shortcode].reduce((n, c) => n * 64n + BigInt(alphabet.indexOf(c)), 0n);
      el.querySelector('video').__reactFiber$fixture = {
        memoizedProps: { mediaId: String(id) },
        return: null,
      };
      el.removeAttribute('data-reel-code');
    }
  });
  await expect(page.locator('[data-reel="1"]')).toHaveAttribute(
    'data-reel-code',
    'SYNTHETIC01',
  );
  await advance(page, 1);
  await page.waitForTimeout(400);
  await advance(page, 2);
  await expect
    .poll(async () => (await events()).some((e) => e.reelShortcode === 'SYNTHETIC01'))
    .toBe(true);
});

test('a cut-off caption is completed from its own component or when a person opens it, never from another Reel', async () => {
  const page = await feed();
  await page.evaluate(() => {
    // Not the first Reel: it is on screen, and being recorded, before this change.
    const whole = ['Save this\n\neasy pasta recipe #food', 'Save this\n\nplaces to visit in the alps #travel', null, 'Save this\n\nleg day workout #fitness'];
    for (const [i, el] of [...document.querySelectorAll('[data-reel]')].slice(1, 5).entries()) {
      const caption = el.querySelector('div[dir="auto"]');
      caption.innerHTML = 'Save this<span>… </span><span role="button">more</span>';
      // The third holds nothing. The fourth holds nothing either, but is opened below.
      let node = { memoizedProps: i < 2 ? { text: whole[i], collapsedLines: 1 } : { text: 'unrelated words' }, return: { memoizedProps: {}, stateNode: el, return: null } };
      for (let depth = 0; depth < 5; depth++) node = { memoizedProps: {}, return: node };
      caption.__reactFiber$fixture = node;
    }
    document.querySelectorAll('[data-reel]')[4].querySelector('[role="button"]').addEventListener('click', (e) => {
      const caption = e.target.closest('div[dir="auto"]');
      caption.innerHTML = 'Save this<br><br>leg day workout <a href="/explore/tags/fitness/">#fitness</a>';
      setTimeout(() => { caption.textContent = 'Save this… more'; }, 150);
    });
  });
  for (let i = 1; i < 5; i++) {
    await advance(page, i);
    await page.waitForTimeout(500);
    if (i === 4) { await page.locator('[data-reel="4"] [role="button"]').evaluate((button) => button.click()); await page.waitForTimeout(400); }
  }
  await advance(page, 5);
  const stored = async () => Object.fromEntries((await events()).filter((e) => e.reelShortcode > 'SYNTHETIC00' && e.reelShortcode < 'SYNTHETIC05').map((e) => [e.reelShortcode, e]));
  await expect.poll(async () => Object.keys(await stored()).length).toBe(4);
  const by = await stored();
  expect(by.SYNTHETIC01).toMatchObject({ captionCompleteness: 'complete', captionRecovered: true, hashtags: ['food'] });
  expect(by.SYNTHETIC01.captionText).toContain('easy pasta recipe');
  expect(by.SYNTHETIC02.captionText).toContain('places to visit in the alps');
  expect(by.SYNTHETIC03).toMatchObject({ captionText: 'Save this', captionCompleteness: 'truncated' });
  expect(by.SYNTHETIC04).toMatchObject({ captionCompleteness: 'complete', hashtags: ['fitness'] });
  expect(by.SYNTHETIC04.captionText).toContain('leg day workout');
});

test('human topic and tone reviews persist through reload and appear in export', async () => {
  const page = await feed();
  await page.waitForTimeout(400);
  await advance(page, 1);
  await expect.poll(async () => (await events()).length).toBe(1);
  await page.close();
  await options.reload();
  await options.locator('.session-head').first().click();
  await options.locator('.reel-review summary').first().click();
  const review = options.locator('.reel-review').first();
  await expect(review).not.toContainText('Suggested tone:');
  await audit(options);
  await review.getByLabel('Correct topic').selectOption('music');
  await review.getByLabel('Correct tone').selectOption('romantic');
  await review.getByRole('button', { name: 'Save review' }).click();
  await expect(review.getByRole('status')).toHaveText('Saved review');
  await expect(review).toContainText('Suggested tone: sad');
  await options.reload();
  await options.locator('.session-head').first().click();
  await options.locator('.reel-review summary').first().click();
  await expect(options.getByLabel('Correct topic').first()).toHaveValue('music');
  await expect(options.getByLabel('Correct tone').first()).toHaveValue('romantic');
  expect((await send('EXPORT_DATA', { which: 'reels' })).csv).toContain(
    '"music","romantic","","sad"',
  );
});

test('a Reel shows its label and the reason on request, and a review made after that is marked', async () => {
  const page = await feed();
  await page.waitForTimeout(400);
  await advance(page, 1);
  await expect.poll(async () => (await events()).length).toBe(1);
  await options.reload();
  await options.locator('.session-head').first().click();
  await options.locator('.reel-review summary').first().click();
  const review = options.locator('.reel-review').first();
  await review.getByRole('button', { name: 'Show Doomscroll’s label and why' }).press('Enter');
  await expect(review.getByText('Suggested tone: sad')).toBeFocused();
  await expect(review.locator('p:focus .analysis-note')).not.toBeEmpty();
  await audit(options);
  await review.getByRole('button', { name: 'Save review' }).click();
  await expect(review.getByRole('status')).toHaveText('Saved review');
  expect((await events()).find((event) => event.review).review.method).toBe('shown-prediction');
});

test('bundled experimental model classifies new views without a network service', async () => {
  // Only the DOOMSCROLL_MODEL=1 build ships the model; the store build has none.
  test.skip(!packagedManifest().permissions.includes('offscreen'), 'rules-only build');
  test.skip(textEngine !== 'nli', 'the other engine has its own test');
  test.setTimeout(180000);
  await openPart('Advanced');
  const engine = options.getByRole('combobox', { name: /Engine/ });
  await engine.selectOption('local-ml');
  await expect
    .poll(async () => (await send('GET_SETTINGS')).classificationMode)
    .toBe('local-ml');
  const requests = [];
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  const now = Date.now();
  await send('REEL_VIEW_LOGGED', {
    id: 'model-smoke',
    reelShortcode: 'MODELSMOKE',
    sessionId: 'model-session',
    startedAt: now,
    endedAt: now + 2000,
    watchDurationMs: 2000,
    captionText: 'Trying on three different dresses for tonight',
    hashtags: [],
    audioName: 'Romantic love song',
    authorHandle: 'synthetic_creator',
  });
  const [event] = await events();
  expect(event.classificationDetails?.engine).toBe('deberta-nli-q8-v1');
  expect(event.classificationDetails?.topic).toBe('fashion');
  expect(event.classificationDetails?.tone).toBeNull();
  expect(event.category).toBe('fashion');
  await send('REEL_VIEW_LOGGED', {
    id: 'model-music',
    reelShortcode: 'MODELMUSIC',
    sessionId: 'model-session',
    startedAt: now + 3000,
    endedAt: now + 5000,
    watchDurationMs: 2000,
    captionText: 'Playing the violin on stage with the orchestra ❤️',
    hashtags: [],
    audioName: 'Romantic love song',
    authorHandle: 'synthetic_creator',
  });
  const music = (await events()).find((row) => row.id === 'model-music');
  expect(music.classificationDetails).toMatchObject({
    engine: 'deberta-nli-q8-v1',
    topic: 'music',
    tone: null,
  });
  expect(requests).toEqual([]);
  const exported = await send('EXPORT_DATA', { which: 'reels' });
  expect(exported.csv).toContain('deberta-nli-q8-v1');
  await options.reload();
  await openPart('Advanced');
  await expect(engine).toHaveValue('local-ml');
});

test('an E5 test build reads Hindi and Hinglish on the device and never names a tone', async () => {
  test.skip(!textEngine.startsWith('e5'), 'only in a build made with DOOMSCROLL_ENGINE=e5 or e5-mini');
  test.setTimeout(180000);
  await openPart('Advanced');
  await options.getByRole('combobox', { name: /Engine/ }).selectOption('local-ml');
  await expect.poll(async () => (await send('GET_SETTINGS')).classificationMode).toBe('local-ml');
  await expect(options.getByText(textEngine === 'e5' ? /E5 Small reads text on this device/ : /E5 Mini reads text on this device/)).toBeVisible();
  const requests = [];
  context.on('request', (request) => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  const now = Date.now();
  // Made-up captions. This checks that the engine is reached, not that it is right.
  for (const [i, captionText] of ['आज घर पर पनीर की सब्जी बनाई', 'ghar pe paneer butter masala banaya'].entries())
    await send('REEL_VIEW_LOGGED', {
      id: `e5-${i}`, reelShortcode: `E5SMOKE${i}`, sessionId: 'e5-session', startedAt: now + i * 3000, endedAt: now + i * 3000 + 2000,
      watchDurationMs: 2000, captionText, hashtags: [], audioName: 'Romantic love song', authorHandle: 'synthetic_creator',
    });
  const saved = await events();
  expect(saved).toHaveLength(2);
  for (const event of saved) {
    expect(event.audit).toMatchObject({ semantic: 'ran', revision: textModel(textEngine).revision });
    expect(event.audit.candidates.topic).toHaveLength(3);
    expect(event.classificationDetails).toMatchObject({ engine: engineIds[textEngine], tone: null });
  }
  expect(requests).toEqual([]);
});

test('welcome survives empty daily summaries and retires after the first view', async () => {
  await send('GET_STATS', { range: 'today' });
  await options.reload();
  await expect(options.locator('.welcome')).toBeVisible();
  const page = await feed();
  await watchNext(page, 1);
  await options.reload();
  await expect(options.getByLabel('Record the reels I watch')).toBeVisible();
  await expect(options.locator('.welcome')).toHaveCount(0);
});

for (const landing of ['/direct/inbox/', '/accounts/edit/']) {
  test('starts tracking after leaving ' + landing + ' without a document reload', async () => {
    const page = await context.newPage();
    await page.goto('https://www.instagram.com' + landing);
    await page.waitForTimeout(1200);
    await expect(page.locator('[data-reel-watch], [data-reel-code]')).toHaveCount(0);
    expect(await events()).toHaveLength(0);
    await page.evaluate(() => history.pushState({}, '', '/reels/synthetic/'));
    await expect(page.locator('[data-reel-code]').first()).toHaveAttribute('data-reel-code', 'SYNTHETIC00');
    await watchNext(page, 1);
    expect(await events()).toHaveLength(1);
  });
}

/** Reminders appear on the Instagram page by default; desktop is chosen here. */
async function chooseDesktopChannel() {
  await options.evaluate(() => { chrome.permissions.request = async () =>
    chrome.permissions.contains({ permissions: ['notifications'] }); });
  await showReminderControls();
  await options.getByLabel('Show reminders').selectOption('desktop');
  await expect.poll(async () => (await send('GET_SETTINGS')).reminderChannel).toBe('desktop');
}

async function nearFirstReminder() {
  await options.evaluate(() => { chrome.permissions.request = async () =>
    chrome.permissions.contains({ permissions: ['notifications'] }); });
  await showReminderControls();
  await options.getByLabel('Remind me after').selectOption('1');
  await expect.poll(async () => (await send('GET_SETTINGS')).timeReminderMinutes).toBe(1);
  if (!process.env.DOOMSCROLL_REAL_MINUTE) await options.evaluate(() => chrome.storage.local.set({
    'doomscroll:timeReminder': {
      limitMinutes: 1, spentMs: 58000, targetMs: 60000,
      lastEnd: Date.now(), reminderId: null, delivered: false,
    },
  }));
  const page = await feed();
  await page.bringToFront();
  return page;
}

test('first-session time limit opens an in-feed reminder and snoozes without a baseline', async () => {
  if (process.env.DOOMSCROLL_REAL_MINUTE) test.setTimeout(100000);
  const page = await nearFirstReminder();
  const dialog = page.getByRole('dialog', { name: 'Time for your Reels break?' });
  await expect(dialog).toBeVisible({ timeout: process.env.DOOMSCROLL_REAL_MINUTE ? 80000 : 15000 });
  await expect(dialog).toContainText('1 minute of active Reel time');
  await dialog.getByRole('button', { name: 'Snooze 5 minutes' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => options.evaluate(async () => {
    const state = (await chrome.storage.local.get('doomscroll:timeReminder'))['doomscroll:timeReminder'];
    return [state.delivered, state.targetMs - state.spentMs];
  })).toEqual([false, 300000]);
  expect(await send('GET_INTERVENTION_LOG')).toHaveLength(0);
});

test('a time limit still appears soon after an automatic reminder', async () => {
  await options.evaluate(() => chrome.storage.local.set({
    'doomscroll:lastReminder': { kind: 'repetition', id: 'earlier', at: Date.now() - 61_000 },
  }));
  const page = await nearFirstReminder();
  await expect(page.getByRole('dialog', { name: 'Time for your Reels break?' })).toBeVisible({ timeout: 80_000 });
});

test('a time limit still appears soon after the Reel limit', async () => {
  await options.evaluate(() => chrome.storage.local.set({
    'doomscroll:lastReminder': { kind: 'count', id: 'earlier', at: Date.now() - 61_000 },
  }));
  const page = await nearFirstReminder();
  await expect(page.getByRole('dialog', { name: 'Time for your Reels break?' })).toBeVisible();
});

test('a Reel limit reminds on the page after that many saved Reels, and snoozes', async () => {
  await showReminderControls();
  await options.getByLabel('Remind me once I reach').selectOption('10');
  await expect.poll(() => options.evaluate(async () =>
    (await chrome.storage.local.get('doomscroll:reelCount'))['doomscroll:reelCount']?.target)).toBe(10);
  const page = await feed();
  await page.bringToFront();
  const dialog = page.getByRole('dialog', { name: 'Time for your Reels break?' });
  await page.waitForTimeout(1200);
  await advance(page, 1);
  await expect.poll(() => options.evaluate(async () =>
    (await chrome.storage.local.get('doomscroll:reelCount'))['doomscroll:reelCount'].seen)).toBe(1);
  await expect(dialog).toHaveCount(0);
  // The smallest choice is ten. Lower this session's target so the next real view reaches it.
  await options.evaluate(async () => {
    const key = 'doomscroll:reelCount';
    const { [key]: state } = await chrome.storage.local.get(key);
    await chrome.storage.local.set({ [key]: { ...state, target: 2 } });
  });
  await page.waitForTimeout(1200);
  await advance(page, 2);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('You reached 2 Reels.');
  await dialog.getByRole('button', { name: 'Snooze 10 Reels' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => options.evaluate(async () => {
    const state = (await chrome.storage.local.get('doomscroll:reelCount'))['doomscroll:reelCount'];
    return [state.delivered, state.target - state.seen];
  })).toEqual([false, 10]);
});

test('two open tabs save each Reel once, share one reminder, and a tab closed on a Reel loses nothing', async () => {
  test.setTimeout(120_000);
  await showReminderControls();
  await options.getByLabel('Remind me once I reach').selectOption('10');
  const count = () => options.evaluate(async () => (await chrome.storage.local.get('doomscroll:reelCount'))['doomscroll:reelCount']);
  await expect.poll(async () => (await count())?.target).toBe(10);
  const codes = async () => (await events()).map((row) => row.reelShortcode).sort();
  const first = await feed();
  await first.waitForTimeout(700);
  await advance(first, 1);
  await expect.poll(codes).toEqual(['SYNTHETIC00']);
  await expect.poll(async () => (await count()).seen).toBe(1);
  // The smallest choice is ten. Lower this session's target instead.
  await options.evaluate(async () => {
    const key = 'doomscroll:reelCount';
    const { [key]: state } = await chrome.storage.local.get(key);
    await chrome.storage.local.set({ [key]: { ...state, target: 3 } });
  });
  await first.waitForTimeout(700);
  const second = await context.newPage();
  await second.goto('https://www.instagram.com/reels/synthetic/');
  await second.bringToFront();
  await advance(second, 3);
  // The first tab closes with its second Reel still on screen.
  await first.close();
  // Up to a minute on Chrome 116: see the browser restart test.
  await expect.poll(async () => (await codes()).filter((code) => code === 'SYNTHETIC01'), { timeout: 75_000 }).toHaveLength(1);
  await second.waitForTimeout(700);
  await advance(second, 4);
  await expect.poll(async () => (await codes()).filter((code) => code === 'SYNTHETIC03')).toHaveLength(1);
  const dialog = second.getByRole('dialog', { name: 'Time for your Reels break?' });
  await expect(dialog).toContainText('You reached 3 Reels.');
  await dialog.getByRole('button', { name: 'Keep scrolling' }).click();
  const third = await feed();
  await third.bringToFront();
  await third.waitForTimeout(700);
  await advance(third, 1);
  await expect.poll(async () => (await count()).seen).toBeGreaterThanOrEqual(4);
  for (const page of [second, third]) await expect(page.getByRole('dialog')).toHaveCount(0);
  const ids = (await events()).map((row) => row.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test('a saved shorter retention policy resumes cleanup after browser restart', async () => {
  for (const age of [20, 1]) {
    const startedAt = Date.now() - age * 86400000;
    await send('REEL_VIEW_LOGGED', {
      id: `age-${age}`, reelShortcode: `age-${age}`, sessionId: `session-${age}`,
      startedAt, endedAt: startedAt + 1000, watchDurationMs: 1000,
      captionText: null, hashtags: [], audioName: null, authorHandle: null,
    });
  }
  expect(await events()).toHaveLength(2);
  await options.evaluate(async () => {
    const key = 'doomscroll:settings';
    const current = (await chrome.storage.local.get(key))[key];
    await chrome.storage.local.set({ [key]: { ...current, retentionDays: 7 }, 'doomscroll:retentionPending': true });
  });
  await context.close();
  await launchProfile();
  await send('GET_SESSIONS');
  expect((await events()).map(row => row.id)).toEqual(['age-1']);
  expect(await options.evaluate(() => chrome.storage.local.get('doomscroll:retentionPending'))).toEqual({});
});

test('a deletion cut off halfway is finished when the browser starts again, and new views are kept', async () => {
  const now = Date.now();
  const save = (id, startedAt) => send('REEL_VIEW_LOGGED', {
    id, reelShortcode: id, sessionId: 'earlier', startedAt, endedAt: startedAt + 1000,
    watchDurationMs: 1000, captionText: null, hashtags: [], audioName: null, authorHandle: null,
  });
  await save('before', now - 60_000);
  await expect.poll(async () => (await send('GET_SESSIONS', {})).length).toBe(1);
  // What a worker leaves when Chrome stops it after its first step.
  await options.evaluate(() => chrome.storage.local.set({ 'doomscroll:clearing': true }));
  await context.close();
  await launchProfile();
  await expect.poll(async () => (await send('GET_SESSIONS', {})).length).toBe(0);
  expect(await options.evaluate(async () => (await chrome.storage.local.get('doomscroll:clearing'))['doomscroll:clearing'])).toBeUndefined();
  await save('after', Date.now() + 1);
  await expect.poll(async () => (await send('GET_SESSIONS', {})).length).toBe(1);
  await context.close();
  await launchProfile();
  await expect.poll(async () => (await send('GET_SESSIONS', {})).length).toBe(1);
});

test('a daily limit survives a new session and a browser restart, and the popup shows what is left', async () => {
  const today = () => options.evaluate(async () => (await chrome.storage.local.get('doomscroll:dailyLimit'))['doomscroll:dailyLimit']?.days[0]);
  await showReminderControls();
  await options.getByLabel('Remind me each day once I reach').selectOption('10');
  await options.getByLabel('Remind me each day after').selectOption('30');
  await options.getByLabel('Warn me before that').selectOption('90');
  await expect.poll(async () => (await send('GET_SETTINGS')).dailyWarnPercent).toBe(90);
  // Seven Reels this morning, in a session that ended long ago.
  const now = Date.now();
  for (let i = 0; i < 7; i++) await send('REEL_VIEW_LOGGED', {
    id: `morning-${i}`, reelShortcode: `morning-${i}`, sessionId: 'morning', startedAt: now - 1000 * (20 - i), endedAt: now - 1000 * (19 - i),
    watchDurationMs: 1000, captionText: null, hashtags: [], audioName: null, authorHandle: null,
    calendar: await options.evaluate((at) => {
      const d = new Date(at), pad = (n) => String(n).padStart(2, '0');
      const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      return { startDay: day, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, watchMsByDay: { [day]: 1000 } };
    }, now),
  });
  await options.evaluate(() => chrome.storage.local.remove('doomscroll:session'));
  const seeThree = async () => {
    const page = await feed();
    await page.bringToFront();
    for (const next of [1, 2]) {
      await page.waitForTimeout(700);
      await advance(page, next);
    }
    return page;
  };
  let page = await seeThree();
  // Nine of ten: the card, not the dialog.
  await expect(page.getByRole('status').filter({ hasText: 'Close to your daily limit' })).toContainText('9 of 10 Reels today.');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.close();
  await context.close();
  await launchProfile();
  await expect.poll(async () => (await today()).reels).toBeGreaterThanOrEqual(9);
  page = await seeThree();
  const dialog = page.getByRole('dialog', { name: 'You reached your daily limit' });
  await expect(dialog).toContainText('You reached 10 Reels today.');
  await dialog.getByRole('button', { name: 'Keep scrolling' }).click();
  await expect.poll(async () => (await today()).count).toMatchObject({ limit: 10, delivered: true, warned: true });
  // Another tab, another Reel, another start of the browser: the day has had its reminder.
  const second = await seeThree();
  await expect(second.getByRole('dialog')).toHaveCount(0);
  const popup = await context.newPage();
  await popup.goto('chrome-extension://' + extensionId + '/src/popup/index.html');
  await expect(popup.getByRole('heading', { name: 'Today’s limit' })).toBeVisible();
  await expect(popup.getByText(/^\d+ of 10 Reels · limit reached$/)).toBeVisible();
  await expect(popup.getByRole('progressbar', { name: 'Viewing time today' })).toHaveAttribute('aria-valuetext', '0 of 30 minutes · 30 left');
  await popup.getByRole('button', { name: 'Remind me in 10 more Reels' }).click();
  await expect.poll(async () => { const { count, reels } = await today(); return [count.delivered, count.target - reels]; }).toEqual([false, 10]);
  if (process.env.DOOMSCROLL_DAILY_SHOT) {
    await popup.setViewportSize({ width: 380, height: 640 });
    await popup.screenshot({ path: `${process.env.DOOMSCROLL_DAILY_SHOT}-popup.png` });
    await options.reload();
    await options.getByRole('heading', { name: 'In one day' }).scrollIntoViewIfNeeded();
    await options.screenshot({ path: `${process.env.DOOMSCROLL_DAILY_SHOT}-settings.png` });
  }
});

test.describe('first-session desktop timer', () => {
  test.use({ notificationsGranted: true });
  test('Chrome accepts the timer without pattern reminders or viewing history', async () => {
    await chooseDesktopChannel();
    const page = await nearFirstReminder();
    await expect.poll(() => options.evaluate(async () => Object.keys(await chrome.notifications.getAll()).length),
      { timeout: 15000 }).toBe(1);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await send('GET_INTERVENTION_LOG')).toHaveLength(0);
  });
});

test('first-day repetition uses the real page, no baseline, and one gentle slot', async () => {
  const setup = options.getByRole('region', { name: 'Choose your reminders' });
  await setup.getByText('Remind me about repeated wording').click();
  await expect(setup.getByText('Not saved yet.')).toBeVisible();
  await setup.getByRole('button', { name: 'Save my reminders' }).click();
  await expect(setup).toHaveCount(0);
  expect(await send('GET_SETTINGS')).toMatchObject({
    repetitionEnabled: true, interventionEnabled: false, timeReminderMinutes: 0,
  });
  const page = await feed();
  for (let i = 1; i <= 4; i++) await watchNext(page, i);
  expect(await send('GET_INTERVENTION_LOG')).toHaveLength(0);
  await watchNext(page, 5);
  const card = page.locator('#reel-notice');
  await expect(card).toContainText('similar wording');
  await expect.poll(async () => (await send('GET_INTERVENTION_LOG'))[0]?.deliveryState).toBe('rendered');
  await send('UPDATE_SETTINGS', { remindersPausedUntil: Date.now() + 60000 });
  await expect(card).toHaveCount(0);
  await expect.poll(async () => (await send('GET_INTERVENTION_LOG'))[0]?.deliveryState).toBe('cancelled');
  await send('UPDATE_SETTINGS', { remindersPausedUntil: 0 });
  await watchNext(page, 6);
  const log = await send('GET_INTERVENTION_LOG');
  expect(log).toHaveLength(1);
  expect(log[0]).toMatchObject({ level: 'notify', repetition: true, category: null });
  const popup = await context.newPage();
  await popup.goto('chrome-extension://' + extensionId + '/src/popup/index.html');
  await expect(popup.getByText('This session · saved views')).toBeVisible();
  await expect(popup.getByText(/Classified 6 of 6/)).toBeVisible();
});

// Replacing the files in place is what makes Chrome report an update; a relaunch
// reports a new install. DOOMSCROLL_OLD_BUILD can name a real older build folder.
test('an update from the public 1.1.0 records nothing until the person has seen what is new', async () => {
  await context.close();
  const extension = join(profile, 'packaged-extension');
  const next = join(profile, 'next');
  await cp(extension, next, { recursive: true });
  await rm(join(profile, 'Default'), { recursive: true, force: true });
  let unsupported = false;
  await launchProfile({ install: async () => {
    const cdp = await context.browser().newBrowserCDPSession();
    const load = () => cdp.send('Extensions.loadUnpacked', { path: extension });
    if (process.env.DOOMSCROLL_OLD_BUILD) {
      await rm(extension, { recursive: true });
      await cp(process.env.DOOMSCROLL_OLD_BUILD, extension, { recursive: true });
    } else {
      await writeFile(join(extension, 'manifest.json'), JSON.stringify({ ...packagedManifest(), version: '1.1.0' }));
    }
    const started = context.waitForEvent('serviceworker');
    started.catch(() => {});
    await load().catch((error) => {
      // Only a Chrome without this command; any other failure is a real one.
      unsupported = /wasn't found/.test(String(error));
      throw error;
    });
    const old = await started;
    expect(await old.evaluate(() => chrome.runtime.getManifest().version)).toBe('1.1.0');
    await old.evaluate(() => new Promise((done) => setTimeout(done, 1000)));
    // Version 1.1.0 tracked by default and stored no choice about it.
    await old.evaluate(() => chrome.storage.local.set({ 'doomscroll:settings': { retentionDays: 30 } }));
    // A view in its own database. The real 1.1.0 leaves schema 5; the stand-in used
    // without that build is this version's own code and has already made its own.
    await old.evaluate(({ startedAt, schema }) => new Promise((done, fail) => {
      const open = indexedDB.open('doomscroll', schema);
      open.onerror = () => fail(open.error);
      open.onupgradeneeded = () => {
        const store = open.result.createObjectStore('reelEvents', { keyPath: 'id' });
        store.createIndex('by-startedAt', 'startedAt');
        store.createIndex('by-session', 'sessionId');
      };
      open.onsuccess = () => {
        const tx = open.result.transaction('reelEvents', 'readwrite');
        tx.objectStore('reelEvents').put({ id: 'from-1.1.0', reelShortcode: 'FROM110', sessionId: 'old', startedAt, endedAt: startedAt + 4000,
          watchDurationMs: 4000, captionText: 'an old caption', hashtags: [], audioName: null, authorHandle: null, category: null, categoryConfidence: null, subtags: [] });
        tx.oncomplete = () => { open.result.close(); done(); };
        tx.onerror = () => fail(tx.error);
      };
    }), { startedAt: Date.now() - 86400000, schema: process.env.DOOMSCROLL_OLD_BUILD ? 5 : undefined });
    await rm(extension, { recursive: true });
    await cp(next, extension, { recursive: true });
    const updated = context.waitForEvent('serviceworker');
    await load();
    await updated;
  } }).catch((error) => { if (!unsupported) throw error; });
  test.skip(unsupported, 'This Chrome cannot replace an extension in place for a test');

  await expect.poll(async () => (await send('GET_SETTINGS')).trackingEnabled).toBe(false);
  await options.reload();
  const card = options.getByRole('region', { name: 'Doomscroll now saves more than before' });
  await expect(card).toBeVisible();
  await expect(options.getByLabel('Record the reels I watch')).toBeDisabled();
  if (process.env.DOOMSCROLL_NOTICE_SHOT) await options.screenshot({ path: process.env.DOOMSCROLL_NOTICE_SHOT });
  const page = await context.newPage();
  await page.goto('https://www.instagram.com/reels/synthetic/');
  for (const i of [1, 2, 3]) { await page.waitForTimeout(700); await advance(page, i); }
  await page.waitForTimeout(1500);
  const views = async () => (await events()).map((row) => row.id);
  expect(await views()).toEqual(['from-1.1.0']);
  await expect(page.locator('[data-reel-code]')).toHaveCount(0);

  const popup = await context.newPage();
  await popup.goto('chrome-extension://' + extensionId + '/src/popup/index.html');
  await expect(popup.getByText('Doomscroll now saves more than before')).toBeVisible();
  await expect(popup.getByRole('button', { name: 'Resume tracking' })).toHaveCount(0);
  for (const shown of [options, popup]) await audit(shown);
  await expect(send('UPDATE_SETTINGS', { trackingEnabled: true })).rejects.toThrow('Answer the notice');
  await popup.close();

  await options.bringToFront();
  await card.getByRole('button', { name: 'Continue tracking' }).focus();
  await options.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await expect(options.getByText('Tracking is on.')).toBeFocused();
  await page.bringToFront();
  await expect(page.locator('[data-reel-code]').first()).toBeAttached();
  await page.waitForTimeout(1500);
  await advance(page, 4);
  await expect.poll(async () => (await views()).filter((id) => id !== 'from-1.1.0').length).toBe(1);
  expect(await views()).toContain('from-1.1.0');
  expect((await send('EXPORT_DATA', { which: 'reels' })).csv).toContain('FROM110');
  await options.reload();
  await expect(options.getByLabel('Record the reels I watch')).toBeEnabled();
  await expect(card).toHaveCount(0);
});

test.describe('a new install', () => {
  test.use({ trackingStarted: false });
  test('records nothing until Start tracking is pressed, then the open tab begins without a reload', async () => {
    expect((await send('GET_SETTINGS')).trackingEnabled).toBe(false);
    await expect(options.getByRole('heading', { name: 'Tracking is off' })).toBeVisible();
    const page = await context.newPage();
    await page.goto('https://www.instagram.com/reels/synthetic/');
    for (const i of [1, 2, 3]) { await page.waitForTimeout(700); await advance(page, i); }
    await page.waitForTimeout(1500);
    expect(await events()).toHaveLength(0);
    // The extension's marks on the page appear only while it is tracking.
    await expect(page.locator('[data-reel-code]')).toHaveCount(0);
    const popup = await context.newPage();
    await popup.goto('chrome-extension://' + extensionId + '/src/popup/index.html');
    await expect(popup.getByText('Nothing is recorded until you start.')).toBeVisible();
    await popup.close();

    await options.bringToFront();
    await options.getByRole('button', { name: 'Start tracking' }).focus();
    await options.keyboard.press('Enter');
    await expect(options.getByText('Tracking has started')).toBeVisible();
    await page.bringToFront();
    await expect(page.locator('[data-reel-code]').first()).toBeAttached();
    await page.waitForTimeout(1500);
    await advance(page, 4);
    await expect.poll(async () => (await events()).length).toBe(1);
  });
});

// Optional independent accessibility audit. Never bundle the test library.
test.describe('before tracking', () => {
  test.use({ trackingStarted: false });
  test('accessibility audit of the first page and popup', async () => {
    const popup = await context.newPage();
    await popup.goto('chrome-extension://' + extensionId + '/src/popup/index.html');
    await expect(popup.getByText('Nothing is recorded until you start.')).toBeVisible();
    for (const page of [options, popup]) {
      await audit(page);
    }
  });
});
test('accessibility audit of setup, settings and popup', async () => {
  await audit(options);
  await options.getByRole('button', { name: 'Not now' }).click();
  await audit(options);
  for (const part of ['Why no reminder\\?', 'Full status', 'Advanced']) await openPart(part);
  await audit(options);
  const popup = await context.newPage();
  await popup.goto('chrome-extension://' + extensionId + '/src/popup/index.html');
  await expect(popup.getByText('You can set a time or Reel limit in Settings.')).toBeVisible();
  await expect(popup.getByText('Personalized patterns')).toHaveCount(0);
  await audit(popup);
  await send('UPDATE_SETTINGS', { interventionEnabled: true, dailyMinutes: 30, dailyReels: 50 });
  await popup.reload();
  await expect(popup.getByText('Personalized patterns')).toHaveCount(packagedManifest().permissions.includes('offscreen') ? 1 : 0);
  await expect(popup.getByText('0 of 50 Reels · 50 left')).toBeVisible();
  await audit(popup);
  await options.reload();
  await expect(options.getByLabel('Make the daily limit harder to pass')).toBeVisible();
  await audit(options);
});

test('local media reads a synthetic player and keeps raw samples out of history', async () => {
  test.skip(!model, 'model build only');
  test.setTimeout(90000);
  const pcm = process.env.DOOMSCROLL_TEST_PCM;
  await openPart('Advanced');
  await options.locator('label.toggle').filter({ hasText: 'Use local OCR and speech recognition' }).click();
  await expect.poll(async () => (await send('GET_SETTINGS')).mediaAnalysis).toBe(true);
  await options.getByLabel(/Include private captions/).check();
  await options.getByRole('button',{name:'Inspect new Reels for 5 minutes'}).click();
  await expect(options.getByText(/Waiting for a new completed/)).toBeVisible();
  const page = await feed();
  await page.evaluate(async (sound) => {
    const player = document.querySelector('video');
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    const draw = () => {
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 640, 720);
      ctx.fillStyle = 'black';
      ctx.font = 'bold 46px Arial';
      ctx.fillText('Cooking a tasty meal', 48, 350);
    };
    draw();
    setInterval(draw, 100);
    const stream = canvas.captureStream(10);
    if (sound) {
      const audio = new AudioContext({ sampleRate: 16000 });
      const source = audio.createBufferSource();
      const dest = audio.createMediaStreamDestination();
      const data = new Int16Array(Uint8Array.from(atob(sound), c => c.charCodeAt(0)).buffer);
      source.buffer = audio.createBuffer(1, data.length, 16000);
      source.buffer.getChannelData(0).set(Float32Array.from(data, n => n / 32768));
      // Keep the known reference intact instead of repeating the opening mid-sample.
      source.loop = false;
      source.connect(dest);
      stream.addTrack(dest.stream.getAudioTracks()[0]);
      source.start(audio.currentTime + 0.85);
      await audio.resume();
    }
    player.muted = true;
    player.srcObject = stream;
    await player.play();
  }, pcm ? readFileSync(pcm).toString('base64') : null);
  await page.waitForTimeout(6000);
  await advance(page, 1);
  // Saved at once with the rules; image, sound and the model follow.
  await expect.poll(async () => (await events()).length).toBe(1);
  await expect.poll(async () => (await events())[0].audit.media, { timeout: 60000 }).not.toBe('pending');
  const [event] = await events();
  if (process.env.DOOMSCROLL_TEST_LANGUAGE) expect(event.mediaReport.language).toBe(process.env.DOOMSCROLL_TEST_LANGUAGE);
  expect(event.mediaReport).toMatchObject({ ocr: 'read', ...(pcm ? { speech: 'read' } : {}) });
  await expect(options.getByText(/Cooking a tasty meal/i).first()).toBeAttached();
  const ready = options.waitForEvent('download');
  await options.getByRole('button', { name: 'Export diagnostics (1)' }).click();
  const csv = readFileSync(await (await ready).path(), 'utf8');
  expect(csv).toContain('Speech status');
  expect(csv).toContain('Normalized semantic input');
  expect(csv).toContain('Top candidates');
  expect(event.audit.candidates.topic).toHaveLength(3);
  expect(event.audit.candidates.inputLength).toBeGreaterThan(0);
  expect(event.audit.revision).toBe(textModel(textEngine).revision);
  const ordinary = (await send('EXPORT_DATA',{which:'reels'})).csv;
  expect(ordinary).toContain('speechStatus');
  expect(ordinary).not.toMatch(/Cooking a tasty meal|Normalized semantic input|data:image/i);
  expect(csv).toContain('SYNTHETIC00');
  expect(csv).toMatch(/Cooking a tasty meal/i);
  expect(csv).not.toMatch(/data:image/);
  const [trace] = toObjects(parseCSV(csv));
  expect(trace.observationId).toBe(event.id);
  expect(trace.workerBuild).toBe(event.contentBuild);
  if (pcm) {
    expect(trace.Speech.length).toBeGreaterThan(0);
    expect(ordinary).not.toContain(trace.Speech);
    console.log('Synthetic speech check', JSON.stringify([trace['Detected language'],trace['Decoder mode'],trace['Speech task'],trace.Speech,trace['Processing ms']]));
  }
  expect(event.classificationDetails?.engine).toBe(engineIds[textEngine]);
  await options.getByRole('button',{name:'Stop and clear inspector'}).click();
  await expect(options.getByText(/Cooking a tasty meal/i)).toHaveCount(0);
  expect(JSON.stringify(event)).not.toMatch(/cooking a tasty meal|data:image|delicious meal/i);
  await send('UPDATE_SETTINGS', { collectionMode: 'minimal' });
  expect((await send('GET_SETTINGS')).mediaAnalysis).toBe(false);
});

test('temporary inspector receives only new views and clears on minimal collection',async()=>{
  await openPart('Advanced');
  const start=options.getByRole('button',{name:'Inspect new Reels for 5 minutes'});
  await expect(start).toBeVisible();
  await start.click();
  await expect(options.getByText(/Waiting for a new completed/)).toBeVisible();
  const page=await feed();
  await page.waitForTimeout(1400); // exceed focused dwell threshold
  await advance(page,1);
  await expect(options.locator('dl').filter({hasText:'Page rule points'})).toContainText('crying again tonight');
  await options.bringToFront();
  await options.locator('label.toggle').filter({hasText:'Minimal collection'}).click();
  await expect.poll(async()=>(await send('GET_SETTINGS')).collectionMode).toBe('minimal');
  await expect(options.getByText('Page rule points')).toHaveCount(0);
  await expect(start).toHaveCount(0);
  await options.reload();
  await openPart('Advanced');
  await expect(options.getByText('Show the diagnostic panel on Instagram')).toBeVisible();
  await expect(start).toHaveCount(0);
  expect((await send('EXPORT_DATA',{which:'reels'})).csv).not.toMatch(/Page rule points|Selection rule/);
});

test('the normal build describes no picture, speech or model work, but still shows what an earlier build saved', async () => {
  test.skip(isModelManifest(packagedManifest()), 'rules build only');
  const words = /\bOCR\b|speech|\bmodel\b|\btuning\b|Hindi mode|Decoder/i;
  await openPart('Advanced');
  expect(await options.locator('body').innerText()).not.toMatch(words);
  await options.getByLabel(/Include private captions/).check();
  await options.getByRole('button', { name: 'Inspect new Reels for 5 minutes' }).click();
  await expect(options.getByText(/Waiting for a new completed/)).toBeVisible();
  const page = await feed();
  await page.waitForTimeout(1400);
  await advance(page, 1);
  await expect(options.locator('dl').filter({ hasText: 'Page rule points' })).toContainText('crying again tonight');
  await options.bringToFront();
  const saved = options.waitForEvent('download');
  await options.getByRole('button', { name: /^Export diagnostics/ }).click();
  const csv = readFileSync(await (await saved).path(), 'utf8');
  expect(csv).toContain('crying again tonight');
  expect(csv).not.toMatch(words);
  expect(await options.locator('body').innerText()).not.toMatch(words);
  await page.close();

  const session = async () => {
    await options.reload();
    await options.locator('.session-head').first().click();
    await options.getByText('Recognition by Reel', { exact: true }).click();
    await expect(options.locator('.session-body')).toContainText('Reel 1');
    return options.locator('.session-body').innerText();
  };
  expect(await session()).not.toMatch(words);
  await options.evaluate(() => new Promise((done, fail) => {
    const open = indexedDB.open('doomscroll');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('reelEvents', 'readwrite');
      const store = tx.objectStore('reelEvents');
      store.getAll().onsuccess = (event) => store.put({ ...event.target.result[0], mediaReport: { ocr: 'read', speech: 'read' } });
      tx.oncomplete = () => { open.result.close(); done(); };
      tx.onerror = () => fail(tx.error);
    };
  }));
  const earlier = await session();
  expect(earlier).toContain('OCR read 1');
  expect(earlier).toContain('Speech read');
});

test('automatic diagnostics saves ten new views once and clears the inspector', async () => {
  await openPart('Advanced');
  await options.getByLabel('Download diagnostic CSV after 10 views and stop').check();
  await options.getByRole('button', { name: 'Inspect new Reels for 5 minutes' }).click();
  await expect(options.getByText(/Waiting for a new completed/)).toBeVisible();
  const page = await feed();
  const ready = options.waitForEvent('download');
  for (const index of [1,2,3,4,5,6,5,4,3,2]) {
    await page.waitForTimeout(1450);
    await advance(page, index);
  }
  const saved = await ready;
  expect(saved.suggestedFilename()).toBe('doomscroll-diagnostics.csv');
  const rows = readFileSync(await saved.path(), 'utf8').trim().split('\n');
  expect(rows).toHaveLength(11);
  expect(rows[0]).toContain('observationId');
  expect(rows.join(' ')).not.toMatch(/crying again|SYNTHETIC00|reelShortcode|Normalized semantic input/);
  await expect(options.getByText('Page rule points')).toHaveCount(0);
  await expect(options.getByRole('button', {name: 'Inspect new Reels for 5 minutes'})).toBeVisible();
});

test('worker handshake matches packaged manifest and reload invalidates existing Instagram contexts', async () => {
  const expected = buildId(version, model);
  expect(await send('CHECK_BUILD', {build:'stale'})).toMatchObject({compatible:false});
  const runtime = await send('CHECK_BUILD',{build:expected});
  expect(runtime).toMatchObject({compatible:true,build:expected,classifier,taxonomy:2});
  expect(runtime.revision).toBe(model ? textModel(textEngine).revision : '');
  const page=await feed();
  await page.waitForTimeout(1500);
  await advance(page,1);
  await expect.poll(async()=> (await events()).length).toBe(1);
  const [event]=await events();
  expect(event).toMatchObject({contentBuild:expected,audit:{worker:expected,classifier,taxonomy:2,delivery:'live'}});
  await worker.evaluate(()=>setTimeout(()=>chrome.runtime.reload(),50));
  await expect(page.getByText(/Refresh this Instagram tab/)).toBeVisible({timeout:12000});
});
