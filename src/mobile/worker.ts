import './shims/process.ts';
import fs, { kept, onKeep, walk } from './shims/fs.ts';
import path from './shims/path.ts';
import { handlers, runJob } from '../main/runner.ts';
import { installedOcr, installOcr, mtLanguages } from '../main/languages.ts';
import { answer, ask } from './ask.ts';
import { Engine, ToolError } from './engine.ts';
import { setSettings } from './store.ts';

const post = (m: any, transfer: Transferable[] = []) => (self as any).postMessage(m, transfer);
const engine = new Engine();
onKeep((p, data) => ask('keep', { path: p, data }));
/** A finished file, copied out of this worker's memory. */
const out = (p: string) => ({ path: p, bytes: new Uint8Array(fs.readFileSync(p)) });

const api: Record<string, (say: (event: string, ...a: any[]) => void, ...a: any[]) => any> = {
  engine: (_, op: string, args: any) => engine.call(op, args),
  async job(say, id: string, tool: string, files: any[], options: any, settings: any) {
    setSettings(settings);
    const r = await runJob(id, tool, files, options, (p) => say('progress', id, p), '/out');
    return { ...r, files: walk('/out').map(out) };
  },
  async prepare(_, p: string, password?: string) {
    const r = await engine.call('normalize', { path: p, password, output: `/tmp/${path.basename(p)}` });
    return out(r.path);
  },
  async photo(_, p: string) {
    await engine.call('imagesToPdf', {
      inputs: [{ path: p }],
      output: '/tmp/p.pdf',
      size: 'fit',
      orientation: 'auto',
      margin: 0,
    });
    const [first] = await engine.call<string[]>('extractImages', {
      path: '/tmp/p.pdf',
      outputPrefix: '/tmp/i-',
      format: 'jpg',
    });
    if (!first) throw new ToolError('image', 'That picture could not be read.');
    return out(first);
  },
  'seal-create': (_, name: string, email: string, password: string) =>
    engine.call('makeIdentity', { name, email, password, output: '/data/identity.p12' }),
  async 'seal-import'(_, p: string, password: string) {
    await engine.call('organize', {
      inputs: [],
      slots: [{ blank: { w: 200, h: 200 } }],
      output: '/tmp/b.pdf',
    });
    const r = await engine.call('sign', { path: '/tmp/b.pdf', output: '/tmp/x.pdf', identity: p, password });
    fs.copyFileSync(p, '/data/identity.p12');
    return r.name as string;
  },
  'ocr-installed': () => installedOcr(),
  'ocr-install': (say, lang: string) => installOcr(lang, (d, t) => say('download', lang, d, t)),
  'mt-languages': () => mtLanguages(),
};

self.onmessage = async ({ data: m }: MessageEvent) => {
  if (m.type === 'answer') return answer(m);
  try {
    const value = await api[m.name]((...a) => post({ type: 'event', args: a }), ...m.args);
    await kept();
    const moved = [...(value?.files ?? []), value].filter((x) => x?.bytes).map((x) => x.bytes.buffer);
    post({ type: 'done', id: m.id, value }, moved);
  } catch (e: any) {
    post({
      type: 'error',
      id: m.id,
      code: String(e?.code ?? 'internal'),
      message: e instanceof ToolError ? e.message : 'Something went wrong. Please try again.',
      detail: String(e?.detail ?? e?.stack ?? e),
    });
  }
};
post({ type: 'ready', tools: Object.keys(handlers) });
