import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Engine, ToolError, type OnProgress } from './engine.ts';
import { officeToPdf, stopOffice } from './office.ts';
import { printSheets, webToPdf, rasterize, type Sheet } from './chromium.ts';
import { settings, unlock } from './store.ts';
import { ocrDir, ensureEnglish, mtPacks } from './languages.ts';
import { elHtml, esc, fontStack, isMark, numberHtml, watermarkHtml, type El } from '../shared/overlay.ts';
import { extOf, stem, baseName, WORD, SLIDES, SHEETS, IMAGES } from '../shared/tools.ts';

export type InFile = { path: string; password?: string; rotate?: number };
export type OutFile = {
  path: string;
  name: string;
  size: number;
  from?: string;
  note?: string;
  folder?: boolean;
};
export type Result = {
  outputs: OutFile[];
  /** `detail` is the technical reason, for tests and bug hunting. It is never shown. */
  errors: { name: string; code: string; message: string; detail?: string }[];
  data?: any;
};
type Draft = { file: string; name: string; from?: string; note?: string; group?: string };

export type Job = {
  id: string;
  dir: string;
  engine: Engine;
  progress: (v: { value: number; label: string }) => void;
  cancelled: boolean;
};
const jobs = new Map<string, Job>();
export function cancelJob(id: string) {
  const j = jobs.get(id);
  if (!j) return;
  j.cancelled = true;
  j.engine.stop();
  stopOffice(id);
}
export const tempRoot = () => {
  const d = path.join(app.getPath('temp'), 'paperloom-work');
  fs.mkdirSync(d, { recursive: true });
  return d;
};
export function tempDir(prefix = 'job') {
  return fs.mkdtempSync(path.join(tempRoot(), `${prefix}-`));
}

const cleanName = (n: string) =>
  n
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/[. ]+$/, '')
    .slice(0, 140) || 'Document';
export function freeName(dir: string, name: string, folder = false): string {
  const ext = folder ? '' : path.extname(name),
    base = name.slice(0, name.length - ext.length);
  let p = path.join(dir, name);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}
