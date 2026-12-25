import { BrowserWindow, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ToolError } from './engine.ts';

function hidden(partition: string, js: boolean, width = 1280, height = 1000) {
  const w = new BrowserWindow({
    show: false,
    width,
    height,
    webPreferences: {
      partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: js,
      backgroundThrottling: false,
      webSecurity: true,
    },
  });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.setAudioMuted(true);
  return w;
}

export type Sheet = { w: number; h: number; html: string };

/** Draw sheets of our own markup into a transparent PDF, one page each. */
export async function printSheets(sheets: Sheet[], output: string, tmp: string, script = ''): Promise<void> {
  const sizes = new Map<string, string>();
  const body = sheets
    .map((s) => {
      const k = `${s.w.toFixed(3)}x${s.h.toFixed(3)}`;
      if (!sizes.has(k)) sizes.set(k, `s${sizes.size}`);
      return `<section style="page:${sizes.get(k)};width:${s.w}pt;height:${s.h}pt">${s.html}</section>`;
    })
    .join('');
  const css = [...sizes]
    .map(([k, n]) => {
      const [w, h] = k.split('x');
      return `@page ${n}{size:${w}pt ${h}pt;margin:0}`;
    })
    .join('');
  const file = path.join(tmp, `sheets-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(
    file,
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>${css}@page{margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}/* strict containment: without it, anything past the page edge makes Chromium shrink every sheet */section{position:relative;overflow:hidden;contain:strict;break-after:page;break-inside:avoid;-webkit-print-color-adjust:exact;print-color-adjust:exact}section:last-child{break-after:auto}</style>${body}${script ? `<script>${script}</script>` : ''}`,
  );
  const w = hidden('paperloom-print', true);
  try {
    await w.loadFile(file);
    await w.webContents.executeJavaScript(
      'document.fonts.ready.then(()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))).then(()=>true)',
    );
    const pdf = await w.webContents.printToPDF({
      preferCSSPageSize: true,
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      generateTaggedPDF: false,
    });
    fs.writeFileSync(output, pdf);
  } finally {
    w.destroy();
    fs.rmSync(file, { force: true });
  }
}

export type WebOptions = {
  size: 'a4' | 'letter' | 'a3' | 'legal' | 'long';
  landscape: boolean;
  margin: number;
  width: number;
  background: boolean;
};
const PAGE = { a4: 'A4', letter: 'Letter', a3: 'A3', legal: 'Legal' } as const;

/** Save a web address or a local HTML file as PDF. */
export async function webToPdf(
  target: string,
  output: string,
  o: WebOptions,
  stage: (s: string) => void,
): Promise<{ title: string }> {
  const isFile = !/^https?:\/\//i.test(target);
  const ses = session.fromPartition('paperloom-web', { cache: false });
  ses.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  const w = hidden('paperloom-web', true, o.width, 1000);
  w.webContents.session.on('will-download', (e) => e.preventDefault());
  const timer = setTimeout(() => {
    if (!w.isDestroyed()) w.webContents.stop();
  }, 45000);
  try {
    stage('Opening the page');
    let failed = '';
    let status = 200;
    w.webContents.on('did-fail-load', (_e, code, desc, _u, main) => {
      if (main && code !== -3) failed = desc;
    });
    w.webContents.on('did-navigate', (_e, _u, code) => {
      status = code;
    });
    try {
      await w.loadURL(isFile ? pathToFileURL(target).href : target);
    } catch (e: any) {
      if (!/ERR_ABORTED/.test(String(e))) failed ||= String(e?.code ?? e);
    }
    if (failed)
      throw new ToolError(
        'web',
        /NAME_NOT_RESOLVED|INTERNET_DISCONNECTED/.test(failed)
          ? 'That address could not be found. Check the spelling and your internet connection.'
          : `The page could not be opened (${failed.replace(/^ERR_/, '').replace(/_/g, ' ').toLowerCase()}).`,
      );
    if (!isFile && status >= 400)
      throw new ToolError('web', `The site answered with an error (${status}), so there is no page to save.`);
    stage('Waiting for images');
    // scroll through once so lazy images load, then return to the top
    const height: number = await w.webContents.executeJavaScript(
      `(async()=>{const s=ms=>new Promise(r=>setTimeout(r,ms));const h=()=>Math.max(document.documentElement.scrollHeight,document.body?.scrollHeight||0);for(let y=0;y<Math.min(h(),30000);y+=800){scrollTo(0,y);await s(60)}scrollTo(0,0);await Promise.race([Promise.all([...document.images].filter(i=>!i.complete).map(i=>new Promise(r=>{i.onload=i.onerror=r}))),s(5000)]);await Promise.race([document.fonts.ready,s(2000)]);await s(300);return h()})()`,
    );
    stage('Creating the PDF');
    const margin = o.margin / 72;
    if (o.size === 'long') w.webContents.setZoomFactor(1);
    const pdf = await w.webContents.printToPDF({
      printBackground: o.background,
      landscape: o.size !== 'long' && o.landscape,
      margins: { top: margin, bottom: margin, left: margin, right: margin },
      ...(o.size === 'long'
        ? {
            pageSize: {
              width: o.width / 96 + margin * 2,
              height: Math.min(200, height / 96 + margin * 2 + 0.05),
            },
          }
        : { pageSize: PAGE[o.size] }),
    });
    fs.writeFileSync(output, pdf);
    return { title: w.webContents.getTitle() };
  } finally {
    clearTimeout(timer);
    if (!w.isDestroyed()) w.destroy();
  }
}

