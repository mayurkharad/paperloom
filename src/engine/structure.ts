import fs from 'node:fs';
import {
  mupdf,
  openPath,
  openBytes,
  readBytes,
  savePath,
  saveBytes,
  pageGeometry,
  setRotation,
  readOutline,
  writeOutline,
  remapOutline,
  UserError,
  RGB,
  GRAY,
  SAVE,
  type Progress,
  type OutlineNode,
} from './mu.ts';
import { qpdf, qpdfOk, ghostscript } from './wasm.ts';

export function info({ path, password }: { path: string; password?: string }) {
  const size = fs.statSync(path).size;
  const bytes = readBytes(path);
  let doc: mupdf.Document;
  try {
    doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  } catch {
    return {
      path,
      size,
      pages: 0,
      damaged: true,
      needsPassword: false,
      restricted: false,
      sizes: [],
      meta: {},
    };
  }
  const locked = doc.needsPassword();
  if (locked && !(password && doc.authenticatePassword(password))) {
    return {
      path,
      size,
      pages: 0,
      damaged: false,
      needsPassword: true,
      wrongPassword: !!password,
      restricted: true,
      sizes: [],
      meta: {},
    };
  }
  const pdf = doc.asPDF() as mupdf.PDFDocument | null;
  if (!pdf)
    return {
      path,
      size,
      pages: 0,
      damaged: true,
      needsPassword: false,
      restricted: false,
      sizes: [],
      meta: {},
    };
  const pages = pdf.countPages();
  const sizes: { w: number; h: number; rotate: number }[] = [];
  for (let i = 0; i < pages; i++) {
    try {
      const g = pageGeometry(pdf.loadPage(i));
      sizes.push({ w: g.width, h: g.height, rotate: g.rotate });
    } catch {
      sizes.push({ w: 612, h: 792, rotate: 0 });
    }
  }
  const m = (k: string) => pdf.getMetaData(k) || '';
  const encrypted = !pdf.getTrailer().get('Encrypt').isNull();
  return {
    path,
    size,
    pages,
    sizes,
    damaged: pages === 0,
    needsPassword: false,
    encrypted,
    restricted: encrypted,
    repaired: pdf.wasRepaired(),
    meta: {
      title: m('info:Title'),
      author: m('info:Author'),
      subject: m('info:Subject'),
      keywords: m('info:Keywords'),
      creator: m('info:Creator'),
      producer: m('info:Producer'),
      created: m('info:CreationDate'),
      modified: m('info:ModDate'),
      format: m('format'),
      encryption: m('encryption'),
    },
    outline: readOutline(pdf),
  };
}

/** A clean, unencrypted copy that every other step can rely on. */
export async function normalize({
  path,
  password,
  output,
}: {
  path: string;
  password?: string;
  output: string;
}) {
  const doc = openPath(path, password);
  if (!doc.countPages()) throw new UserError('damaged', 'This PDF has no readable pages. Try Repair PDF.');
  const encrypted = !doc.getTrailer().get('Encrypt').isNull();
  if (!encrypted && !doc.wasRepaired()) return { path, changed: false };
  savePath(doc, output);
  return { path: output, changed: true };
}

export async function merge(
  {
    inputs,
    output,
    bookmarks,
  }: { inputs: { path: string; rotate?: number; title: string }[]; output: string; bookmarks: boolean },
  progress: Progress,
) {
  const files: Record<string, Uint8Array> = {};
  const pages: string[] = [];
  const outlines: OutlineNode[] = [];
  const spin: string[] = [];
  let offset = 0;
  inputs.forEach((f, i) => {
    progress(i, inputs.length + 1, 'Reading files');
    const bytes = readBytes(f.path);
    const doc = openBytes(bytes);
    const n = doc.countPages();
    const base = offset;
    const kids = remapOutline(readOutline(doc), (p) => p + base);
    outlines.push({ title: f.title, page: base, children: kids });
    files[`/f${i}.pdf`] = bytes;
    pages.push(`/f${i}.pdf`, '1-z');
    if (f.rotate) spin.push(`--rotate=+${((f.rotate % 360) + 360) % 360}:${base + 1}-${base + n}`);
    offset += n;
    doc.destroy();
  });
  progress(inputs.length, inputs.length + 1, 'Joining pages');
  const joined = await qpdfOk(files, ['--empty', '--pages', ...pages, '--', ...spin, '/out.pdf']);
  const doc = openBytes(joined);
  writeOutline(doc, bookmarks ? outlines : outlines.flatMap((o) => o.children ?? []));
  savePath(doc, output);
  return { pages: offset };
}

