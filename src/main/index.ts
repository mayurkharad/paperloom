import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  protocol,
  shell,
  session,
  type MenuItemConstructorOptions,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Engine, ToolError } from './engine.ts';
import { runJob, cancelJob, tempRoot, tempDir, freeName } from './runner.ts';
import { stopOffice } from './office.ts';
import { printImages } from './chromium.ts';
import { startPhone, stopPhone } from './phone.ts';
import { settings, saveSettings, publicSettings, addRecent, lock, unlock } from './store.ts';
import { installedOcr, installOcr, mtLanguages } from './languages.ts';
import { askClaude, stopAi } from './ai.ts';
import { extOf } from '../shared/tools.ts';
import { Readable } from 'node:stream';

const mac = process.platform === 'darwin';
let win: BrowserWindow | null = null;
let ui = new Engine();
const waiting: string[] = [];
let listening = false;

/** Paths the window may read: only ones the person picked, dropped, opened or created here. */
const granted = new Set<string>();
const key = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
const grant = (p: string) => {
  granted.add(key(p));
  return p;
};
const need = (p: string) => {
  if (typeof p !== 'string' || !(granted.has(key(p)) || key(p).startsWith(key(tempRoot()))))
    throw new ToolError('denied', 'This file has not been opened in Paperloom.');
  return p;
};

const fromArgs = (argv: string[]) =>
  argv
    .slice(1)
    .filter((a) => !a.startsWith('-') && /\.pdf$/i.test(a) && fs.existsSync(a))
    .map((a) => path.resolve(a));
function openInWindow(paths: string[]) {
  paths.forEach(grant);
  if (listening && win) win.webContents.send('open-files', paths);
  else waiting.push(...paths);
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  } else if (app.isReady()) createWindow();
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'paperloom',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true },
  },
]);
const MIME: Record<string, string> = {
  html: 'text/html',
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  wasm: 'application/wasm',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  woff2: 'font/woff2',
  pdf: 'application/pdf',
  json: 'application/json',
};
/** The window's own pages, plus the files the person opened. Big PDFs are read in slices, never all at once. */
async function serve(req: Request): Promise<Response> {
  const u = new URL(req.url);
  try {
    let file: string;
    if (u.pathname.startsWith('/~file/'))
      file = need(Buffer.from(u.pathname.split('/')[2], 'base64url').toString('utf8'));
    else {
      const root = path.join(import.meta.dirname, '../renderer');
      file = path.join(root, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
      if (!file.startsWith(root + path.sep)) return new Response(null, { status: 403 });
    }
    const { size } = await fs.promises.stat(file);
    const headers: Record<string, string> = {
      'content-type': MIME[extOf(file)] ?? 'application/octet-stream',
      'accept-ranges': 'bytes',
      'cache-control': u.pathname.startsWith('/~file/') ? 'no-store' : 'no-cache',
    };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');
    let a = 0,
      b = size - 1;
    if (m && (m[1] || m[2])) {
      if (m[1]) {
        a = +m[1];
        if (m[2]) b = Math.min(b, +m[2]);
      } else a = Math.max(0, size - +m[2]);
      if (a > b) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
      headers['content-range'] = `bytes ${a}-${b}/${size}`;
    }
    headers['content-length'] = String(size ? b - a + 1 : 0);
    return new Response(
      size ? (Readable.toWeb(fs.createReadStream(file, { start: a, end: b })) as any) : null,
      { status: headers['content-range'] ? 206 : 200, headers },
    );
  } catch (e: any) {
    return new Response(null, { status: e?.code === 'denied' ? 403 : 404 });
  }
}

if (process.env.PAPERLOOM_USERDATA) app.setPath('userData', process.env.PAPERLOOM_USERDATA);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv, cwd) => {
    const list = argv
      .slice(1)
      .filter((a) => /\.pdf$/i.test(a))
      .map((a) => path.resolve(cwd, a))
      .filter((a) => fs.existsSync(a));
    if (list.length) openInWindow(list);
    else if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    } else createWindow();
  });
  app.on('open-file', (e, p) => {
    e.preventDefault();
    openInWindow([p]);
  });
  app.whenReady().then(ready);
}

function overlayColors() {
  const dark = nativeTheme.shouldUseDarkColors;
  return { color: dark ? '#0d1311' : '#e3eae7', symbolColor: dark ? '#c9d6d1' : '#2a3a34', height: 43 };
}

