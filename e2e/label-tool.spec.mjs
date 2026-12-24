// The labelling page in a real browser, keyboard only, on made-up samples.
// Needs no extension build.
import { test as base, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const cli = (...args) => execFileSync(process.execPath, ['scripts/annotation.mjs', ...args], { encoding: 'utf8', stdio: 'pipe' });

const test = base.extend({
  folder: async ({ browserName: _ }, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'label-tool-'));
    cli('prepare', 'research/synthetic/SYNTHETIC-export.json', '--out', join(dir, 'set'), '--synthetic', 'yes');
    cli('page', join(dir, 'set'));
    await use(join(dir, 'set'));
    rmSync(dir, { recursive: true, force: true });
  },
  requests: async ({ page }, use) => {
    const seen = [];
    page.on('request', (r) => { if (!/^(file|blob):/.test(r.url())) seen.push(r.url()); });
    page.on('dialog', (d) => d.accept());
    await use(seen);
  },
});

test('a person can label everything with the keyboard, stop, undo and export', async ({ page, folder, requests }) => {
  const { samples } = JSON.parse(readFileSync(join(folder, 'tasks.json'), 'utf8'));
  let keys = 0;
  const press = async (...list) => { for (const k of list) { keys++; await page.keyboard.press(k); } };
  const heading = page.locator('main h2');
  const status = page.locator('#status');
  const at = (n) => expect(heading).toHaveText(`Sample ${n} of ${samples.length}`);
  await page.goto(pathToFileURL(join(folder, 'annotate.html')).href);
  await at(1); // one file, no form to fill in first

  // An incomplete record says what is missing and is not saved.
  await press('1', 'Enter');
  await expect(status).toContainText('main topic, the language, the tone, what told you the topic');
  await expect(status).toContainText('You opened "Knowledge"');
  await press('2', '1', 'Enter');
  await expect(status).toHaveText('Not saved. Still missing: the tone, what told you the topic.');
  await at(1);

  // Unfinished choices survive a reload, and so do answers.
  await page.reload();
  await expect(page.locator('fieldset[data-q="topic"] .now')).toHaveText(' ✓ Careers');
  await expect(page.locator('fieldset.active')).toHaveAttribute('data-q', 'tone');
  await press('1', '1', 'Enter');
  await at(2);
  await page.reload();
  await at(2);
  await expect(status).toContainText('1 of 12');

  // A complete record takes six keys.
  keys = 0;
  await press('4', '1', '1', '1', '1', 'Enter');
  await at(3);
  expect(keys).toBe(6);

  // Undo brings the record back, unsaved, with its choices.
  await press('z');
  await at(2);
  await expect(page.locator('fieldset[data-q="topic"] .now')).toHaveText(' ✓ Food');
  await expect(page.getByText('1 labelled')).toBeVisible();
  await press('Enter');
  await at(3);

  // Label the rest. The near-copy of the first caption is pointed out and copied only on request.
  const plans = {
    unsure: ['u', '6', '0', 'Enter'], // evidence is not asked
    none: ['n', '1', '1', '1', 'Enter'],
    group: ['3', '0', '3', '2', '1', '2', 'a', 'Enter'], // group only, two sources, ambiguous
    more: ['4', '1', '1', '1', '1', 's', '4', '2', 'f', '3', 'h', '1', 'Enter'],
  };
  const open = Object.keys(plans);
  const where = {};
  let warned = 0;
  for (let n = 3; n <= samples.length; n++) {
    await at(n);
    if (await page.locator('.notice').count()) {
      warned++;
      await expect(page.locator('.notice')).toContainText('which you already labelled');
      await expect(page.locator('input:checked')).toHaveCount(0);
      await press('c', 'Enter');
    } else {
      const plan = open.shift();
      if (plan) where[plan] = n;
      await press(...(plans[plan] ?? ['2', '3', '1', '1', '1', 'Enter']));
    }
  }
  expect(warned).toBeGreaterThan(0);
  await expect(status).toHaveText('All labelled. Now click the download button.');

  // Change an earlier answer.
  await press('ArrowLeft', 't', '6', 'Enter');

  const waiting = page.waitForEvent('download');
  await press('d');
  const file = join(folder, 'labels-reader-1.json');
  await (await waiting).saveAs(file);
  await expect(status).toContainText('12 of 12 labelled. No clear subject 1, can\'t tell 1, broad group only 1, ambiguous 1.');
  expect(cli('validate', join(folder, 'tasks.json'), file)).toContain('12/12 labelled, 0 problems');

  const text = readFileSync(file, 'utf8');
  const { synthetic, annotations } = JSON.parse(text);
  expect(synthetic).toBe(true);
  const of = (n) => annotations.find((a) => a.id === samples[n - 1].id);
  expect(of(2)).toEqual({ id: samples[1].id, topic: 'food', group: 'living', secondary: null, tone: 'none-evident', format: null, language: 'en', neededSignal: ['caption'], confidence: null, ambiguous: false });
  expect(of(where.unsure)).toMatchObject({ topic: 'cannot-tell', group: null, neededSignal: null, tone: 'unknown', language: 'none' });
  expect(of(where.none)).toMatchObject({ topic: 'no-clear-subject', group: null });
  expect(of(where.group)).toMatchObject({ topic: null, group: 'active', neededSignal: ['caption', 'hashtags'], ambiguous: true });
  expect(of(where.more)).toMatchObject({ secondary: ['travel'], format: 'sketch', confidence: 'high' });
  expect(of(11).topic).toBe('other');

  // The one command takes the file from here, and says that all of this is made up.
  const said = execFileSync(process.execPath, ['scripts/evaluate-pilot.mjs', folder, '--only', 'rules,tfidf'], { encoding: 'utf8' });
  expect(said).toContain('12 of 12 Reels have a usable label');
  expect(readFileSync(join(folder, 'pilot-report.md'), 'utf8')).toMatch(/SYNTHETIC: these labels or Reels are made up[^]*NOT an independent test[^]*tfidf-topic\*\* could not run: not enough labels/);

  // Nothing that was read is stored or exported, and nothing was sent.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  for (const { caption } of samples.filter((s) => s.caption.length > 5)) for (const kept of [stored, text]) expect(kept).not.toContain(caption);
  expect(requests).toEqual([]);
});

