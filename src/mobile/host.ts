import { baseName, extOf } from '../shared/tools';
import { fileAt, partAt, statAt } from './shims/url';

/**
 * Stands between the screens and Android. On a computer the screens talk to Electron through
 * `window.paperloom`; here the same calls are answered by a worker that holds the PDF engine, and by
 * a small Android bridge (android/app/src/main/kotlin/Bridge.kt) for files, sharing and printing.
 */
type Reply = { ok: true; value: any } | { ok: false; code: string; message: string };
class Fail extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

// ---- Android
const port = (window as any).PaperloomNative as {
  postMessage: (m: string | ArrayBuffer) => void;
  onmessage: ((e: { data: any }) => void) | null;
};
const waiting = new Map<number, (r: Reply) => void>();
let seq = 0;
const listeners = new Map<string, Set<(...a: any[]) => void>>();
const emit = (ev: string, ...a: any[]) => listeners.get(ev)?.forEach((f) => f(...a));
port.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.event) return emit(m.event, ...(m.args ?? []));
  waiting.get(m.id)?.(m);
  waiting.delete(m.id);
};
function native<T = any>(op: string, args: any = {}): Promise<T> {
  const id = ++seq;
  return new Promise((ok, no) => {
    waiting.set(id, (r) => (r.ok ? ok(r.value) : no(new Fail(r.code, r.message))));
    port.postMessage(JSON.stringify({ id, op, args }));
  });
}
type Stored = { path: string; size: number; place?: string };
const PIECE = 1 << 20;
let line: Promise<any> = Promise.resolve();
/** Hand bytes to Android in pieces: into Downloads, the app's private folder, or a temporary place. */
function store(
  bytes: Uint8Array,
  o: { kind: 'download' | 'data' | 'temp'; name: string; folder?: string },
): Promise<Stored> {
  const job = line.then(async () => {
    await native('store-begin', { ...o, size: bytes.length });
    for (let i = 0; i < bytes.length; i += PIECE) {
      port.postMessage(bytes.slice(i, i + PIECE).buffer);
      // let Android catch up now and then, so a large file never piles up in memory
      if ((i / PIECE) % 8 === 7) await native('store-wait');
    }
    return native<Stored>('store-end');
  });
  line = job.catch(() => {});
  return job;
}
const load = async (p: string) => {
  const r = await fetch(fileAt(p));
  if (!r.ok) throw new Fail('missing', 'This file was moved or deleted.');
  return new Uint8Array(await r.arrayBuffer());
};
const stat = async (p: string): Promise<{ size: number; at: number }> => (await fetch(statAt(p))).json();

// Android's web view cuts a range out of whatever it is given, even when it is that range already.
// So the parts PDF.js asks for go into the address instead of a header.
const plainFetch = window.fetch.bind(window);
window.fetch = (what, o) => {
  const head = new Headers(o?.headers);
  const range = head.get('range');
  if (!range || (typeof what === 'object' && 'method' in what) || !String(what).includes('/~file/'))
    return plainFetch(what, o);
  head.delete('range');
  return plainFetch(partAt(String(what), range), { ...o, headers: head });
};