function createWindow() {
  const b = settings().window;
  win = new BrowserWindow({
    width: b?.width ?? 1280,
    height: b?.height ?? 840,
    x: b?.x,
    y: b?.y,
    minWidth: 880,
    minHeight: 600,
    show: false,
    title: 'Paperloom',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0d1311' : '#e3eae7',
    titleBarStyle: mac ? 'hiddenInset' : 'hidden',
    ...(mac ? { trafficLightPosition: { x: 14, y: 14 } } : { titleBarOverlay: overlayColors() }),
    icon: app.isPackaged ? undefined : path.join(app.getAppPath(), 'build/icon.png'),
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  if (b?.max) win.maximize();
  listening = false;
  win.once('ready-to-show', () => {
    if (!process.env.PAPERLOOM_HIDDEN) win?.show();
  });
  win.on('close', () => {
    if (!win) return;
    const r = win.getNormalBounds();
    saveSettings({ window: { ...r, max: win.isMaximized() } });
  });
  win.on('closed', () => {
    win = null;
    listening = false;
    stopPhone();
    if (!mac) app.quit();
  });
  win.on('enter-full-screen', () => win?.webContents.send('fullscreen', true));
  win.on('leave-full-screen', () => win?.webContents.send('fullscreen', false));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win?.webContents.getURL()) {
      e.preventDefault();
      if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    }
  });
  win.loadURL('paperloom://app/');
}

function menu() {
  const send = (cmd: string) => () => win?.webContents.send('command', cmd);
  const t: MenuItemConstructorOptions[] = [
    ...(mac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Open PDF…', accelerator: 'CmdOrCtrl+O', click: send('open') },
        { label: 'New tab', accelerator: 'CmdOrCtrl+T', click: send('home') },
        { type: 'separator' },
        { label: 'Save a copy…', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: 'Print…', accelerator: 'CmdOrCtrl+P', click: send('print') },
        { type: 'separator' },
        { label: 'Close tab', accelerator: 'CmdOrCtrl+W', click: send('close-tab') },
        ...(mac ? [] : [{ role: 'quit' as const, label: 'Exit' }]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: send('undo') },
        { label: 'Redo', accelerator: mac ? 'Shift+Cmd+Z' : 'Ctrl+Y', click: send('redo') },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Find…', accelerator: 'CmdOrCtrl+F', click: send('find') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Zoom in', accelerator: 'CmdOrCtrl+=', click: send('zoom-in') },
        { label: 'Zoom out', accelerator: 'CmdOrCtrl+-', click: send('zoom-out') },
        { label: 'Fit width', accelerator: 'CmdOrCtrl+0', click: send('fit') },
        { type: 'separator' },
        { label: 'Next tab', accelerator: 'Ctrl+Tab', click: send('next-tab') },
        { label: 'Previous tab', accelerator: 'Ctrl+Shift+Tab', click: send('prev-tab') },
        { role: 'togglefullscreen', accelerator: mac ? undefined : 'F11' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }]),
      ],
    },
    ...(mac ? [{ role: 'windowMenu' as const }] : []),
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

const UI_OPS = new Set([
  'info',
  'renderPage',
  'findText',
  'editableText',
  'readFields',
  'detectFields',
  'scannedPages',
  'verify',
]);
const handle = (ch: string, fn: (...a: any[]) => any) =>
  ipcMain.handle(ch, async (_e, ...a) => {
    try {
      return { ok: true, value: await fn(...a) };
    } catch (e: any) {
      if (process.env.PAPERLOOM_DEBUG) console.error(ch, e);
      return {
        ok: false,
        code: String(e?.code ?? 'internal'),
        message: e instanceof ToolError ? e.message : 'Something went wrong. Please try again.',
      };
    }
  });