for (const [name, options] of [['a narrow screen', { viewport: { width: 400, height: 800 } }], ['dark mode', { colorScheme: 'dark' }]]) {
  test(`works on ${name}`, async ({ browser, folder }) => {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    await page.goto(pathToFileURL(join(folder, 'annotate.html')).href);
    // The mouse or a finger is enough too: group, topic, language, tone, evidence, save.
    await page.getByRole('button', { name: /Living/ }).click();
    for (const [question, text] of [['topic', 'Food'], ['language', 'English'], ['tone', 'None evident'], ['neededSignal', 'Caption']]) {
      await page.locator(`fieldset[data-q="${question}"] label:visible`, { hasText: text }).first().click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await expect(page.locator('fieldset.active')).toHaveAttribute('data-q', 'neededSignal');
    await page.getByRole('button', { name: /^Save and next/ }).click();
    await expect(page.locator('main h2')).toHaveText('Sample 2 of 12');

    // Text on every kind of button has at least 4.5:1 contrast. The page uses flat colours only.
    await page.keyboard.press('4');
    await page.keyboard.press('1');
    const lowest = await page.evaluate(() => {
      const light = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const behind = (n) => { for (; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (!/, 0\)$|transparent/.test(c)) return c; } return getComputedStyle(document.body).backgroundColor; };
      return Math.min(...[...document.querySelectorAll('main .opt, main button:not(:disabled), main legend, main .now, main p, main small, main .notice')].filter((n) => n.checkVisibility()).map((n) => {
        const [a, b] = [light(getComputedStyle(n).color), light(behind(n))].sort((x, y) => y - x);
        return (a + 0.05) / (b + 0.05);
      }));
    });
    expect(lowest).toBeGreaterThan(4.5);
    await context.close();
  });
}

test('the same page open twice does not lose answers', async ({ context, folder }) => {
  const url = pathToFileURL(join(folder, 'annotate.html')).href;
  const [one, two] = [await context.newPage(), await context.newPage()];
  await one.goto(url);
  await two.goto(url);
  for (const k of ['4', '1', '1', '1', '1', 'Enter']) await one.keyboard.press(k);
  await expect(two.locator('main h2')).toHaveText('Sample 2 of 12');
  await expect(two.locator('#status')).toContainText('another tab');
  for (const k of ['2', '3', '1', '1', '1', 'Enter']) await two.keyboard.press(k);
  await expect(one.getByText('2 labelled')).toBeVisible();
  await one.reload();
  await expect(one.getByText('2 labelled')).toBeVisible();
});

test('works with Tab and arrow keys, and every choice has a name', async ({ page, folder }) => {
  await page.goto(pathToFileURL(join(folder, 'annotate.html')).href);
  await page.keyboard.press('l');
  await page.keyboard.press('Tab');
  await expect(page.locator('input:focus')).toHaveAttribute('name', 'language');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  // Moving inside a list chooses, as in any list, but does not jump to the next question.
  await expect(page.locator('input:focus')).toHaveAttribute('name', 'language');
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
  const names = await page.locator('main input').evaluateAll((all) => all.map((i) => i.labels[0]?.textContent.trim()));
  expect(names.every(Boolean)).toBe(true);
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Help' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Help' })).toBeHidden();
});
