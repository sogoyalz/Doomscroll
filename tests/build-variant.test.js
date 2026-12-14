import { describe, expect, it } from 'vitest';
import source from '../manifest.json';
import { archiveName, isModelManifest, modelEnabled, variantManifest } from '../scripts/lib/build-variant.mjs';
import { auditStorePermissions } from '../scripts/lib/store-permissions.mjs';
import { normalizeClassificationMode } from '../src/shared/settings.ts';

const sources = [
  { path: 'a.ts', text: 'chrome.storage.local.get(k); chrome.alarms.create(n); chrome.notifications.create({})' },
];

describe('build variants', () => {
  it('retains the rules release name and gives the experimental artifact a separate name', () => {
    expect(archiveName(source.version, false)).toBe(`doomscroll-${source.version}.zip`);
    expect(archiveName(source.version, true)).toBe(`doomscroll-${source.version}-model.zip`);
  });

  it('only enables the model build for DOOMSCROLL_MODEL=1 exactly', () => {
    expect(modelEnabled({})).toBe(false);
    expect(modelEnabled({ DOOMSCROLL_MODEL: '0' })).toBe(false);
    expect(modelEnabled({ DOOMSCROLL_MODEL: 'true' })).toBe(false);
    expect(modelEnabled({ DOOMSCROLL_MODEL: '1' })).toBe(true);
  });

  it('the default (store) manifest has no offscreen permission and no WASM CSP', () => {
    const rules = variantManifest(source, false);
    expect(rules.permissions).not.toContain('offscreen');
    expect(rules.content_security_policy.extension_pages).not.toContain('wasm-unsafe-eval');
    expect(rules.content_security_policy.extension_pages).toContain("connect-src 'self'");
    expect(isModelManifest(rules)).toBe(false);
    expect(auditStorePermissions({ manifest: rules, sources })).toEqual([]);
  });

  it('the experimental manifest adds exactly offscreen and the WASM allowance', () => {
    const model = variantManifest(source, true);
    expect(model.permissions.filter((p) => p === 'offscreen')).toHaveLength(1);
    expect(model.content_security_policy.extension_pages).toContain('wasm-unsafe-eval');
    expect(auditStorePermissions({ manifest: model, sources })).toEqual([]);
    // Deriving a variant must not mutate the source manifest.
    expect(source.permissions).not.toContain('offscreen');
  });

  it('rejects a rules build that still allows WASM evaluation', () => {
    const rules = variantManifest(source, false);
    rules.content_security_policy.extension_pages += " 'wasm-unsafe-eval'";
    expect(auditStorePermissions({ manifest: rules, sources }).join()).toMatch(/wasm-unsafe-eval/);
  });

  it('falls back to rules when a saved model setting meets a build without the model', () => {
    expect(normalizeClassificationMode('local-ml', false)).toBe('local-rules');
    expect(normalizeClassificationMode('local-ml', true)).toBe('local-ml');
    expect(normalizeClassificationMode('local-rules', false)).toBe('local-rules');
    expect(normalizeClassificationMode('cloud-service', true)).toBe('local-rules');
    expect(normalizeClassificationMode(undefined, true)).toBe('local-rules');
  });
});
