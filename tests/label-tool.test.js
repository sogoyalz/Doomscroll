import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { afterAll, describe, expect, it } from 'vitest';
import { colorForCategory } from '../src/shared/palette.ts';
import { CATEGORIES } from '../src/shared/taxonomy.ts';

// Run the actual standalone tool, including its export serializer.
const page = new JSDOM(readFileSync(resolve('tools/label.html'), 'utf8'), {
  runScripts: 'dangerously',
});
afterAll(() => page.window.close());

it('offers every category the classifier can give, in the same colours', () => {
  expect(page.window.eval('[...CHARGED, ...TOPICS, "neutral"]')).toEqual([...CATEGORIES]);
  for (const name of CATEGORIES) expect(page.window.eval('COLORS')[name]).toBe(colorForCategory(name));
});

it('can neither load nor send anything', () => {
  const policy = page.window.document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content;
  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("form-action 'none'");
  expect(policy).not.toMatch(/https?:|\*|connect-src/);
});

describe('labeling tool CSV export', () => {
  it.each(['=1+1', '+1+1', '-1+1', '@SUM(A1)', '\ttabbed', '\rcarriage', '\nline', '＝1+1', '＠SUM(A1)'])(
    'neutralizes spreadsheet formula input %j',
    (input) => {
      const output = page.window.cell(input);
      expect(page.window.parseCSV('value\n' + output)[1][0]).toBe("'" + input);
    },
  );

  it.each(['ordinary caption', 'a,b', 'say "hello"', 'two\nlines'])(
    'preserves ordinary text %j through CSV parsing',
    (input) => {
      expect(page.window.parseCSV('value\n' + page.window.cell(input))[1][0]).toBe(input);
    },
  );
});
