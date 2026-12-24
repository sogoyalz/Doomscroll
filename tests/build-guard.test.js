import { afterEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BuildGuard } from '../src/shared/BuildGuard.tsx';
import { version } from '../manifest.json';

afterEach(() => vi.unstubAllGlobals());

function render(running) {
  const reload = vi.fn();
  vi.stubGlobal('chrome', { runtime: { getManifest: () => ({ version: running }), reload } });
  const html = renderToStaticMarkup(createElement(BuildGuard, null, 'Dashboard'));
  expect(reload).not.toHaveBeenCalled();
  return html;
}

it('offers a manual reload instead of stale statistics after an unpacked update', () => {
  const html = render('1.5.0');
  expect(html).toContain('Reload Doomscroll');
  expect(html).toContain(version);
  expect(html).not.toContain('Dashboard');
});

it('keeps the dashboard available when the manifest matches', () => {
  expect(render(version)).toBe('Dashboard');
});
