// ESLint 9 flat config. Same rule set as the former .eslintrc.cjs
// (eslint:recommended + typescript-eslint recommended, empty catch allowed,
// unused args prefixed with _ allowed).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      'dist/',
      'public/runtime/',
      'node_modules/',
      '.workspace-backup/',
      '.dev/',
      '.code-review-graph/',
      'docs/audit/',
      'research/.venv/',
      '**/*.bundle.js',
      '**/*.bundle.js.map',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, ...globals.webextensions, ...globals.es2021 },
    },
    rules: {
      // Best-effort DOM/messaging calls may fail when Instagram swaps the DOM
      // or the service worker is asleep.
      'no-empty': ['error', { allowEmptyCatch: true }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['tests/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.vitest } },
  },
  {
    files: ['**/*.mjs', '**/*.cjs', '*.config.js', '*.config.ts', 'e2e/**', 'scripts/**'],
    languageOptions: { globals: { ...globals.node } },
  },
);
