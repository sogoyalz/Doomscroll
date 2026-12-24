# Dependency audit, 22 December 2026

Base: `128ff3a` (1.9.2).

| Tree | Before | After |
|---|---|---|
| Shipped (`npm audit --omit=dev`) | 0 | 0 |
| All (`npm audit`) | 6 high | 0 |

All six were denial-of-service advisories in build and test tools, reached through two paths:

| Path | Fix |
|---|---|
| `jsdom` 25 → `parse5` 7 | `jsdom` 27.4 (test only), which uses `parse5` 8.1.1 |
| `@crxjs/vite-plugin` 3 → `node-html-parser` 7 → `css-select` 5 → `domutils` 3 | Overrides: `node-html-parser` 9.0.22 and `domutils` 4.1.2 |

`npm audit fix --force` was not used: it would downgrade the build plugin to 2.3. The overrides can go once the plugin depends on fixed versions.

**Shipped code did not change.** Both rebuilt packages are byte-identical to 1.9.2:

- rules: `20df321fa594715d6ce68a466628728cb6b1dd042fa95e00552cb6ef104ba878`
- model: `d23c55149de2dbe518fc8637f53b5942a186f63f44480bec0f76336a0f46a53a`

## Bundled model assets (model build only)

Revisions and per-file SHA-256 are pinned in `scripts/model-assets.json` and `scripts/whisper-assets.json`, and checked by `scripts/prepare-model.mjs`. The rules build contains none of these.

| Asset | Licence text in the package |
|---|---|
| Zero-shot text model | Apache-2.0, `MODEL-LICENSE.txt` |
| Whisper Base | MIT, `WHISPER-LICENSE.txt` |
| Tesseract runtime | `runtime/TESSERACT-LICENSE.txt` |

Advisories change daily. Run both audits again before a release.

## Update, 23 December 2026

Advisories: 0 before and after. Only developer tools changed: Playwright 1.66.0, Vitest 5.1.2, typescript-eslint 8.76.0, Prettier 3.10.3, fake-indexeddb 6.2.9 and the types for Chrome, Node and React 18. Versions less than a week old were left for later. The secret scan is now pinned to the commit of v2.3.9, the same code as before.

**The extension does not change.** The package's checksum does, because the build ID covers the list of packages. With the ID and the file names that depend on it set aside, all 25 files of the rules build are identical.

Left out on purpose:

| Update | Why |
|---|---|
| `idb` 8.0.4 | It ships in the extension and handles saved history. It fixes nothing needed, so it can wait until after the live test |
| React 19, Vite 8, ESLint 10, TypeScript 7, jsdom 31, newer major versions of types | Large steps with no known fault to fix. Each needs its own branch and tests |