/** Write one PDF per page group from a single source. */
export function pickPages(
  { path, groups, outputs }: { path: string; groups: number[][]; outputs: string[] },
  progress: Progress,
) {
  const bytes = readBytes(path);
  const sizes: number[] = [];
  groups.forEach((g, i) => {
    progress(i, groups.length);
    if (!g.length) throw new UserError('empty', 'Choose at least one page to keep.');
    const data = subset(bytes, g);
    fs.writeFileSync(outputs[i], data);
    sizes.push(data.length);
  });
  return { sizes };
}

function subset(bytes: Uint8Array, pages: number[]): Uint8Array {
  const doc = openBytes(bytes);
  const outline = readOutline(doc);
  const at = new Map<number, number>();
  pages.forEach((p, i) => {
    if (!at.has(p)) at.set(p, i);
  });
  doc.rearrangePages(pages);
  writeOutline(
    doc,
    remapOutline(outline, (p) => at.get(p) ?? -1),
  );
  const out = saveBytes(doc);
  doc.destroy();
  return out;
}

/** Fewest consecutive parts that each stay under `limit` bytes. */
export function splitBySize(
  { path, limit, outputPrefix }: { path: string; limit: number; outputPrefix: string },
  progress: Progress,
) {
  const bytes = readBytes(path);
  const n = openBytes(bytes).countPages();
  const parts: { path: string; from: number; to: number; size: number }[] = [];
  let start = 0;
  const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);
  let guess = Math.max(1, Math.floor((limit / bytes.length) * n));
  while (start < n) {
    progress(start, n);
    let lo = 1,
      hi = n - start,
      best: Uint8Array | null = null,
      bestLen = 0;
    let len = Math.min(guess, hi);
    while (lo <= hi) {
      const data = subset(bytes, range(start, start + len));
      if (data.length <= limit || len === 1) {
        best = data;
        bestLen = len;
        lo = len + 1;
        if (data.length > limit) break;
      } else hi = len - 1;
      len = Math.floor((lo + hi) / 2);
      if (len < 1) len = 1;
    }
    const file = `${outputPrefix}${parts.length + 1}.pdf`;
    fs.writeFileSync(file, best!);
    parts.push({ path: file, from: start, to: start + bestLen - 1, size: best!.length });
    start += bestLen;
    guess = bestLen;
  }
  return { parts };
}

export type Slot = { src?: number; page?: number; rotate?: number; blank?: { w: number; h: number } };

export async function organize(
  { inputs, slots, output }: { inputs: string[]; slots: Slot[]; output: string },
  progress: Progress,
) {
  if (!slots.length) throw new UserError('empty', 'Keep at least one page.');
  const plain =
    inputs.length === 1 &&
    slots.every((s) => !s.blank) &&
    new Set(slots.map((s) => s.page)).size === slots.length;
  progress(0, 2);
  if (plain) {
    const doc = openBytes(
      subset(
        readBytes(inputs[0]),
        slots.map((s) => s.page!),
      ),
    );
    slots.forEach((s, i) => setRotation(doc, i, s.rotate ?? 0));
    savePath(doc, output);
    return { pages: slots.length };
  }
  const files: Record<string, Uint8Array> = {};
  inputs.forEach((p, i) => {
    files[`/f${i}.pdf`] = readBytes(p);
  });
  const blanks = new Map<string, number>();
  slots.forEach((s) => {
    if (s.blank) {
      const k = `${s.blank.w}x${s.blank.h}`;
      if (!blanks.has(k)) blanks.set(k, blanks.size + 1);
    }
  });
  if (blanks.size) {
    const b = new mupdf.PDFDocument();
    for (const k of blanks.keys()) {
      const [w, h] = k.split('x').map(Number);
      b.insertPage(-1, b.addPage([0, 0, w, h], 0, b.newDictionary(), ''));
    }
    files['/blank.pdf'] = saveBytes(b);
  }
  const args: string[] = [];
  let last = '',
    run: number[] = [];
  const flush = () => {
    if (run.length) args.push(last, run.join(','));
    run = [];
  };
  for (const s of slots) {
    const f = s.blank ? '/blank.pdf' : `/f${s.src ?? 0}.pdf`;
    if (f !== last) {
      flush();
      last = f;
    }
    run.push(s.blank ? blanks.get(`${s.blank.w}x${s.blank.h}`)! : s.page! + 1);
  }
  flush();
  progress(1, 2);
  const joined = openBytes(await qpdfOk(files, ['--empty', '--pages', ...args, '--', '/out.pdf']));
  slots.forEach((s, i) => setRotation(joined, i, s.rotate ?? 0));
  const outline: OutlineNode[] = inputs.flatMap((p, k) => {
    const first = new Map<number, number>();
    slots.forEach((s, i) => {
      if (!s.blank && (s.src ?? 0) === k && !first.has(s.page!)) first.set(s.page!, i);
    });
    return remapOutline(readOutline(openPath(p)), (pg) => first.get(pg) ?? -1);
  });
  writeOutline(joined, outline);
  savePath(joined, output);
  return { pages: slots.length };
}