/** Decode formats the PDF engine cannot read (WebP, AVIF, SVG) with the browser. */
export async function rasterize(file: string, output: string): Promise<void> {
  const ext = path.extname(file).slice(1).toLowerCase();
  const mime = ext === 'svg' ? 'image/svg+xml' : `image/${ext}`;
  const w = hidden('paperloom-print', true);
  try {
    await w.loadURL('data:text/html,<meta charset=utf-8>');
    const url: string | null = await w.webContents.executeJavaScript(
      `(async()=>{const i=new Image();i.src=${JSON.stringify(`data:${mime};base64,${fs.readFileSync(file).toString('base64')}`)};try{await i.decode()}catch{return null}let W=i.naturalWidth||800,H=i.naturalHeight||600;${ext === 'svg' ? 'const k=Math.max(1,2000/Math.max(W,H));W=Math.round(W*k);H=Math.round(H*k);' : ''}const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,W,H);g.drawImage(i,0,0,W,H);return c.toDataURL('image/png')})()`,
    );
    if (!url) throw new ToolError('image', `“${path.basename(file)}” could not be read as an image.`);
    fs.writeFileSync(output, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  } finally {
    w.destroy();
  }
}

/** Hand page pictures to the system print dialog. */
export async function printImages(
  files: { path: string; w: number; h: number }[],
  tmp: string,
): Promise<{ ok: boolean; reason: string }> {
  const file = path.join(tmp, 'print.html');
  const land = files[0].w > files[0].h;
  fs.writeFileSync(
    file,
    `<!doctype html><meta charset="utf-8"><style>@page{margin:0;size:${files[0].w}pt ${files[0].h}pt}html,body{margin:0}div{width:100vw;height:100vh;break-after:page;display:flex;align-items:center;justify-content:center;overflow:hidden}div:last-child{break-after:auto}img{max-width:100%;max-height:100%}</style>${files.map((f) => `<div><img src="${pathToFileURL(f.path).href}"></div>`).join('')}`,
  );
  const w = hidden('paperloom-print', true);
  try {
    await w.loadFile(file);
    await w.webContents.executeJavaScript(
      'Promise.all([...document.images].map(i=>i.decode().catch(()=>{}))).then(()=>true)',
    );
    return await new Promise((ok) =>
      w.webContents.print(
        {
          silent: false,
          printBackground: true,
          landscape: land,
          margins: { marginType: 'none' },
          pageSize: {
            width: Math.round((Math.min(files[0].w, files[0].h) / 72) * 25400),
            height: Math.round((Math.max(files[0].w, files[0].h) / 72) * 25400),
          },
        },
        (done, reason) => ok({ ok: done, reason }),
      ),
    );
  } finally {
    w.destroy();
  }
}