function targetDir(source?: string): string {
  const s = settings();
  let dir = s.saveMode === 'folder' || !source ? s.saveFolder : path.dirname(source);
  try {
    if (dir.startsWith(tempRoot())) throw new Error('temp');
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.paperloom-${process.pid}`);
    fs.writeFileSync(probe, '');
    fs.rmSync(probe);
  } catch {
    dir = s.saveFolder;
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/** Move finished files to where the person expects them, never overwriting anything. */
function deliver(drafts: Draft[], dest?: string): OutFile[] {
  const out: OutFile[] = [];
  const groups = new Map<string, string>();
  for (const d of drafts) {
    const base = dest ?? targetDir(d.from);
    let dir = base;
    if (d.group) {
      const k = `${base}|${d.group}|${d.from ?? ''}`;
      if (!groups.has(k)) {
        const g = freeName(base, cleanName(d.group), true);
        fs.mkdirSync(g, { recursive: true });
        groups.set(k, g);
      }
      dir = groups.get(k)!;
    }
    const isDir = fs.statSync(d.file).isDirectory();
    const to = freeName(
      dir,
      isDir ? cleanName(d.name) : cleanName(stem(d.name)) + path.extname(d.name),
      isDir,
    );
    fs.cpSync(d.file, to, { recursive: true });
    fs.rmSync(d.file, { recursive: true, force: true });
    if (!isDir || !d.note)
      out.push({
        path: to,
        name: path.basename(to),
        size: isDir ? 0 : fs.statSync(to).size,
        from: d.from,
        note: d.note,
        folder: isDir,
      });
  }
  return out;
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const mb = (n: number) =>
  n >= 1048576
    ? `${(n / 1048576).toFixed(n >= 10485760 ? 0 : 1)} MB`
    : `${Math.max(1, Math.round(n / 1024))} KB`;
export { mb };

type Ctx = {
  job: Job;
  tmp: (ext?: string) => string;
  prep: (f: InFile) => Promise<string>;
  step: OnProgress;
  label: (s: string) => void;
  single: boolean;
};
type Handler = (files: InFile[], o: any, c: Ctx) => Promise<{ drafts: Draft[]; data?: any }>;

/** Tools that treat every file on its own. A failure in one file does not stop the rest. */
const each =
  (
    suffix: string | ((o: any) => string),
    ext: string,
    fn: (src: string, out: string, o: any, c: Ctx, f: InFile) => Promise<string | void>,
  ): Handler =>
  async (files, o, c) => {
    const f = files[0];
    const src = await c.prep(f);
    const out = c.tmp(ext);
    const note = (await fn(src, out, o, c, f)) || undefined;
    return {
      drafts: [
        {
          file: out,
          name: `${stem(f.path)}${typeof suffix === 'string' ? suffix : suffix(o)}.${ext}`,
          from: f.path,
          note,
        },
      ],
    };
  };

/** Scans have no text layer, so read them first when the output needs text. */
async function readable(src: string, o: any, c: Ctx): Promise<string> {
  if (o.ocr === false) return src;
  const { scanned } = await c.job.engine.call('scannedPages', { path: src });
  if (!scanned.length) return src;
  ensureEnglish();
  const out = c.tmp('pdf');
  await c.job.engine.call(
    'ocr',
    { path: src, output: out, pages: scanned, langs: o.langs?.length ? o.langs : ['eng'], langDir: ocrDir() },
    c.step,
  );
  return out;
}
async function sheetsFor(
  c: Ctx,
  src: string,
  make: (i: number, w: number, h: number, n: number) => string,
  script = '',
): Promise<{ overlayPath: string | null; map: { page: number; from: number }[] }> {
  const info = await c.job.engine.call('info', { path: src });
  const sheets: Sheet[] = [],
    map: { page: number; from: number }[] = [];
  info.sizes.forEach((s: any, i: number) => {
    const html = make(i, s.w, s.h, info.pages);
    if (html) {
      map.push({ page: i, from: sheets.length });
      sheets.push({ w: s.w, h: s.h, html });
    }
  });
  if (!sheets.length) return { overlayPath: null, map };
  const overlayPath = c.tmp('pdf');
  await printSheets(sheets, overlayPath, c.job.dir, script);
  return { overlayPath, map };
}
async function applyElements(
  c: Ctx,
  src: string,
  out: string,
  els: El[],
  rects: Record<number, number[][]> = {},
) {
  const by = new Map<number, El[]>();
  const erase: Record<number, number[][]> = { ...rects };
  for (const e of els) {
    by.set(e.page, [...(by.get(e.page) ?? []), e]);
    if (e.type === 'text' && e.replaces) (erase[e.page] ??= []).push(e.replaces.rect);
  }
  const draw = (marks: boolean) =>
    sheetsFor(c, src, (i) =>
      (by.get(i) ?? [])
        .filter((e) => isMark(e) === marks && !(e.type === 'text' && !e.text.trim()))
        .map(elHtml)
        .join(''),
    );
  await c.job.engine.call(
    'overlay',
    { path: src, marks: await draw(true), ...(await draw(false)), erase, output: out },
    c.step,
  );
}

/** Form answers in Hindi, Arabic, Chinese and so on are drawn by Chromium, which has the right fonts and shaping. */
async function formLooks(c: Ctx, src: string, values: { page: number; index: number; value?: string }[]) {
  const odd = values.filter((v) => v.value && /[^\x20-\x7e\xa0-\xff\s–—‘’“”•…€™]/.test(v.value));
  if (!odd.length) return undefined;
  const fields: any[] = await c.job.engine.call('readFields', { path: src });
  const sheets: Sheet[] = [],
    map: { page: number; index: number; from: number }[] = [];
  for (const v of odd) {
    const f = fields.find((x) => x.page === v.page && x.index === v.index);
    if (!f || !['text', 'multiline', 'dropdown'].includes(f.type)) continue;
    const w = f.rect[2] - f.rect[0],
      h = f.rect[3] - f.rect[1],
      many = f.type === 'multiline';
    map.push({ page: v.page, index: v.index, from: sheets.length });
    sheets.push({
      w,
      h,
      html: `<div style="position:absolute;inset:0;padding:${many ? '3pt' : '0 3pt'};box-sizing:border-box;overflow:hidden;background:#fff;color:#111;font:${many ? 11 : Math.max(6, Math.min(12, h * 0.6))}pt/${many ? 1.25 : `${h / Math.max(6, Math.min(12, h * 0.6))}`} Arial,'Nirmala UI',sans-serif;white-space:${many ? 'pre-wrap' : 'pre'}">${esc(v.value!)}</div>`,
    });
  }
  if (!sheets.length) return undefined;
  const overlayPath = c.tmp('pdf');
  await printSheets(sheets, overlayPath, c.job.dir);
  return { overlayPath, map };
}

const H: Record<string, Handler> = {
  async merge(files, o, c) {
    if (files.length < 2) throw new ToolError('few', 'Add at least two PDFs to merge.');
    const inputs: any[] = [];
    for (const f of files) inputs.push({ path: await c.prep(f), rotate: f.rotate, title: stem(f.path) });
    const out = c.tmp('pdf');
    await c.job.engine.call('merge', { inputs, output: out, bookmarks: o.bookmarks !== false }, c.step);
    return {
      drafts: [
        {
          file: out,
          name: `${cleanName(o.name || `${stem(files[0].path)}-merged`)}.pdf`,
          from: files[0].path,
        },
      ],
    };
  },
  async split(files, o, c) {
    const f = files[0],
      src = await c.prep(f),
      info = await c.job.engine.call('info', { path: src }),
      n = info.pages,
      name = stem(f.path);
    if (o.mode === 'size') {
      const limit = Math.max(20000, (o.limitMB || 5) * 1048576);
      const r = await c.job.engine.call(
        'splitBySize',
        { path: src, limit, outputPrefix: path.join(c.job.dir, 'part') },
        c.step,
      );
      const over = r.parts.filter((p: any) => p.size > limit).length;
      return {
        drafts: r.parts.map((p: any) => ({
          file: p.path,
          name: `${name}-${p.from === p.to ? `page-${p.from + 1}` : `pages-${p.from + 1}-${p.to + 1}`}.pdf`,
          from: f.path,
          note: p.size > limit ? 'One page is already larger than the limit' : undefined,
          group: r.parts.length > 1 ? `${name}-split` : undefined,
        })),
        data: { over },
      };
    }
    let groups: { pages: number[]; label: string }[];
    if (o.mode === 'every') {
      const k = Math.max(1, o.every | 0);
      groups = range(Math.ceil(n / k)).map((i) => {
        const a = i * k,
          b = Math.min(n, a + k);
        return {
          pages: range(b - a).map((x) => x + a),
          label: b - a === 1 ? `page-${a + 1}` : `pages-${a + 1}-${b}`,
        };
      });
    } else if (o.mode === 'bookmarks') {
      const tops = (info.outline ?? [])
        .filter((x: any) => x.page >= 0)
        .sort((a: any, b: any) => a.page - b.page)
        .filter((x: any, i: number, a: any[]) => !i || x.page !== a[i - 1].page);
      if (tops.length < 2)
        throw new ToolError('bookmarks', 'This PDF has no chapters to split by. Use page ranges instead.');
      if (tops[0].page > 0) tops.unshift({ title: 'Front matter', page: 0 });
      groups = tops.map((t: any, i: number) => ({
        pages: range((tops[i + 1]?.page ?? n) - t.page).map((x) => x + t.page),
        label: `${String(i + 1).padStart(2, '0')} ${t.title}`,
      }));
    } else {
      groups = (o.ranges ?? []).map((r: number[]) => ({
        pages: r,
        label: r.length === 1 ? `page-${r[0] + 1}` : `pages-${r[0] + 1}-${r[r.length - 1] + 1}`,
      }));
      if (o.mergeRanges) groups = [{ pages: groups.flatMap((g) => g.pages), label: 'selected-pages' }];
    }
    groups = groups.filter((g) => g.pages.length);
    if (!groups.length) throw new ToolError('empty', 'Choose at least one range.');
    const outputs = groups.map(() => c.tmp('pdf'));
    await c.job.engine.call('pickPages', { path: src, groups: groups.map((g) => g.pages), outputs }, c.step);
    return {
      drafts: groups.map((g, i) => ({
        file: outputs[i],
        name: o.mode === 'bookmarks' ? `${g.label}.pdf` : `${name}-${g.label}.pdf`,
        from: f.path,
        group: groups.length > 1 ? `${name}-split` : undefined,
      })),
    };
  },
  async remove(files, o, c) {
    const f = files[0],
      src = await c.prep(f),
      info = await c.job.engine.call('info', { path: src });
    const gone = new Set<number>(o.pages ?? []);
    const keep = range(info.pages).filter((i) => !gone.has(i));
    if (!gone.size) throw new ToolError('empty', 'Choose the pages to remove.');
    if (!keep.length) throw new ToolError('empty', 'At least one page has to stay.');
    const out = c.tmp('pdf');
    await c.job.engine.call('pickPages', { path: src, groups: [keep], outputs: [out] }, c.step);
    return {
      drafts: [
        {
          file: out,
          name: `${stem(f.path)}-edited.pdf`,
          from: f.path,
          note: `${gone.size} ${gone.size === 1 ? 'page' : 'pages'} removed`,
        },
      ],
    };
  },
  async extract(files, o, c) {
    const f = files[0],
      src = await c.prep(f),
      pages: number[] = o.pages ?? [];
    if (!pages.length) throw new ToolError('empty', 'Choose the pages to extract.');
    const groups = o.separate ? pages.map((p) => [p]) : [pages];
    const outputs = groups.map(() => c.tmp('pdf'));
    await c.job.engine.call('pickPages', { path: src, groups, outputs }, c.step);
    return {
      drafts: outputs.map((file, i) => ({
        file,
        name: o.separate ? `${stem(f.path)}-page-${groups[i][0] + 1}.pdf` : `${stem(f.path)}-extracted.pdf`,
        from: f.path,
        group: outputs.length > 1 ? `${stem(f.path)}-pages` : undefined,
      })),
    };
  },
  async organize(files, o, c) {
    const inputs: string[] = [];
    for (const f of files) inputs.push(await c.prep(f));
    const out = c.tmp('pdf');
    await c.job.engine.call('organize', { inputs, slots: o.slots, output: out }, c.step);
    return { drafts: [{ file: out, name: `${stem(files[0].path)}-organized.pdf`, from: files[0].path }] };
  },
  compress: each('-compressed', 'pdf', async (src, out, o, c, f) => {
    const r = await c.job.engine.call('compress', { path: src, output: out, level: o.level }, c.step);
    const before = fs.statSync(f.path).size,
      after = fs.statSync(out).size;
    if (r.already || after >= before) return 'Already as small as it can get at this setting';
    return `${mb(before)} → ${mb(after)}, ${Math.round((1 - after / before) * 100)}% smaller`;
  }),
  async repair(files, _o, c) {
    const f = files[0],
      out = c.tmp('pdf');
    const r = await c.job.engine.call('repair', { path: f.path, output: out }, c.step);
    const p = `${r.pages} ${r.pages === 1 ? 'page' : 'pages'}`;
    const note = !r.wasBroken
      ? `No damage found. ${p} checked and rebuilt`
      : r.unreadable
        ? `${p} recovered, but ${r.unreadable} lost fonts or pictures and may look wrong`
        : `${p} recovered`;
    return { drafts: [{ file: out, name: `${stem(f.path)}-repaired.pdf`, from: f.path, note }] };
  },
  ocr: each('-searchable', 'pdf', async (src, out, o, c) => {
    ensureEnglish();
    const r = await c.job.engine.call(
      'ocr',
      {
        path: src,
        output: out,
        langs: o.langs?.length ? o.langs : ['eng'],
        langDir: ocrDir(),
        force: !!o.force,
      },
      c.step,
    );
    if (!r.recognised) return 'Every page already has selectable text';
    if (!r.words) return 'No text could be recognized on these pages';
    return `${r.words.toLocaleString()} words recognized${r.confidence < 75 ? '. Quality was low, so check the result' : ''}`;
  }),
  async 'image-to-pdf'(files, o, c) {
    const inputs: any[] = [];
    for (const [i, f] of files.entries()) {
      c.step(i, files.length * 2, 'Reading images');
      const e = extOf(f.path);
      if (['webp', 'avif', 'svg'].includes(e)) {
        const p = c.tmp('png');
        await rasterize(f.path, p);
        inputs.push({ path: p, rotate: f.rotate });
      } else inputs.push({ path: f.path, rotate: f.rotate });
    }
    const opt = { size: o.size, orientation: o.orientation, margin: o.margin };
    if (o.separate) {
      const drafts: Draft[] = [];
      for (const [i, inp] of inputs.entries()) {
        const out = c.tmp('pdf');
        await c.job.engine.call('imagesToPdf', { inputs: [inp], output: out, ...opt });
        c.step(i + 1, inputs.length);
        drafts.push({ file: out, name: `${stem(files[i].path)}.pdf`, from: files[i].path });
      }
      return { drafts };
    }
    const out = c.tmp('pdf');
    await c.job.engine.call('imagesToPdf', { inputs, output: out, ...opt }, c.step);
    return {
      drafts: [{ file: out, name: `${cleanName(o.name || stem(files[0].path))}.pdf`, from: files[0].path }],
    };
  },
  async 'html-to-pdf'(files, o, c) {
    const out = c.tmp('pdf');
    const target = files[0]?.path ?? o.url;
    if (!target) throw new ToolError('empty', 'Enter a web address or add an HTML file.');
    const r = await webToPdf(target, out, o, c.label);
    return {
      drafts: [
        {
          file: out,
          name: `${cleanName(files[0] ? stem(files[0].path) : r.title || new URL(target).hostname)}.pdf`,
          from: files[0]?.path,
        },
      ],
    };
  },
  async 'pdf-to-image'(files, o, c) {
    const f = files[0],
      src = await c.prep(f),
      name = stem(f.path),
      prefix = path.join(c.job.dir, `img-${Math.random().toString(36).slice(2, 8)}-`);
    const list: string[] =
      o.mode === 'extract'
        ? await c.job.engine.call(
            'extractImages',
            { path: src, outputPrefix: prefix, format: o.format },
            c.step,
          )
        : await c.job.engine.call(
            'pdfToImages',
            { path: src, outputPrefix: prefix, format: o.format, dpi: o.dpi, quality: 90 },
            c.step,
          );
    return {
      drafts: list.map((p) => ({
        file: p,
        name: `${name}-${o.mode === 'extract' ? 'image' : 'page'}-${path.basename(p).slice(path.basename(prefix).length)}`,
        from: f.path,
        group: list.length > 1 ? `${name}-images` : undefined,
      })),
    };
  },
  'pdf-to-word': each('', 'docx', async (src, out, o, c) => {
    await c.job.engine.call('toDocx', { path: await readable(src, o, c), output: out }, c.step);
  }),
  'pdf-to-ppt': each('', 'pptx', async (src, out, o, c) => {
    await c.job.engine.call('toPptx', { path: await readable(src, o, c), output: out }, c.step);
  }),
  'pdf-to-excel': each('', 'xlsx', async (src, out, o, c) => {
    const r = await c.job.engine.call(
      'toXlsx',
      { path: await readable(src, o, c), output: out, mode: o.mode },
      c.step,
    );
    return r.tables
      ? `${r.tables} ${r.tables === 1 ? 'table' : 'tables'} found`
      : 'No tables found, so the text was placed in rows';
  }),
  'pdf-to-pdfa': each(
    (o) => `-pdfa-${o.level}`,
    'pdf',
    async (src, out, o, c) => {
      await c.job.engine.call('toPdfA', { path: src, output: out, level: o.level }, c.step);
      return `PDF/A-${o.level}`;
    },
  ),
  async 'pdf-to-markdown'(files, o, c) {
    const f = files[0],
      src = await readable(await c.prep(f), o, c);
    const name = cleanName(stem(f.path));
    const dir = fs.mkdtempSync(path.join(c.job.dir, 'md-'));
    const out = path.join(dir, `${name}.md`);
    const r = await c.job.engine.call('toMarkdown', { path: src, output: out, images: !!o.images }, c.step);
    if (!r.images) return { drafts: [{ file: out, name: `${name}.md`, from: f.path }] };
    // picture links are relative, so the text and its images travel together in one folder
    return {
      drafts: [
        {
          file: out,
          name: `${name}.md`,
          from: f.path,
          group: `${name}-markdown`,
          note: `${r.images} ${r.images === 1 ? 'picture' : 'pictures'} saved alongside`,
        },
        {
          file: path.join(dir, `${name}-images`),
          name: `${name}-images`,
          from: f.path,
          group: `${name}-markdown`,
          note: 'images',
        },
      ],
    };
  },
  rotate: each('-rotated', 'pdf', async (src, out, o, c, f) => {
    await c.job.engine.call('rotate', {
      path: src,
      output: out,
      turns: o.perPage ?? o.turns?.[f.path] ?? o.all ?? f.rotate ?? 0,
    });
  }),
  numbers: each('-numbered', 'pdf', async (src, out, o, c) => {
    const ov = await sheetsFor(c, src, (i, _w, _h, n) => numberHtml(o, i, n));
    if (!ov.overlayPath) throw new ToolError('empty', 'No pages fall in that range.');
    await c.job.engine.call('overlay', { path: src, ...ov, output: out }, c.step);
  }),
  watermark: each('-watermarked', 'pdf', async (src, out, o, c) => {
    if (o.kind === 'text' ? !o.text?.trim() : !o.image)
      throw new ToolError(
        'empty',
        o.kind === 'text' ? 'Type the watermark text first.' : 'Choose an image for the watermark.',
      );
    const ov = await sheetsFor(c, src, (i, w, h, n) => watermarkHtml(o, i, n, w, h));
    if (!ov.overlayPath) throw new ToolError('empty', 'No pages fall in that range.');
    await c.job.engine.call('overlay', { path: src, ...ov, under: o.under, output: out }, c.step);
  }),
  crop: each('-cropped', 'pdf', async (src, out, o, c) => {
    await c.job.engine.call('crop', { path: src, output: out, rects: o.rects });
  }),
  edit: each('-edited', 'pdf', async (src, out, o, c) => {
    if (!o.elements?.length) throw new ToolError('empty', 'Nothing has been changed yet.');
    await applyElements(c, src, out, o.elements);
  }),
  async sign(files, o, c) {
    const f = files[0],
      src = await c.prep(f);
    if (!o.elements?.length && !o.seal)
      throw new ToolError('empty', 'Place your signature on the page first.');
    let cur = src;
    if (o.elements?.length) {
      cur = c.tmp('pdf');
      await applyElements(c, src, cur, o.elements);
    }
    let note: string | undefined;
    if (o.seal) {
      const id = path.join(app.getPath('userData'), 'identity.p12');
      if (!fs.existsSync(id)) throw new ToolError('certificate', 'Set up your digital certificate first.');
      const out = c.tmp('pdf');
      const mark = (o.elements as El[]).find((e) => e.type === 'image');
      const r = await c.job.engine.call('sign', {
        path: cur,
        output: out,
        identity: id,
        password: unlock(settings().sealPassword),
        page: mark?.page ?? 0,
        rect: mark ? [mark.x, mark.y, mark.x + mark.w, mark.y + mark.h] : undefined,
      });
      cur = out;
      note = `Sealed with the certificate of ${r.name}`;
    }
    return { drafts: [{ file: cur, name: `${stem(f.path)}-signed.pdf`, from: f.path, note }] };
  },
  redact: each('-redacted', 'pdf', async (src, out, o, c) => {
    await c.job.engine.call(
      'redact',
      {
        path: src,
        output: out,
        areas: o.areas ?? [],
        color: o.color ?? '#000000',
        terms: o.terms ?? [],
        scrub: o.scrub !== false,
      },
      c.step,
    );
    // prove it: nothing searched for may remain
    if (o.terms?.length) {
      const left = await c.job.engine.call('findText', { path: out, terms: o.terms });
      const unmarked = left.filter((h: any) =>
        (o.areas as any[]).some(
          (a) =>
            a.page === h.page && Math.abs(a.rect[0] - h.rect[0]) < 1 && Math.abs(a.rect[1] - h.rect[1]) < 1,
        ),
      );
      if (unmarked.length)
        throw new ToolError(
          'redact',
          'Some of the marked text could not be removed, so no file was saved. Try drawing a box over it instead.',
        );
    }
    return `${o.areas.length} ${o.areas.length === 1 ? 'area' : 'areas'} permanently removed`;
  }),
  forms: each(
    (o) => (o.mode === 'fill' ? '-filled' : '-form'),
    'pdf',
    async (src, out, o, c) => {
      await (o.mode === 'fill'
        ? c.job.engine.call('fillFields', {
            path: src,
            output: out,
            values: o.values,
            flatten: !!o.flatten,
            looks: await formLooks(c, src, o.values),
          })
        : c.job.engine.call('addFields', { path: src, output: out, fields: o.fields }));
    },
  ),
  async compare(files, o, c) {
    if (files.length !== 2) throw new ToolError('few', 'Choose exactly two PDFs to compare.');
    const a = await c.prep(files[0]),
      b = await c.prep(files[1]);
    const r = o.changes ? { changes: o.changes } : await c.job.engine.call('compare', { a, b }, c.step);
    if (!o.report) return { drafts: [], data: r };
    const out = c.tmp('pdf');
    await c.job.engine.call('compareReport', { a, b, output: out, changes: r.changes }, c.step);
    return {
      drafts: [{ file: out, name: `${stem(files[0].path)}-comparison.pdf`, from: files[0].path }],
      data: r,
    };
  },
  protect: each('-protected', 'pdf', async (src, out, o, c) => {
    if (!o.password) throw new ToolError('empty', 'Choose a password first.');
    await c.job.engine.call('protect', {
      path: src,
      output: out,
      userPassword: o.password,
      ownerPassword: o.ownerPassword,
      allow: o.allow ?? { print: true, copy: true, edit: true, annotate: true },
    });
    return 'Locked with 256-bit AES encryption';
  }),
  async unlock(files, _o, c) {
    const f = files[0],
      out = c.tmp('pdf');
    await c.job.engine.call('unlock', { path: f.path, output: out, password: f.password });
    return {
      drafts: [
        {
          file: out,
          name: `${stem(f.path)}-unlocked.pdf`,
          from: f.path,
          note: 'Password and restrictions removed',
        },
      ],
    };
  },
  async summarize(files, o, c) {
    const src = await readable(await c.prep(files[0]), o, c);
    return {
      drafts: [],
      data: await c.job.engine.call('summarize', { path: src, length: o.length }, c.step),
    };
  },
  translate: each(
    (o) => `-${o.to}`,
    'pdf',
    async (src0, out, o, c) => {
      const src = await readable(src0, o, c);
      const packs = await mtPacks(o.from, o.to, c.step);
      if (c.job.cancelled) throw new ToolError('cancelled', 'Stopped.');
      const pages = await c.job.engine.call('paragraphs', { path: src }, c.step);
      const all = pages.flatMap((p: any) => p.paras);
      const done: string[] = await c.job.engine.call(
        'translate',
        { texts: all.map((p: any) => p.text), packs },
        c.step,
      );
      let k = 0;
      const erase: Record<number, number[][]> = {};
      c.label('Laying out the translation');
      const rtl = /^(ar|fa|he|ur)$/.test(o.to);
      const ov = await sheetsFor(
        c,
        src,
        (i) =>
          pages[i].paras
            .map((p: any) => {
              const t = done[k++];
              (erase[i] ??= []).push(...p.erase);
              return `<div class="t" data-size="${p.size}" dir="${rtl ? 'rtl' : 'auto'}" lang="${esc(o.to)}" style="position:absolute;left:${p.x}pt;top:${p.y}pt;width:${p.w + 2}pt;height:${p.h + 1}pt;font:${p.italic ? 'italic ' : ''}${p.bold ? 700 : 400} ${p.size}pt/${(p.leading / p.size).toFixed(3)} ${esc(fontStack(p.font))};color:${p.color};text-align:${rtl && p.align === 'left' ? 'right' : p.align};${p.lines === 1 ? 'white-space:nowrap;' : 'overflow-wrap:break-word;'}">${esc(t)}</div>`;
            })
            .join(''),
        `for(const e of document.querySelectorAll('.t')){let s=+e.dataset.size,m=s*0.5;const fits=()=>e.scrollHeight<=e.clientHeight+1&&e.scrollWidth<=e.clientWidth+1;if(!fits()&&e.style.whiteSpace==='nowrap'&&e.scrollWidth>e.clientWidth*1.6)e.style.whiteSpace='normal';while(!fits()&&s>m){s-=.25;e.style.fontSize=s+'pt'}}`,
      );
      await c.job.engine.call('overlay', { path: src, ...ov, erase, output: out }, c.step);
    },
  ),
};
const office: Handler = async (files, _o, c) => {
  const f = files[0],
    out = c.tmp('pdf');
  await officeToPdf(c.job, f.path, out, c.label);
  return { drafts: [{ file: out, name: `${stem(f.path)}.pdf`, from: f.path }] };
};
H['word-to-pdf'] = H['ppt-to-pdf'] = H['excel-to-pdf'] = office;
H.scan = async (files, o, c) => {
  const r = await H['image-to-pdf'](files, o, c);
  if (!o.ocrAfter) return r;
  ensureEnglish();
  const out = c.tmp('pdf');
  await c.job.engine.call(
    'ocr',
    {
      path: r.drafts[0].file,
      output: out,
      langs: o.langs?.length ? o.langs : ['eng'],
      langDir: ocrDir(),
      force: false,
    },
    c.step,
  );
  return { drafts: [{ ...r.drafts[0], file: out }] };
};

const TOGETHER = new Set(['merge', 'organize', 'image-to-pdf', 'scan', 'compare']);

/** Run one tool. With `keep`, results stay in the job folder so another step can use them. */
async function perform(
  job: Job,
  tool: string,
  files: InFile[],
  o: any,
  span: [number, number],
): Promise<{ drafts: Draft[]; errors: Result['errors']; data?: any }> {
  const handler = H[tool];
  if (!handler) throw new ToolError('unknown', 'This tool is not available.');
  const units: InFile[][] = TOGETHER.has(tool) ? [files] : files.length ? files.map((f) => [f]) : [[]];
  const drafts: Draft[] = [],
    errors: Result['errors'] = [];
  let data: any;
  for (const [i, unit] of units.entries()) {
    const at = (v: number) =>
      span[0] + (span[1] - span[0]) * ((i + Math.max(0, Math.min(1, v))) / units.length);
    const label = (s: string) =>
      job.progress({ value: at(0.05), label: units.length > 1 ? `${baseName(unit[0].path)}: ${s}` : s });
    const ctx: Ctx = {
      job,
      single: units.length === 1,
      label,
      tmp: (ext = 'pdf') => path.join(job.dir, `${Math.random().toString(36).slice(2, 10)}.${ext}`),
      step: (d, t, l) =>
        job.progress({
          value: at(t ? d / t : 0),
          label: units.length > 1 && unit[0] ? `${baseName(unit[0].path)}${l ? `: ${l}` : ''}` : (l ?? ''),
        }),
      prep: async (f) => {
        if (!fs.existsSync(f.path))
          throw new ToolError('missing', `“${baseName(f.path)}” was moved or deleted.`);
        const r = await job.engine.call('normalize', {
          path: f.path,
          password: f.password,
          output: path.join(job.dir, `${Math.random().toString(36).slice(2, 10)}.pdf`),
        });
        return r.path;
      },
    };
    try {
      const r = await handler(unit, o, ctx);
      drafts.push(...r.drafts);
      data = r.data ?? data;
    } catch (e: any) {
      if (job.cancelled || e.code === 'cancelled') throw new ToolError('cancelled', 'Stopped.');
      if (process.env.PAPERLOOM_DEBUG && (!e.code || e.code === 'internal' || e.code === 'office'))
        console.error(tool, e.message, e.detail ?? e.stack);
      const code = e.code ?? 'internal';
      const message =
        e instanceof ToolError
          ? e.message
          : code === 'ENOSPC'
            ? 'The disk is full. Free some space and try again.'
            : code === 'EACCES' || code === 'EPERM' || code === 'EBUSY'
              ? 'The file is open in another program. Close it there and try again.'
              : 'Something went wrong while working on this file.';
      errors.push({
        name: unit[0] ? baseName(unit[0].path) : '',
        code: String(code),
        message,
        ...(code === 'internal' && { detail: String(e.detail ?? e.stack ?? e).slice(0, 600) }),
      });
      // a crashed or full engine is replaced so the next file starts clean
      if (code === 'crash' || code === 'too-large') {
        job.engine.stop();
        job.engine = new Engine();
      }
      if (units.length === 1) break;
    }
  }
  return { drafts, errors, data };
}

export async function runJob(
  id: string,
  tool: string,
  files: InFile[],
  o: any,
  progress: Job['progress'],
  dest?: string,
): Promise<Result> {
  const job: Job = { id, dir: tempDir(), engine: new Engine(), progress, cancelled: false };
  jobs.set(id, job);
  try {
    progress({ value: 0, label: '' });
    if (tool === 'workflow') return await runSteps(job, files, o.steps, dest, o.name);
    const r = await perform(job, tool, files, o, [0, 1]);
    return { outputs: deliver(r.drafts, dest), errors: r.errors, data: r.data };
  } finally {
    jobs.delete(id);
    job.engine.stop();
    setTimeout(() => fs.rm(job.dir, { recursive: true, force: true }, () => {}), 500);
  }
}

const TAKES: Record<string, string[]> = {
  'word-to-pdf': WORD,
  'ppt-to-pdf': SLIDES,
  'excel-to-pdf': SHEETS,
  'image-to-pdf': IMAGES,
};
async function runSteps(
  job: Job,
  files: InFile[],
  steps: { tool: string; options: any }[],
  dest?: string,
  title = '',
): Promise<Result> {
  let cur = files.map((f) => ({ ...f, origin: f.path, label: baseName(f.path) }));
  const errors: Result['errors'] = [];
  let worked = 0;
  for (const [i, s] of steps.entries()) {
    const span: [number, number] = [i / steps.length, (i + 1) / steps.length];
    const accept = TAKES[s.tool];
    if (accept) {
      // a "to PDF" step converts what it can and leaves everything else where it is in the list
      const rest = cur.filter((f) => accept.includes(extOf(f.path)));
      if (!rest.length) continue;
      const r = await perform(job, s.tool, rest, s.options, span);
      errors.push(...r.errors);
      cur = cur.flatMap((f) =>
        rest.includes(f)
          ? r.drafts
              .filter((d) => (d.from ?? rest[0].path) === f.path)
              .map((d) => ({ path: rename(job, d), origin: f.origin, label: d.name }))
          : [f],
      );
    } else {
      for (const f of cur)
        if (extOf(f.path) !== 'pdf')
          errors.push({
            name: baseName(f.origin),
            code: 'type',
            message: 'This file could not be turned into a PDF, so it was left out.',
          });
      cur = cur.filter((f) => extOf(f.path) === 'pdf');
      if (!cur.length) break;
      worked++;
      const r = await perform(job, s.tool, cur, s.options, span);
      errors.push(...r.errors.map((e) => ({ ...e, message: `${e.message}` })));
      const src = cur;
      cur = r.drafts.map((d) => ({
        path: rename(job, d),
        origin: src.find((f) => f.path === d.from)?.origin ?? files[0].path,
        label: d.name,
      }));
    }
    if (!cur.length)
      return {
        outputs: [],
        errors: errors.length
          ? errors
          : [{ name: '', code: 'empty', message: 'The workflow produced no files.' }],
      };
  }
  const many = cur.length > files.length && cur.length > 1;
  // after several steps the joined-up suffixes get silly, so name the result after the workflow
  if (!many && worked > 1)
    for (const f of cur) f.label = `${stem(f.origin)}-${cleanName(title || 'finished')}.${extOf(f.path)}`;
  return {
    outputs: deliver(
      cur.map((f) => ({
        file: f.path,
        name: f.label,
        from: f.origin,
        group: many ? `${stem(f.origin)}-workflow` : undefined,
      })),
      dest,
    ),
    errors,
  };
}
/** Give an intermediate file its readable name so later steps build on it. */
function rename(job: Job, d: Draft): string {
  const dir = fs.mkdtempSync(path.join(job.dir, 'step-'));
  const to = path.join(dir, cleanName(d.name));
  fs.renameSync(d.file, to);
  return to;
}
export { os, H as handlers };
