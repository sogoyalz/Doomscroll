# 08 — Security, privacy and supply-chain changes

## Preserved (regression-tested, unchanged)
Sender-authorized routing (extension pages vs Instagram content commands); private-route exclusion; durable pending queue + UUID idempotency; serialized history writes; pause/delete cut-off timestamps; CSV formula-injection guards; `connect-src 'self'`; reproducible packaging (`package:verify` byte-identical). The e2e suite (19/19 applicable) exercises all of these on the packaged rules-only zip.

## Changes
| Area | Change | Evidence |
|---|---|---|
| Attack surface | Default build drops `offscreen`, `'wasm-unsafe-eval'`, the ONNX runtime (nightly) and a CDN fallback URL. `package.mjs` fails a rules build that contains any of them | [manifest summary](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/implementation/evidence/manifest-summary.txt), [package size](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/implementation/evidence/package-size.txt) |
| Message validation | `SHOW_TIME_REMINDER` shape-checked (`src/content/reminder-message.ts`) | 15 tests |
| Retention | 7/30/90 days. New installs 30; updates keep 90 (including users who never saved settings); shortening prunes immediately after confirmation | `tests/db.test.js`, `tests/settings.test.js` |
| Minimal mode | Classifies in memory, then persists no caption, hashtags, audio, creator or subtags. Reel stored as `HMAC-SHA-256(per-install secret, shortcode)` truncated to 132 bits | `tests/delivery-alarm.test.js` checks the stored record |
| Idle | Only the last interaction timestamp is kept; no keys, coordinates or targets | `src/content/idle.ts` |
| Background activity | Delivery alarm only while views are pending (was 1,440 wake-ups/day) | `tests/delivery-alarm.test.js`, e2e |
| Dependencies | `npm audit` 16 → **0**; runtime 0 → 0. ESLint 9 + typescript-eslint 8 with the same rules; `css-what` overridden to patched 8.1.0 (build and e2e verified) | `npm audit` / `npm audit --omit=dev` |
| CI | Actions pinned to full SHAs (resolved via `git ls-remote`), Dependabot, separate runtime (any advisory fails) and toolchain (high/critical fail) gates | `.github/` |

## Dependency advisory policy
- **Shipped code:** any advisory fails CI (`npm audit --omit=dev --audit-level=low`).
- **Toolchain:** high/critical fail. Moderate/low are reported in the job log and recorded here with dependency, advisory, exploitability, mitigation, blocker and review date. **Current list: none (0 advisories, 2026-12-13).**
- Overrides in use: `css-what ^8.1.0` (GHSA advisory on 2.0.0–8.0.0, via `@crxjs/vite-plugin` → `node-html-parser` → `css-select`). Remove it when CRXJS updates. Review 2027-03.

## Evaluated and rejected
- **`use_dynamic_url: true`** (DS-SEC-001). Implemented with a post-build manifest patch: 16/20 browser tests failed because CRXJS's loader imports content-script chunks by static URL. Reverted. Detectability is now disclosed in README and PRIVACY. The real fix (content scripts built without a module loader, so no web-accessible resources at all) means replacing CRXJS's content-script pipeline, which is deferred.

## Residual risks
- The page can observe `data-reel-*` attributes and probe static resources, so **use of the extension is detectable** by Instagram.
- The page can write well-formed `data-reel-code` values and poison its own users' statistics (shape validation prevents injection; DS-SEC-002).
- The pending-delivery copy in `chrome.storage.local` holds full text (≤24 h, deleted on save), even in minimal mode.
- HMAC pseudonyms are pseudonymization, not anonymization.
- CSV exports leave the extension's control once downloaded.

## Commit-email privacy (DS-PRIV-002) — owner action
Future commits can use GitHub's noreply address (no global change was made):
```sh
git config user.email "<id>+sogoyalz@users.noreply.github.com"   # in this repo only
```
Then enable *Settings → Emails → Keep my email addresses private* and *Block command line pushes that expose my email* on GitHub. Existing history isn't rewritten.
