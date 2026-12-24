/** True only in the experimental build (DOOMSCROLL_MODEL=1); see scripts/lib/build-variant.mjs. */
declare const __DOOMSCROLL_MODEL__: boolean;
/** The one text engine in this build; see src/shared/engines.ts. */
declare const __DOOMSCROLL_ENGINE__: 'nli' | 'e5' | 'e5-mini';
/** Hash of the source this build was made from; see scripts/lib/build-id.mjs. */
declare const __DOOMSCROLL_SOURCE__: string;