async function ready() {
  nativeTheme.themeSource = settings().theme;
  protocol.handle('paperloom', serve);
  // clear leftovers from earlier runs
  try {
    for (const d of fs.readdirSync(tempRoot())) {
      const p = path.join(tempRoot(), d);
      if (Date.now() - fs.statSync(p).mtimeMs > 864e5) fs.rmSync(p, { recursive: true, force: true });
    }
  } catch {
    /* nothing to clear */
  }
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) =>
    cb(
      wc === win?.webContents &&
        ['media', 'local-fonts', 'clipboard-sanitized-write', 'fullscreen'].includes(perm),
    ),
  );
  session.defaultSession.setPermissionCheckHandler((_wc, perm) =>
    ['media', 'local-fonts', 'clipboard-sanitized-write', 'fullscreen'].includes(perm as string),
  );
  nativeTheme.on('updated', () => {
    if (!mac) win?.setTitleBarOverlay(overlayColors());
    win?.webContents.send('theme', nativeTheme.shouldUseDarkColors);
  });
  settings().recents.forEach((r) => grant(r.path));

  ipcMain.on('grant', (_e, p) => {
    if (typeof p === 'string') grant(p);
  });
  handle('ready', () => {
    listening = true;
    return {
      files: waiting.splice(0),
      dark: nativeTheme.shouldUseDarkColors,
      settings: publicSettings(),
      version: app.getVersion(),
      platform: process.platform,
    };
  });
  handle('pick', async (o: { exts: string[]; multi?: boolean; title?: string; name?: string }) => {
    const r = await dialog.showOpenDialog(win!, {
      title: o.title,
      properties: ['openFile', ...(o.multi ? ['multiSelections' as const] : [])],
      filters: [{ name: o.name ?? 'Files', extensions: o.exts }],
    });
    return r.canceled ? [] : r.filePaths.map(grant);
  });
  handle('pick-folder', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('engine', async (op: string, args: any) => {
    if (!UI_OPS.has(op)) throw new ToolError('denied', 'Not allowed.');
    need(args.path);
    try {
      return await ui.call(op, args);
    } catch (e: any) {
      if (e.code === 'crash') ui = new Engine();
      throw e;
    }
  });
  handle('stat', async (list: string[]) =>
    Promise.all(
      list.map(async (p) => {
        need(p);
        try {
          const s = await fs.promises.stat(p);
          return { path: p, size: s.size, at: s.mtimeMs };
        } catch {
          return { path: p, size: -1, at: 0 };
        }
      }),
    ),
  );
  handle('read', async (p: string) => {
    need(p);
    if (!fs.existsSync(p)) throw new ToolError('missing', 'This file was moved or deleted.');
    return new Uint8Array(await fs.promises.readFile(p));
  });
  handle('run', async (id: string, tool: string, files: any[], options: any, dest?: string) => {
    files.forEach((f) => need(f.path));
    const r = await runJob(id, tool, files, options, (p) => win?.webContents.send('progress', id, p), dest);
    r.outputs.forEach((o) => grant(o.path));
    return r;
  });
  handle('cancel', (id: string) => cancelJob(id));
  handle('reveal', (p: string) => {
    need(p);
    shell.showItemInFolder(p);
  });
  handle('open-external', async (p: string) => {
    need(p);
    if (/\.(exe|bat|cmd|com|msi|ps1|vbs|js|scr|lnk|sh|app|command)$/i.test(p))
      throw new ToolError('denied', 'Not allowed.');
    const e = await shell.openPath(p);
    if (e) throw new ToolError('open', 'No program is set up to open this kind of file.');
  });
  handle('open-url', (u: string) => {
    if (/^https:\/\//.test(u)) shell.openExternal(u);
  });
  handle('save-as', async (p: string, name?: string) => {
    need(p);
    const ext = extOf(p);
    const r = await dialog.showSaveDialog(win!, {
      defaultPath: name ?? path.basename(p),
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (r.canceled || !r.filePath) return null;
    if (key(r.filePath) !== key(p)) await fs.promises.copyFile(p, r.filePath);
    return grant(r.filePath);
  });
  handle('save-text', async (text: string, name: string, ext: string) => {
    const r = await dialog.showSaveDialog(win!, {
      defaultPath: name,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (r.canceled || !r.filePath) return null;
    await fs.promises.writeFile(r.filePath, text, 'utf8');
    return grant(r.filePath);
  });
  // locked files are opened once with their password; the unlocked working copy stays in the private temp folder
  handle('prepare', async (p: string, password?: string) => {
    need(p);
    const r = await ui.call('normalize', {
      path: p,
      password,
      output: path.join(tempDir('open'), path.basename(p)),
    });
    return grant(r.path);
  });
  handle('photo', async (p: string) => {
    need(p);
    const dir = tempDir('photo'),
      pdf = path.join(dir, 'p.pdf');
    await ui.call('imagesToPdf', {
      inputs: [{ path: p }],
      output: pdf,
      size: 'fit',
      orientation: 'auto',
      margin: 0,
    });
    const l = await ui.call<string[]>('extractImages', {
      path: pdf,
      outputPrefix: path.join(dir, 'i-'),
      format: 'jpg',
    });
    if (!l.length) throw new ToolError('image', 'That picture could not be read.');
    return grant(l[0]);
  });
  handle('temp-file', async (name: string, bytes: Uint8Array) => {
    const p = freeName(tempDir('in'), path.basename(name).replace(/[^\w. ()-]/g, '_'));
    await fs.promises.writeFile(p, bytes);
    return grant(p);
  });
  handle('recent', (p: string, page?: number) => {
    need(p);
    addRecent(p, page);
    return publicSettings().recents;
  });
  handle('recent-clear', (p?: string) => {
    saveSettings({ recents: p ? settings().recents.filter((r) => r.path !== p) : [] });
    return publicSettings().recents;
  });
  handle('exists', (list: string[]) => list.map((p) => fs.existsSync(p)));
  handle('settings', (patch: any) => {
    const ok = ['theme', 'saveMode', 'saveFolder', 'signatures', 'workflows', 'toolOptions'];
    const clean = Object.fromEntries(Object.entries(patch ?? {}).filter(([k]) => ok.includes(k)));
    if (typeof patch?.aiKey === 'string')
      (clean as any).aiKey = patch.aiKey ? lock(patch.aiKey.trim()) : undefined;
    saveSettings(clean as any);
    if ((clean as any).theme) nativeTheme.themeSource = (clean as any).theme;
    return publicSettings();
  });
  handle('seal-create', async (name: string, email: string) => {
    const password = crypto.randomUUID();
    await ui.call('makeIdentity', {
      name,
      email,
      password,
      output: path.join(app.getPath('userData'), 'identity.p12'),
    });
    saveSettings({ sealPassword: lock(password), sealName: name });
    return publicSettings();
  });
  handle('seal-import', async (p: string, password: string) => {
    need(p);
    const probe = path.join(tempDir('seal'), 'x.pdf');
    const blank = path.join(path.dirname(probe), 'b.pdf');
    await ui.call('organize', { inputs: [], slots: [{ blank: { w: 200, h: 200 } }], output: blank });
    const r = await ui.call('sign', { path: blank, output: probe, identity: p, password });
    fs.copyFileSync(p, path.join(app.getPath('userData'), 'identity.p12'));
    saveSettings({ sealPassword: lock(password), sealName: r.name });
    return publicSettings();
  });
  handle('ocr-installed', () => installedOcr());
  handle('ocr-install', (lang: string) =>
    installOcr(lang, (d, t) => win?.webContents.send('download', lang, d, t)),
  );
  handle('mt-languages', () => mtLanguages());
  handle('phone-start', async () => {
    const r = await startPhone((p) => win?.webContents.send('phone-photo', grant(p)));
    if (!r) throw new ToolError('network', 'Connect this computer to Wi-Fi first, then try again.');
    return r;
  });
  handle('phone-stop', () => stopPhone());
  handle('print', async (p: string, password?: string) => {
    need(p);
    const dir = tempDir('print'),
      e = new Engine();
    try {
      const src = (await e.call('normalize', { path: p, password, output: path.join(dir, 'n.pdf') })).path;
      const info = await e.call('info', { path: src });
      if (info.pages > 400)
        throw new ToolError(
          'print',
          'This document is too long to print in one go. Split it into parts of 400 pages or fewer.',
        );
      const files: string[] = await e.call('pdfToImages', {
        path: src,
        outputPrefix: path.join(dir, 'p'),
        format: 'jpg',
        dpi: info.pages > 80 ? 150 : 220,
        quality: 90,
      });
      const r = await printImages(
        files.map((f, i) => ({ path: f, w: info.sizes[i].w, h: info.sizes[i].h })),
        dir,
      );
      if (!r.ok && !/cancel/i.test(r.reason))
        throw new ToolError('print', 'Printing did not start. Check that a printer is set up.');
      return r.ok;
    } finally {
      e.stop();
      fs.rm(dir, { recursive: true, force: true }, () => {});
    }
  });
  handle('default-app', () =>
    shell.openExternal(
      process.platform === 'win32'
        ? 'ms-settings:defaultapps?registeredAppUser=Paperloom'
        : 'https://support.apple.com/guide/mac-help/mh35597/mac',
    ),
  );
  handle('ask-ai', async (id: string, args: any) => {
    need(args.path);
    const text = await ui.call<string[]>('text', { path: args.path });
    return askClaude(id, unlock(settings().aiKey), text, args.kind, args.question, (t) =>
      win?.webContents.send('ai-text', id, t),
    );
  });
  handle('stop-ai', (id: string) => stopAi(id));
  handle('fullscreen', (on: boolean) => win?.setFullScreen(on));

  menu();
  waiting.push(...fromArgs(process.argv.slice(app.isPackaged ? 0 : 1)).map(grant));
  createWindow();
  app.on('activate', () => {
    if (!win) createWindow();
  });
}
// hidden helper windows come and go; only closing the main window ends the app
app.on('window-all-closed', () => {});
app.on('will-quit', () => {
  stopOffice();
  stopPhone();
  ui.stop();
});