// ---- the engine
async function picture(bytes: Uint8Array, mime: string): Promise<Uint8Array | null> {
  const u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  try {
    const i = new Image();
    i.src = u;
    await i.decode();
    let w = i.naturalWidth || 800,
      h = i.naturalHeight || 600;
    const k = mime.includes('svg') ? Math.max(1, 2000 / Math.max(w, h)) : 1;
    w = Math.round(w * k);
    h = Math.round(h * k);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.drawImage(i, 0, 0, w, h);
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
    return b && new Uint8Array(await b.arrayBuffer());
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(u);
  }
}
const questions: Record<string, (a: any) => Promise<any>> = {
  async 'html-pdf'(a) {
    const r = await native<{ path: string; title: string }>('html-pdf', a);
    return { bytes: await load(r.path), title: r.title };
  },
  picture: (a) => picture(a.bytes, a.mime),
  keep: ({ path, data }) => (data ? store(data, { kind: 'data', name: path }) : native('remove', { path })),
};
class Helper {
  private w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private open = new Map<number, { ok: (v: any) => void; no: (e: any) => void }>();
  private n = 0;
  private others = new Set<Worker>();
  dead = false;
  private awake!: () => void;
  /** The engine loads its WebAssembly first; anything sent before that would be lost. */
  private ready = new Promise<void>((ok) => (this.awake = ok));
  constructor() {
    this.w.onmessage = async ({ data: m }) => {
      if (m.type === 'ready') this.awake();
      else if (m.type === 'spawn') this.spawn(m.url, m.port);
      else if (m.type === 'event') emit(...(m.args as [string]));
      else if (m.type === 'ask') {
        const r = await questions[m.what](m.args).then(
          (value) => ({ ok: true, value }),
          (e) => ({ ok: false, code: e.code ?? 'internal', message: e.message }),
        );
        this.w.postMessage({ type: 'answer', id: m.id, ...r });
      } else if (m.type === 'done') this.take(m.id)?.ok(m.value);
      else if (m.type === 'error') {
        if (m.code === 'internal') console.warn(m.detail);
        this.take(m.id)?.no(new Fail(m.code, m.message));
      }
    };
    this.w.onerror = (e) => {
      console.warn('worker', e.message);
      this.stop(
        new Fail(
          'crash',
          'This file was too large or too damaged to finish. Try Repair PDF, or split it into smaller parts first.',
        ),
      );
    };
  }
  /** Starts a worker for the engine, see far-worker.ts. */
  private spawn(url: string, port: MessagePort) {
    if (this.dead) return;
    const w = new Worker(url);
    this.others.add(w);
    w.onmessage = ({ data }) => port.postMessage({ data });
    w.onerror = (e) => port.postMessage({ error: e.message || 'A part of the app did not start.' });
    port.onmessage = ({ data: m }) => {
      if (!('end' in m)) return w.postMessage(m.data);
      w.terminate();
      this.others.delete(w);
    };
  }
  private take(id: number) {
    const x = this.open.get(id);
    this.open.delete(id);
    return x;
  }
  call<T = any>(name: string, ...args: any[]): Promise<T> {
    const id = ++this.n;
    return new Promise((ok, no) => {
      this.open.set(id, { ok, no });
      this.ready.then(() => this.w.postMessage({ id, name, args }));
    });
  }
  stop(why: Error) {
    this.dead = true;
    this.w.terminate();
    for (const w of this.others) w.terminate();
    this.others.clear();
    for (const x of this.open.values()) x.no(why);
    this.open.clear();
  }
}
let desk: Helper | null = null;
/** Answers quick questions about open documents. Jobs get a worker of their own, so they can be stopped. */
const helper = () => (desk && !desk.dead ? desk : (desk = new Helper()));
const jobs = new Map<string, Helper>();

// ---- settings
type Recent = { path: string; name: string; at: number; page?: number };
let settings: any = {
  theme: 'system',
  saveMode: 'folder',
  saveFolder: 'Downloads/Paperloom',
  recents: [] as Recent[],
  signatures: [],
  workflows: [],
  toolOptions: {},
};
const shown = () => ({ ...settings, hasAiKey: false, hasSeal: !!settings.sealName });
let saving = 0;
function save(patch: any) {
  settings = { ...settings, ...patch };
  clearTimeout(saving);
  saving = window.setTimeout(
    () =>
      store(new TextEncoder().encode(JSON.stringify(settings)), {
        kind: 'data',
        name: '/data/settings.json',
      }),
    150,
  );
  return shown();
}
const night = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (settings.theme === 'system' ? night.matches : settings.theme === 'dark');
const applyTheme = () => {
  emit('theme', isDark());
  native('theme', { dark: isDark() });
};
night.addEventListener('change', applyTheme);

const stopped = () => new Fail('cancelled', 'Stopped.');
const temp = (f: { path: string; bytes: Uint8Array }) =>
  store(f.bytes, { kind: 'temp', name: baseName(f.path) }).then((s) => s.path);

