/**
 * Stands in for the Android side, so the phone version can be tested in a desktop browser.
 * It answers the same messages and addresses as android/app/src/main/kotlin/Bridge.kt and Files.kt.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';

const WEB = path.resolve('out/mobile');
const TYPES: Record<string, string> = {
  html: 'text/html',
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  wasm: 'application/wasm',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  pdf: 'application/pdf',
  woff2: 'font/woff2',
};
const HOSTS = [
  'cdn.jsdelivr.net',
  'firefox.settings.services.mozilla.com',
  'firefox-settings-attachments.cdn.mozilla.net',
];

export class Phone {
  /** What the next "choose files" returns. */
  picks: string[] = [];
  /** Everything the app asked Android to do. */
  log: { op: string; args: any }[] = [];
  page!: Page;
  private docs = new Map<string, string>();
  private secrets = new Map<string, string>();
  private writing: { args: any; parts: Buffer[] } | null = null;
  private server!: http.Server;
  private browser!: Browser;
  private context!: BrowserContext;
  readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
  }

  doc(file: string) {
    const key = `d${this.docs.size + 1}`;
    this.docs.set(key, file);
    return `/docs/${key}/${path.basename(file)}`;
  }
  real(p: string) {
    if (p.startsWith('/data/')) return path.join(this.dir, 'data', p.slice(6));
    return this.docs.get(p.split('/')[2]) ?? '';
  }
  private stat(p: string) {
    const f = this.real(p);
    if (!f || !fs.existsSync(f)) return { size: -1, at: 0 };
    const s = fs.statSync(f);
    return { size: s.isDirectory() ? 0 : s.size, at: s.mtimeMs, dir: s.isDirectory() };
  }

  private async native(op: string, a: any): Promise<any> {
    this.log.push({ op, args: a });
    switch (op) {
      case 'ready':
        return { files: [], version: 'test' };
      case 'pick':
        return this.picks.splice(0).map((f) => this.doc(f));
      case 'store-begin':
        this.writing = { args: a, parts: [] };
        return null;
      case 'store-wait':
        return null;
      case 'store-end': {
        const { args, parts } = this.writing!;
        const data = Buffer.concat(parts);
        if (data.length !== args.size) throw new Error('size');
        const file =
          args.kind === 'data'
            ? this.real(args.name)
            : path.join(this.dir, args.kind === 'temp' ? 'temp' : 'saved', args.folder ?? '', args.name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, data);
        return {
          path: args.kind === 'data' ? args.name : this.doc(file),
          size: data.length,
          place: path.posix.join('Downloads/Paperloom', args.folder ?? ''),
        };
      }
      case 'remove':
        fs.rmSync(this.real(a.path), { recursive: true, force: true });
        return null;
      case 'secret-set':
        this.secrets.set(a.name, a.value);
        return null;
      case 'secret-get':
        return this.secrets.get(a.name) ?? '';
      case 'save-as':
        return true;
      case 'html-pdf':
        return this.htmlPdf(a);
      default:
        return null;
    }
  }
  private async htmlPdf(a: any) {
    const page = await this.context.newPage();
    try {
      if (a.html) await page.setContent(a.html, { waitUntil: 'load' });
      else await page.goto(a.url, { waitUntil: 'load' });
      const h = a.long
        ? await page.evaluate(() => document.documentElement.scrollHeight + 1)
        : `${a.h / 72}in`;
      const bytes = await page.pdf({
        width: a.long ? a.width : `${a.w / 72}in`,
        height: h,
        printBackground: !a.plain,
        margin: Object.fromEntries(
          ['top', 'left', 'right', 'bottom'].map((s) => [s, `${(a.margin ?? 0) / 72}in`]),
        ),
      });
      const f = path.join(this.dir, 'temp', `print-${this.docs.size}.pdf`);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, bytes);
      return { path: this.doc(f), title: await page.title() };
    } finally {
      await page.close();
    }
  }

  private async answer(q: http.IncomingMessage, r: http.ServerResponse) {
    const u = new URL(q.url!, 'http://x');
    const [, kind, code] = u.pathname.split('/');
    const json = (v: any) => {
      r.setHeader('content-type', 'application/json');
      r.end(JSON.stringify(v));
    };
    const target = Buffer.from(code ?? '', 'base64url').toString();
    if (kind === '~stat') return json(this.stat(target));
    if (kind === '~list') {
      const f = this.real(target);
      return json(f && fs.existsSync(f) ? fs.readdirSync(f) : []);
    }
    if (kind === '~dir') {
      const f = path.join(this.real(target), path.basename(u.pathname));
      return void (fs.existsSync(f) ? r.end(fs.readFileSync(f)) : r.writeHead(404).end());
    }
    if (kind === '~net') {
      if (!HOSTS.includes(new URL(target).hostname) || !target.startsWith('https:'))
        return void r.writeHead(403).end();
      const got = await fetch(target);
      return void r.writeHead(got.status).end(Buffer.from(await got.arrayBuffer()));
    }
    if (kind === '~bridge') {
      const parts: Buffer[] = [];
      for await (const c of q) parts.push(c);
      const body = Buffer.concat(parts);
      if (q.headers['content-type'] === 'application/octet-stream') {
        this.writing!.parts.push(body);
        return void r.end();
      }
      const m = JSON.parse(body.toString());
      try {
        return json({ id: m.id, ok: true, value: (await this.native(m.op, m.args)) ?? null });
      } catch (e: any) {
        return json({ id: m.id, ok: false, code: e.code ?? 'internal', message: e.message });
      }
    }
    const file =
      kind === '~file' ? this.real(target) : path.join(WEB, u.pathname === '/' ? 'index.html' : u.pathname);
    if (!file || !fs.existsSync(file)) return void r.writeHead(404).end();
    const size = fs.statSync(file).size;
    if (q.headers.range) return void r.writeHead(400).end(); // the app never sends this, see host.ts
    const m = /^(\d+)-(\d*)$/.exec(u.searchParams.get('r') ?? '');
    const from = m ? +m[1] : 0,
      to = m?.[2] ? Math.min(+m[2], size - 1) : size - 1;
    r.writeHead(m ? 206 : 200, {
      'content-type': TYPES[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream',
      'accept-ranges': 'bytes',
      'content-length': Math.max(0, to - from + 1),
      ...(m && { 'content-range': `bytes ${from}-${to}/${size}` }),
    });
    if (!size) return void r.end();
    fs.createReadStream(file, { start: from, end: to }).pipe(r);
  }

  async start(size = { width: 412, height: 860 }, dark = false, sharp = 2) {
    this.server = http.createServer((q, r) => void this.answer(q, r).catch(() => r.destroy()));
    await new Promise<void>((ok) => this.server.listen(0, '127.0.0.1', ok));
    const { port } = this.server.address() as any;
    this.browser = await chromium
      .launch({ channel: 'chrome' })
      .catch(() => chromium.launch({ channel: 'msedge' }));
    this.context = await this.browser.newContext({
      viewport: size,
      deviceScaleFactor: sharp,
      hasTouch: true,
      isMobile: true,
      colorScheme: dark ? 'dark' : 'light',
    });
    this.page = await this.context.newPage();
    this.page.setDefaultTimeout(20_000);
    await this.page.addInitScript(() => {
      let line: Promise<any> = Promise.resolve();
      const port: any = {
        onmessage: null,
        postMessage(m: any) {
          const text = typeof m === 'string';
          line = line
            .then(() =>
              fetch('/~bridge', {
                method: 'POST',
                body: m,
                headers: { 'content-type': text ? 'application/json' : 'application/octet-stream' },
              }),
            )
            .then((r) => r.text())
            .then((data) => text && port.onmessage?.({ data }));
        },
      };
      (window as any).PaperloomNative = port;
    });
    await this.page.goto(`http://127.0.0.1:${port}/`);
    return this.page;
  }
  /** Fingers on the glass: each step gives where every finger is. */
  async touch(steps: [number, number][][]) {
    const cdp = await this.context.newCDPSession(this.page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at: [number, number][]) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
    await send('touchStart', steps[0]);
    // At a person's speed. A jump within a millisecond counts as a throw, and Chrome then drops the next tap.
    for (let i = 1; i < steps.length; i++)
      for (let k = 1; k <= 6; k++) {
        await this.page.waitForTimeout(16);
        const part = (from: number, to: number) => from + ((to - from) * k) / 6;
        await send(
          'touchMove',
          steps[i].map(([x, y], n) => {
            const [fx, fy] = steps[i - 1][n] ?? [x, y];
            return [part(fx, x), part(fy, y)];
          }),
        );
      }
    await send('touchEnd', []);
    await cdp.detach();
  }
  /** Press Android's back button. */
  back() {
    return this.page.evaluate(() =>
      (window as any).PaperloomNative.onmessage({ data: JSON.stringify({ event: 'back' }) }),
    );
  }
  async stop() {
    await this.browser?.close();
    this.server?.close();
  }
}