export function rotate({
  path,
  output,
  turns,
}: {
  path: string;
  output: string;
  turns: Record<number, number> | number;
}) {
  const doc = openPath(path);
  const n = doc.countPages();
  for (let i = 0; i < n; i++) setRotation(doc, i, typeof turns === 'number' ? turns : (turns[i] ?? 0));
  savePath(doc, output);
}

/** `rects` are in displayed page space: points from the top-left corner. */
export function crop({
  path,
  output,
  rects,
}: {
  path: string;
  output: string;
  rects: Record<number, [number, number, number, number]>;
}) {
  const doc = openPath(path);
  for (const [k, r] of Object.entries(rects)) {
    const page = doc.loadPage(+k);
    const g = pageGeometry(page);
    const [x0, y0, x1, y1] = g.box;
    let box: number[];
    // displayed (u right, v down) back to user space
    const conv = (u: number, v: number): [number, number] =>
      g.rotate === 90
        ? [x0 + v, y0 + u]
        : g.rotate === 180
          ? [x1 - u, y0 + v]
          : g.rotate === 270
            ? [x1 - v, y1 - u]
            : [x0 + u, y1 - v];
    const a = conv(Math.max(0, r[0]), Math.max(0, r[1]));
    const b = conv(Math.min(g.width, r[2]), Math.min(g.height, r[3]));
    box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    if (box[2] - box[0] < 5 || box[3] - box[1] < 5)
      throw new UserError('crop', 'The crop area is too small.');
    const o = page.getObject();
    o.put(
      'CropBox',
      box.map((n) => Math.round(n * 1000) / 1000),
    );
    for (const key of ['TrimBox', 'ArtBox', 'BleedBox']) o.delete(key);
  }
  savePath(doc, output);
}

export async function protect({
  path,
  output,
  userPassword,
  ownerPassword,
  allow,
}: {
  path: string;
  output: string;
  userPassword: string;
  ownerPassword?: string;
  allow: { print: boolean; copy: boolean; edit: boolean; annotate: boolean };
}) {
  const owner = ownerPassword || crypto.randomUUID();
  const flags = [
    `--print=${allow.print ? 'full' : 'none'}`,
    `--extract=${allow.copy ? 'y' : 'n'}`,
    `--modify=${allow.edit ? 'all' : allow.annotate ? 'annotate' : 'none'}`,
  ];
  const out = await qpdfOk({ '/in.pdf': readBytes(path) }, [
    '/in.pdf',
    '--encrypt',
    userPassword,
    owner,
    '256',
    ...flags,
    '--',
    '/out.pdf',
  ]);
  fs.writeFileSync(output, out);
}

export async function unlock({
  path,
  output,
  password,
}: {
  path: string;
  output: string;
  password?: string;
}) {
  const bytes = readBytes(path);
  const doc = openBytes(bytes, password);
  if (doc.getTrailer().get('Encrypt').isNull())
    throw new UserError(
      'not-locked',
      'This PDF has no password or restrictions, so there is nothing to unlock.',
    );
  const r = await qpdf({ '/in.pdf': bytes }, [
    `--password=${password ?? ''}`,
    '--decrypt',
    '--remove-restrictions',
    '/in.pdf',
    '/out.pdf',
  ]);
  const data = r.read('/out.pdf');
  if ((r.code === 0 || r.code === 3) && data?.length) fs.writeFileSync(output, data);
  else savePath(doc, output);
}

function hasInk(doc: mupdf.PDFDocument) {
  for (let i = 0; i < Math.min(doc.countPages(), 20); i++) {
    try {
      const pm = doc.loadPage(i).toPixmap([0.3, 0, 0, 0.3, 0, 0], GRAY, false);
      if (pm.getPixels().some((v) => v < 245)) return true;
    } catch {
      /* unreadable page */
    }
  }
  return false;
}

/**
 * For files cut off mid-download: drop the half-written tail, give the file a new
 * catalog, and gather every page object that survived.
 */
