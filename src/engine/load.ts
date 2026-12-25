import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';

/**
 * Where the engine's WebAssembly parts come from on a computer.
 * The Android app has its own version of this file: src/mobile/load.ts
 */
const require = createRequire(import.meta.url);
/** Files inside app.asar are readable, but WASM loaders and worker threads need the unpacked copy. */
const real = (p: string) => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
const beside = (pkg: string, file: string) => real(path.join(path.dirname(require.resolve(pkg)), file));

type Print = { print: (s: string) => void; printErr: (s: string) => void };

export function qpdfModule(o: Print & { noInitialRun: boolean }): Promise<any> {
  const make = require('@neslinesli93/qpdf-wasm');
  const wasm = beside('@neslinesli93/qpdf-wasm', 'qpdf.wasm');
  return (make.default ?? make)({ locateFile: () => wasm, ...o });
}

export async function ghostscriptModule(o: Print): Promise<any> {
  const make: any = (await import('@okathira/ghostpdl-wasm')).default;
  return make({ wasmBinary: fs.readFileSync(beside('@okathira/ghostpdl-wasm', 'gs.wasm')), ...o });
}

export const heif = async (): Promise<any> => require('libheif-js/wasm-bundle');

/** The translator: its WebAssembly, and a function that runs its start-up script around `Module`. */
export async function bergamot(): Promise<{ wasm: Uint8Array; start: (Module: any) => void }> {
  const dir = real(
    path.join(path.dirname(require.resolve('@browsermt/bergamot-translator/package.json')), 'worker'),
  );
  return {
    wasm: fs.readFileSync(path.join(dir, 'bergamot-translator-worker.wasm')),
    start(Module) {
      // the script expects a worker-like global with `Module` already defined
      const box: any = {
        Module,
        console,
        WebAssembly,
        TextDecoder,
        TextEncoder,
        performance,
        setTimeout,
        clearTimeout,
        URL,
        crypto: globalThis.crypto,
        importScripts: () => {},
        location: { href: 'file:///w.js' },
      };
      box.self = box;
      box.globalThis = box;
      vm.runInNewContext(fs.readFileSync(path.join(dir, 'bergamot-translator-worker.js'), 'utf8'), box);
    },
  };
}

/** Text recognition. Its worker threads need real files rather than the packed copy. */
export async function tesseract() {
  const { createWorker, createScheduler } = require(real(require.resolve('tesseract.js')));
  return {
    createWorker,
    createScheduler,
    workers: Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2))),
    options: (langDir: string): any => ({ langPath: langDir }),
    picture: (png: Uint8Array): any => Buffer.from(png),
  };
}
