import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { UserError, type Progress } from './mu.ts';

const require = createRequire(import.meta.url);
type Pack = { dir: string };
const GEMM: Record<string, string> = {
  int8_prepare_a: 'int8PrepareAFallback',
  int8_prepare_b: 'int8PrepareBFallback',
  int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
  int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
  int8_prepare_bias: 'int8PrepareBiasFallback',
  int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
  int8_select_columns_of_b: 'int8SelectColumnsOfBFallback',
};

let modPromise: Promise<any> | null = null;
function load(): Promise<any> {
  return (modPromise ??= new Promise((resolve, reject) => {
    const dir = path
      .join(path.dirname(require.resolve('@browsermt/bergamot-translator/package.json')), 'worker')
      .replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
    const wasm = fs.readFileSync(path.join(dir, 'bergamot-translator-worker.wasm'));
    const Module: any = {
      wasmBinary: wasm,
      print: () => {},
      printErr: () => {},
      onAbort: (e: any) => reject(new Error(String(e))),
      instantiateWasm(info: any, accept: any) {
        const gemm = Object.fromEntries(
          Object.entries(GEMM).map(([k, name]) => [k, (...a: any[]) => Module.asm[name](...a)]),
        );
        WebAssembly.instantiate(wasm, { ...info, wasm_gemm: gemm })
          .then(({ instance }: any) => accept(instance))
          .catch(reject);
        return {};
      },
      onRuntimeInitialized: () => resolve(Module),
    };
    // The glue script expects a worker-like global with `Module` already defined.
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
  }));
}

const models = new Map<string, any>();
function model(M: any, { dir }: Pack) {
  let m = models.get(dir);
  if (m) return m;
  const files = fs.readdirSync(dir);
  const get = (re: RegExp) => {
    const f = files.find((x) => re.test(x));
    if (!f)
      throw new UserError('language', 'This language pack is incomplete. Remove it and download it again.');
    return fs.readFileSync(path.join(dir, f));
  };
  const mem = (b: Buffer, align: number) => {
    const a = new M.AlignedMemory(b.byteLength, align);
    a.getByteArrayView().set(new Int8Array(b.buffer, b.byteOffset, b.byteLength));
    return a;
  };
  const vocabs = new M.AlignedMemoryList();
  if (files.some((f) => /^srcvocab/.test(f))) {
    vocabs.push_back(mem(get(/^srcvocab/), 64));
    vocabs.push_back(mem(get(/^trgvocab/), 64));
  } else vocabs.push_back(mem(get(/^vocab/), 64));
  const name = files.find((f) => /^model/.test(f)) ?? '';
  const cfg: Record<string, string | number | boolean> = {
    'beam-size': 1,
    normalize: '1.0',
    'word-penalty': 0,
    'cpu-threads': 0,
    'gemm-precision': /alphas/.test(name) ? 'int8shiftAlphaAll' : 'int8shiftAll',
    'skip-cost': true,
    alignment: 'soft',
    quiet: true,
    'quiet-translation': true,
    'max-length-break': 128,
    'mini-batch-words': 1024,
    workspace: 128,
    'max-length-factor': '2.0',
  };
  m = new M.TranslationModel(
    Object.entries(cfg)
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n') + '\n',
    mem(get(/^model/), 256),
    mem(get(/^lex/), 64),
    vocabs,
    null,
  );
  models.set(dir, m);
  return m;
}

/** Translate strings on this computer. Two packs means going through English. */
export async function translate(
  { texts, packs }: { texts: string[]; packs: Pack[] },
  progress: Progress,
): Promise<string[]> {
  const M = await load();
  const service = new M.BlockingService({ cacheSize: 0 });
  const chain = packs.map((p) => model(M, p));
  const out: string[] = [];
  // batches keep the progress bar honest and memory low
  for (let i = 0; i < texts.length;) {
    const batch: string[] = [];
    let len = 0;
    while (i + batch.length < texts.length && (batch.length === 0 || (len < 1600 && batch.length < 24))) {
      const t = texts[i + batch.length];
      batch.push(t);
      len += t.length;
    }
    progress(i, texts.length, 'Translating');
    const input = new M.VectorString(),
      opts = new M.VectorResponseOptions();
    batch.forEach((t) => {
      input.push_back(t);
      opts.push_back({ alignment: false, html: false, qualityScores: false });
    });
    const res =
      chain.length > 1
        ? service.translateViaPivoting(chain[0], chain[1], input, opts)
        : service.translate(chain[0], input, opts);
    batch.forEach((_, k) => out.push(res.get(k).getTranslatedText()));
    input.delete();
    opts.delete();
    res.delete();
    i += batch.length;
  }
  service.delete();
  return out;
}
