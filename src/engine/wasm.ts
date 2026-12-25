import { ghostscriptModule, qpdfModule } from './load.ts';
import { UserError } from './mu.ts';

type Files = Record<string, Uint8Array>;
export type RunResult = {
  code: number;
  log: string[];
  read: (name: string) => Uint8Array | null;
  list: (dir: string) => string[];
};

export async function qpdf(files: Files, args: string[]): Promise<RunResult> {
  const log: string[] = [];
  const line = (s: string) => log.push(s);
  const M = await qpdfModule({ noInitialRun: true, print: line, printErr: line });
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

export async function ghostscript(
  files: Files,
  args: string[],
  onLine?: (s: string) => void,
): Promise<RunResult> {
  const log: string[] = [];
  const line = (s: string) => {
    log.push(s);
    onLine?.(s);
  };
  const M = await ghostscriptModule({ print: line, printErr: line });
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
