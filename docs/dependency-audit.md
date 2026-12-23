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
