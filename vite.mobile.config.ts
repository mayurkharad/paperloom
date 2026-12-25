import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path, { resolve } from 'node:path';
import { defineConfig, normalizePath, type Plugin } from 'vite';

/** Builds the screens and the engine for the Android app into out/mobile. Run with: npm run build:mobile */
const mobile = (f: string) => normalizePath(resolve('src/mobile', f));
const SHIMS: Record<string, string> = {
  'node:fs': 'shims/fs.ts',
  'node:path': 'shims/path.ts',
  'node:os': 'shims/os.ts',
  'node:crypto': 'shims/crypto.ts',
  electron: 'shims/electron.ts',
};
/** Files of the desktop app that have a phone version. */
const TWINS: Record<string, string> = {
  './engine.ts': 'engine.ts',
  './office.ts': 'office.ts',
  './chromium.ts': 'print.ts',
  './store.ts': 'store.ts',
};
/** Screens that look different on a phone. */
const SCREENS = ['./Home', './TabBar', './SettingsPage'];
const swap = (): Plugin => ({
  name: 'phone-versions',
  enforce: 'pre',
  async resolveId(source, importer) {
    const from = path.basename(path.dirname(importer?.split('?')[0] ?? ''));
    if (SHIMS[source]) return mobile(SHIMS[source]);
    if (from === 'main' && TWINS[source]) return mobile(TWINS[source]);
    if (from === 'renderer' && SCREENS.includes(source)) return mobile(`${source.slice(2)}.tsx`);
    if (from === 'engine' && source === './load.ts') return mobile('load.ts');
    if (source.endsWith('?wrapped')) {
      const r = await this.resolve(source.replace('?wrapped', ''), importer, { skipSelf: true });
      return r && `${r.id}?wrapped`;
    }
  },
  /** Plain scripts that expect globals become a function that receives them, so nothing needs eval. */
  load(id) {
    if (!id.endsWith('?wrapped')) return;
    const code = fs
      .readFileSync(id.replace('?wrapped', ''), 'utf8')
      // inside a module, `this` is no longer the global object these scripts count on
      .replace(/\bvar global_object = this;/, 'var global_object = globalThis;');
    return `export default function run(globals) { return inner(globals.Module, globals.importScripts, globals.location); }
function inner(Module, importScripts, location) {${code}
;return { Module };}`;
  },
});
/**
 * PDF.js sizes pages with the CSS function round(), which web views before version 125 don't know. Without it
 * every page is a thin line, so those get the plain size instead.
 */
const plainSizes: Plugin = {
  name: 'plain-sizes',
  transform(code, id) {
    if (!id.includes('pdfjs-dist/legacy/build/pdf.mjs')) return;
    let n = 0;
    const out = code.replace(
      /`round\(down, (var\(--total-scale-factor\) \* \$\{page(?:Width|Height)\}px), var\(--scale-round-[xy]\)\)`/g,
      (whole, size) => {
        n++;
        return `(CSS.supports('width', 'round(down, 1px, 1px)') ? ${whole} : \`calc(${size})\`)`;
      },
    );
    if (n !== 2)
      this.error('PDF.js sizes its pages differently now: look at plainSizes in vite.mobile.config.ts');
    return { code: out, map: null };
  },
};
const extraFiles: Plugin = {
  name: 'extra-files',
  closeBundle() {
    const out = resolve('out/mobile');
    for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs'])
      fs.cpSync(resolve('node_modules/pdfjs-dist', d), resolve(out, 'pdfjs', d), { recursive: true });
    fs.mkdirSync(resolve(out, 'ocr'), { recursive: true });
    fs.copyFileSync(
      resolve('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
      resolve(out, 'ocr/eng.traineddata.gz'),
    );
  },
};

export default defineConfig({
  root: 'src/mobile',
  define: { __PHONE__: true },
  base: '/',
  plugins: [swap(), plainSizes, react(), extraFiles],
  resolve: {
    alias: [
      // the version of PDF.js for browsers that are not brand new
      { find: /^pdfjs-dist$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' },
      { find: /^pdfjs-dist\/build\/(.*)$/, replacement: 'pdfjs-dist/legacy/build/$1' },
      { find: /^pdfjs-dist\/web\/(.*)$/, replacement: 'pdfjs-dist/legacy/web/$1' },
    ],
  },
  worker: { format: 'es', plugins: () => [swap()] },
  build: {
    outDir: resolve('out/mobile'),
    emptyOutDir: true,
    target: 'chrome120',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 6000,
  },
});