function salvage(bytes: Uint8Array): { data: Uint8Array; partial: number } | null {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = buf.lastIndexOf('endobj');
  if (end < 0) return null;
  const body = buf.subarray(0, end + 6);
  let max = 0;
  for (const m of body.toString('latin1').matchAll(/(?:^|[\r\n\s])(\d{1,8})\s+\d{1,5}\s+obj\b/g))
    max = Math.max(max, +m[1]);
  const root = max + 1000,
    tree = max + 1001;
  const tail = `\n${root} 0 obj\n<</Type/Catalog/Pages ${tree} 0 R>>\nendobj\n${tree} 0 obj\n<</Type/Pages/Kids[]/Count 0>>\nendobj\ntrailer\n<</Root ${root} 0 R/Size ${tree + 1}>>\nstartxref\n0\n%%EOF\n`;
  const doc = openBytes(new Uint8Array(Buffer.concat([body, Buffer.from(tail, 'latin1')])));
  const kids: mupdf.PDFObject[] = [];
  const count = doc.countObjects();
  for (let i = 1; i < count; i++) {
    const ref = doc.newIndirect(i);
    try {
      if (ref.isDictionary() && ref.get('Type').toString() === '/Page') kids.push(ref);
    } catch {
      /* unreadable object */
    }
  }
  if (!kids.length) return null;
  const pages = doc.getTrailer().get('Root', 'Pages');
  const arr = doc.newArray();
  let partial = 0;
  for (const k of kids) {
    if (k.getInheritable('Resources').resolve().isNull()) partial++;
    if (k.getInheritable('MediaBox').isNull()) k.put('MediaBox', [0, 0, 612, 792]);
    k.put('Parent', pages);
    arr.push(k);
  }
  pages.put('Kids', arr);
  pages.put('Count', kids.length);
  const out = openBytes(saveBytes(doc, 'garbage=compact,compress'));
  return hasInk(out) ? { data: saveBytes(out), partial } : null;
}

/** Rebuild a broken file, trying the gentlest method first. */
export async function repair({ path, output }: { path: string; output: string }, progress: Progress) {
  const bytes = readBytes(path);
  progress(0, 100, 'Looking for damage');
  let wasBroken = false;
  const check = await qpdf({ '/in.pdf': bytes }, ['--check', '/in.pdf']);
  if (check.code !== 0) wasBroken = true;
  const blankPages = (doc: mupdf.PDFDocument) => {
    let bad = 0;
    const n = doc.countPages();
    for (let i = 0; i < n; i++) {
      progress(i, n, 'Checking pages');
      try {
        doc.loadPage(i).toPixmap([0.2, 0, 0, 0.2, 0, 0], RGB, false).destroy();
      } catch {
        bad++;
      }
    }
    return bad;
  };
  try {
    const doc = openBytes(bytes);
    if (doc.wasRepaired()) wasBroken = true;
    const n = doc.countPages();
    if (n > 0) {
      const bad = blankPages(doc);
      const out = saveBytes(doc, SAVE);
      const again = openBytes(out);
      if (again.countPages() === n) {
        fs.writeFileSync(output, out);
        return { pages: n, unreadable: bad, wasBroken, method: 'rebuild' };
      }
    }
  } catch (e) {
    if (e instanceof UserError && e.code !== 'damaged') throw e;
    wasBroken = true;
  }
  try {
    const saved = salvage(bytes);
    if (saved) {
      fs.writeFileSync(output, saved.data);
      return {
        pages: openBytes(saved.data).countPages(),
        unreadable: saved.partial,
        wasBroken: true,
        method: 'salvage',
      };
    }
  } catch {
    /* try the last resort */
  }
  progress(0, 0, 'Redrawing pages');
  const gs = await ghostscript({ 'in.pdf': bytes }, [
    '-dBATCH',
    '-dNOPAUSE',
    '-dQUIET',
    '-sDEVICE=pdfwrite',
    '-sOutputFile=out.pdf',
    'in.pdf',
  ]);
  const data = gs.read('out.pdf');
  if (data?.length) {
    try {
      const redrawn = openBytes(data);
      const n = redrawn.countPages();
      // Ghostscript emits one white page when it finds nothing; that is not a recovery.
      if (n > 0 && hasInk(redrawn)) {
        fs.writeFileSync(output, data);
        return { pages: n, unreadable: 0, wasBroken: true, method: 'redraw' };
      }
    } catch {
      /* fall through */
    }
  }
  throw new UserError(
    'unrecoverable',
    'No readable pages were found in this file, so it cannot be recovered.',
  );
}
