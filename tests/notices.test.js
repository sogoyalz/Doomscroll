// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { noticesFor, packageFolder } from '../scripts/lib/notices.mjs';

describe('licence notices in the package', () => {
  it('find the package of a bundled module, and none for our own code', () => {
    expect(packageFolder('/a/node_modules/react/cjs/react.js')).toBe('/a/node_modules/react');
    expect(packageFolder('\0/a/node_modules/react/index.js?commonjs-module')).toBe('/a/node_modules/react');
    expect(packageFolder('/a/node_modules/x/node_modules/@scope/y/z.js')).toBe('/a/node_modules/x/node_modules/@scope/y');
    expect(packageFolder('/a/src/popup/main.tsx')).toBeNull();
  });

  it('carry the copyright lines, each package once', () => {
    const folder = (name) => resolve('node_modules', name);
    const text = noticesFor([folder('react'), folder('idb'), folder('react')]);
    expect(text.match(/^react \d/gm)).toHaveLength(1);
    expect(text).toContain('Copyright (c) Facebook, Inc. and its affiliates.');
    expect(text).toContain('Copyright (c) 2016, Jake Archibald');
  });

  it('refuse a package without a licence file', () => {
    const folder = mkdtempSync(join(tmpdir(), 'notices-'));
    try {
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'package.json'), '{"name":"bare","version":"1.0.0"}');
      expect(() => noticesFor([folder])).toThrow('bare has no licence file');
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
