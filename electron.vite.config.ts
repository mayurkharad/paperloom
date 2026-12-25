import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import { resolve } from 'node:path';

/** Fonts, character maps and decoders the viewer loads on demand. */
const viewerFiles = {
  name: 'viewer-files',
  closeBundle() {
    for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs'])
      fs.cpSync(resolve('node_modules/pdfjs-dist', d), resolve('out/renderer/pdfjs', d), { recursive: true });
  },
};

/** ExcelJS brings a program for unpacking files. Paperloom only writes Excel files, so it stays out of the app. */
const leaveOut = {
  name: 'leave-out',
  enforce: 'pre' as const,
  resolveId: (id: string) => (id === 'unzipper' ? '\0left-out' : undefined),
  load: (id: string) => (id === '\0left-out' ? 'export default {}' : undefined),
};

export default defineConfig({
  main: {
    plugins: [leaveOut],
    build: {
      target: 'node24',
      rollupOptions: {
        input: { index: resolve('src/main/index.ts'), engine: resolve('src/engine/index.ts') },
        output: { format: 'es', entryFileNames: '[name].js', chunkFileNames: 'chunks/[name]-[hash].js' },
      },
    },
  },
  preload: {
    build: {
      rollupOptions: {
        input: { index: resolve('src/preload/index.ts') },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: 'src/renderer',
    base: '/',
    plugins: [react(), viewerFiles],
    build: {
      target: 'chrome140',
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 4000,
      rollupOptions: { input: resolve('src/renderer/index.html') },
    },
  },
});
