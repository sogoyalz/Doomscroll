import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { crx } from '@crxjs/vite-plugin';
import { fileURLToPath, URL } from 'node:url';
import baseManifest from './manifest.json';
// @ts-expect-error — plain ESM helper shared with the packaging scripts.
import { engineOf, modelEnabled, variantManifest } from './scripts/lib/build-variant.mjs';
// @ts-expect-error — plain ESM helper shared with the packaging scripts.
import { sourceId } from './scripts/lib/build-id.mjs';
// @ts-expect-error — plain ESM helper shared with the packaging scripts.
import { thirdPartyNotices } from './scripts/lib/notices.mjs';

// DOOMSCROLL_MODEL=1 builds the experimental zero-shot model variant. The
// default build is rules-only and never touches model weights or WASM.
const model: boolean = modelEnabled();
const manifest = variantManifest(baseManifest, model);
const notices = thirdPartyNotices(model ? ['tesseract.js', 'tesseract.js-core'] : []);

export default defineConfig({
  worker: { format: 'es', plugins: () => [notices.worker], rollupOptions: { output: {
    assetFileNames: asset => asset.names.includes('ort-wasm-simd-threaded.wasm')
      ? 'runtime/ort-wasm-simd-threaded.wasm' : 'assets/[name]-[hash][extname]',
  } } },
  plugins: [react(), crx({ manifest }), notices.main],
  // public/ holds only model weights, the ONNX runtime and the model licence.
  publicDir: model ? 'public' : false,
  define: {
    // Vitest exercises both code paths explicitly, so tests see the model path.
    __DOOMSCROLL_MODEL__: JSON.stringify(model || process.env.VITEST === 'true'),
    __DOOMSCROLL_ENGINE__: JSON.stringify(engineOf()),
    __DOOMSCROLL_SOURCE__: JSON.stringify(sourceId()),
  },
  build: {
    // Vite emits <link rel="modulepreload" crossorigin> to warm up chunks.
    // The crossorigin attribute makes Chrome fetch them in CORS mode, but the
    // real import of a chrome-extension:// resource resolves in a different
    // mode, so the preloaded copy never matches and is discarded — Chrome logs
    // "cross-world extension resource mismatch" and the chunk is fetched twice.
    //
    // Preloading exists to hide network latency. Extension pages load from
    // local disk, so it buys nothing here and costs a duplicate request.
    modulePreload: false,
    rollupOptions: {
      input: model ? { model: 'src/model/index.html' } : {},
      output: {
        assetFileNames: (asset) => asset.names.includes('ort-wasm-simd-threaded.wasm')
          ? 'runtime/ort-wasm-simd-threaded.wasm'
          : 'assets/[name]-[hash][extname]',
      },
    },
  },
  resolve: {
    alias: {
      // Everything runs on the processor. The default runtime also carries graphics card
      // support, which is never used here and is 12 MB larger.
      'onnxruntime-web/webgpu': 'onnxruntime-web/wasm',
      '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)),
    },
  },
  test: {
    include: ['tests/**/*.test.js'],
    // Most of this codebase reads Instagram's DOM, so jsdom is the useful
    // default. Note jsdom does not implement innerText — extractor.ts falls
    // back to textContent, which is the path these tests exercise.
    environment: 'jsdom',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.d.ts'],
      reporter: ['text', 'json-summary'],
    },
  },
});
