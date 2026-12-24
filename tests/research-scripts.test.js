// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { builtEngine, TEXT_MODELS, textModel } from '../scripts/lib/build-variant.mjs';
import { ENGINES } from '../src/shared/engines.ts';

describe('the engine inside a finished build', () => {
  const built = (...folders) => {
    const dist = mkdtempSync(join(tmpdir(), 'doomscroll-dist-'));
    for (const folder of ['whisper-base', ...folders]) mkdirSync(join(dist, 'models', folder), { recursive: true });
    try {
      return builtEngine(dist);
    } finally {
      rmSync(dist, { recursive: true });
    }
  };

  it('is read from the model folder, with the version the extension expects', () => {
    for (const [engine, { folder }] of Object.entries(TEXT_MODELS)) {
      expect(built(folder)).toBe(engine);
      expect(textModel(engine).revision).toBe(ENGINES[engine].revision);
    }
  });

  it('is refused when there is none or more than one', () => {
    expect(() => built()).toThrow('found 0');
    expect(() => built(TEXT_MODELS.nli.folder, TEXT_MODELS.e5.folder)).toThrow('found 2');
  });
});

describe('scripts/eval-evidence.mjs', () => {
  const run = (...args) =>
    spawnSync(process.execPath, ['scripts/eval-evidence.mjs', 'tests/fixtures/evidence-dev.json', ...args], { encoding: 'utf8' });

  it('says which rows are missing, and reads the sample with --dev', () => {
    expect(run().stderr).toContain('add --dev');
    expect(JSON.parse(run('--dev').stdout).report.A.n).toBe(12);
  });
});
