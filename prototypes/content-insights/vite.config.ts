import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [react()],
  define: { __DOOMSCROLL_MODEL__: 'false', __DOOMSCROLL_ENGINE__: '"nli"', __DOOMSCROLL_SOURCE__: '"prototype"' },
  resolve: { alias: { '@shared': fileURLToPath(new URL('../../src/shared', import.meta.url)) } },
});
