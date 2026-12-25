import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { UserError } from './mu.ts';

const require = createRequire(import.meta.url);
/** Files inside app.asar are readable, but WASM loaders are happier with the unpacked copy. */
const real = (p: string) => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');

type Files = Record<string, Uint8Array>;
export type RunResult = {
  code: number;
  log: string[];
  read: (name: string) => Uint8Array | null;
  list: (dir: string) => string[];
};

let qpdfFactory: any;
export async function qpdf(files: Files, args: string[]): Promise<RunResult> {
  qpdfFactory ??= require('@neslinesli93/qpdf-wasm');
  const wasm = real(path.join(path.dirname(require.resolve('@neslinesli93/qpdf-wasm')), 'qpdf.wasm'));
  const log: string[] = [];
  const M = await (qpdfFactory.default ?? qpdfFactory)({
    locateFile: () => wasm,
    noInitialRun: true,
    print: (s: string) => log.push(s),
    printErr: (s: string) => log.push(s),
  });
  return exec(M, files, args, log);
}

/** Like qpdf(), but turns failures into messages a person can act on. */
export async function qpdfOk(files: Files, args: string[], out = '/out.pdf'): Promise<Uint8Array> {
  const r = await qpdf(files, args);
  const data = r.read(out);
  // 0 = fine, 3 = finished with warnings
  if ((r.code === 0 || r.code === 3) && data?.length) return data;
  const text = r.log.join('\n');
  if (/invalid password/i.test(text))
    throw new UserError('wrong-password', 'That password is not right for this PDF.');
  throw new UserError(
    'damaged',
    'This PDF has a structural problem. Run it through the Repair tool, then try again.',
  );
}

let gsLoad: any;
export async function ghostscript(
  files: Files,
  args: string[],
  onLine?: (s: string) => void,
): Promise<RunResult> {
  if (!gsLoad) gsLoad = (await import('@okathira/ghostpdl-wasm')).default;
  const wasm = real(path.join(path.dirname(require.resolve('@okathira/ghostpdl-wasm')), 'gs.wasm'));
  const log: string[] = [];
  const line = (s: string) => {
    log.push(s);
    onLine?.(s);
  };
  const M = await gsLoad({ wasmBinary: fs.readFileSync(wasm), print: line, printErr: line });
  return exec(M, files, args, log);
}

function exec(M: any, files: Files, args: string[], log: string[]): RunResult {
  for (const [name, data] of Object.entries(files)) M.FS.writeFile(name, data);
  let code = 0;
  try {
    code = M.callMain(args) ?? 0;
  } catch (e: any) {
    if (typeof e?.status === 'number') code = e.status;
    else {
      code = 99;
      log.push(String(e?.message ?? e));
    }
  }
  return {
    code,
    log,
    read: (name) => {
      try {
        return M.FS.readFile(name);
      } catch {
        return null;
      }
    },
    list: (dir) => {
      try {
        return M.FS.readdir(dir).filter((f: string) => !f.startsWith('.'));
      } catch {
        return [];
      }
    },
  };
}
