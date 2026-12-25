import bergamotWasm from '@browsermt/bergamot-translator/worker/bergamot-translator-worker.wasm?url';
import bergamotStart from '@browsermt/bergamot-translator/worker/bergamot-translator-worker.js?wrapped';
import qpdfStart from '@neslinesli93/qpdf-wasm/dist/qpdf.js?wrapped';
import qpdfWasm from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url';
import gsWasm from '@okathira/ghostpdl-wasm/gs.wasm?url';
import tesseractWorker from 'tesseract.js/dist/worker.min.js?url';
import tesseractCore from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import { FarWorker } from './far-worker.ts';
import { kept } from './shims/fs.ts';
import { dirAt } from './shims/url.ts';

/** Where the engine's WebAssembly parts come from inside the Android app. Same exports as src/engine/load.ts. */
const here = (u: string) => new URL(u, self.location.origin).href;
const data = async (u: string) => new Uint8Array(await (await fetch(here(u))).arrayBuffer());
type Print = { print: (s: string) => void; printErr: (s: string) => void };

let gsData: Promise<Uint8Array> | undefined;
export async function qpdfModule(o: Print & { noInitialRun: boolean }): Promise<any> {
  const make = qpdfStart({}).Module;
  return make({ locateFile: () => here(qpdfWasm), ...o });
}
export async function ghostscriptModule(o: Print): Promise<any> {
  const make: any = (await import('@okathira/ghostpdl-wasm')).default;
  return make({ wasmBinary: await (gsData ??= data(gsWasm)), ...o });
}
export async function heif(): Promise<any> {
  const make: any = (await import('libheif-js/libheif-wasm/libheif-bundle.mjs')).default;
  return make();
}
export async function bergamot(): Promise<{ wasm: Uint8Array; start: (Module: any) => void }> {
  return {
    wasm: await data(bergamotWasm),
    start: (Module) =>
      void bergamotStart({ Module, importScripts: () => {}, location: { href: here('/w.js') } }),
  };
}
export async function tesseract() {
  // its own worker fetches the language data, so that has to be in place
  await kept();
  (self as any).Worker = FarWorker;
  const { createWorker, createScheduler } = (await import('tesseract.js/dist/tesseract.esm.min.js'))
    .default as any;
  return {
    createWorker,
    createScheduler,
    workers: Math.max(1, Math.min(2, Math.floor((navigator.hardwareConcurrency || 2) / 4))),
    options: (langDir: string): any => ({
      langPath: here(dirAt(langDir)),
      workerPath: here(tesseractWorker),
      corePath: here(tesseractCore),
      workerBlobURL: false,
    }),
    picture: (png: Uint8Array): any => new Blob([png as BlobPart], { type: 'image/png' }),
  };
}