const api: Record<string, (...a: any[]) => any> = {
  async ready() {
    const n = await native('ready');
    try {
      settings = { ...settings, ...JSON.parse(new TextDecoder().decode(await load('/data/settings.json'))) };
    } catch {
      /* first start */
    }
    native('theme', { dark: isDark() });
    return { files: n.files, dark: isDark(), settings: shown(), version: n.version, platform: 'android' };
  },
  pick: (o: { exts: string[]; multi?: boolean }) => native('pick', { exts: o.exts, multi: !!o.multi }),
  camera: () => native('camera'),
  engine: (op: string, args: any) => helper().call('engine', op, args),
  stat: (list: string[]) => Promise.all(list.map(async (path) => ({ path, ...(await stat(path)) }))),
  exists: (list: string[]) => Promise.all(list.map(async (p) => (await stat(p)).size >= 0)),
  read: (p: string) => load(p),
  async run(id: string, tool: string, files: any[], options: any) {
    const w = new Helper();
    jobs.set(id, w);
    try {
      const seal = tool === 'sign' && options.seal;
      const r = await w.call('job', id, tool, files, options, {
        sealPassword: seal ? await native<string>('secret-get', { name: 'seal' }) : undefined,
      });
      // finished files go to Downloads/Paperloom, where every other app can find them
      const saved = new Map<string, Stored>();
      for (const f of r.files) {
        const parts = f.path.split('/').slice(2);
        saved.set(
          f.path,
          await store(f.bytes, { kind: 'download', name: parts.pop(), folder: parts.join('/') }),
        );
      }
      return {
        outputs: r.outputs
          .filter((o: any) => saved.has(o.path))
          .map((o: any) => {
            const s = saved.get(o.path)!;
            return { ...o, path: s.path, name: baseName(s.path), place: s.place };
          }),
        errors: r.errors,
        data: r.data,
      };
    } finally {
      jobs.delete(id);
      w.stop(stopped());
    }
  },
  cancel(id: string) {
    jobs.get(id)?.stop(stopped());
  },
  reveal: (p: string) => native('share', { paths: [p] }),
  share: (paths: string[]) => native('share', { paths }),
  'open-external': (p: string) => native('view', { path: p }),
  'open-url': (url: string) => native('open-url', { url }),
  'save-as': async (p: string, name?: string) =>
    (await native<boolean>('save-as', { path: p, name: name ? baseName(name) : baseName(p) })) ? p : null,
  'save-text': (text: string, name: string, ext: string) =>
    store(new TextEncoder().encode(text), {
      kind: 'download',
      name: extOf(name) === ext ? name : `${name}.${ext}`,
    }).then((s) => s.path),
  prepare: async (p: string, password?: string) => temp(await helper().call('prepare', p, password)),
  photo: async (p: string) => temp(await helper().call('photo', p)),
  'temp-file': (name: string, bytes: Uint8Array) =>
    store(bytes, { kind: 'temp', name: baseName(name) }).then((s) => s.path),
  recent(p: string, page?: number) {
    const old = settings.recents.find((r: Recent) => r.path === p);
    const mine = { path: p, name: baseName(p), at: Date.now(), page: page ?? old?.page };
    return save({ recents: [mine, ...settings.recents.filter((r: Recent) => r.path !== p)].slice(0, 20) })
      .recents;
  },
  async 'recent-clear'(p?: string) {
    const gone = settings.recents.filter((r: Recent) => !p || r.path === p);
    await native('forget', { paths: gone.map((r: Recent) => r.path) });
    return save({ recents: p ? settings.recents.filter((r: Recent) => r.path !== p) : [] }).recents;
  },
  settings(patch: any) {
    const ok = ['theme', 'signatures', 'workflows', 'toolOptions'];
    save(Object.fromEntries(Object.entries(patch ?? {}).filter(([k]) => ok.includes(k))));
    if (patch?.theme) applyTheme();
    return shown();
  },
  async 'seal-create'(name: string, email: string) {
    const password = crypto.randomUUID();
    await helper().call('seal-create', name, email, password);
    await native('secret-set', { name: 'seal', value: password });
    return save({ sealName: name });
  },
  async 'seal-import'(p: string, password: string) {
    const sealName = await helper().call('seal-import', p, password);
    await native('secret-set', { name: 'seal', value: password });
    return save({ sealName });
  },
  'ocr-installed': () => helper().call('ocr-installed'),
  'ocr-install': (lang: string) => helper().call('ocr-install', lang),
  'mt-languages': () => helper().call('mt-languages'),
  async print(p: string, password?: string) {
    const path = password ? await api.prepare(p, password) : p;
    return native('print', { path, name: baseName(p) });
  },
  fullscreen: (on: boolean) => native('fullscreen', { on }),
  exit: () => native('exit'),
};

(window as any).paperloom = {
  async call(ch: string, ...a: any[]): Promise<Reply> {
    try {
      if (!api[ch]) throw new Fail('unknown', 'This is not available on Android.');
      return { ok: true, value: await api[ch](...a) };
    } catch (e: any) {
      return {
        ok: false,
        code: String(e?.code ?? 'internal'),
        message: e instanceof Fail ? e.message : 'Something went wrong. Please try again.',
      };
    }
  },
  on(ch: string, fn: (...a: any[]) => void) {
    if (!listeners.has(ch)) listeners.set(ch, new Set());
    listeners.get(ch)!.add(fn);
    return () => listeners.get(ch)!.delete(fn);
  },
  pathOf: () => '',
};
