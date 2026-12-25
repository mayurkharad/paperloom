import * as mupdf from 'mupdf';
import fs from 'node:fs';

export { mupdf };
export type Rect = [number, number, number, number];
export type Progress = (done: number, total: number, label?: string) => void;
export type OutlineNode = { title: string; page: number; children?: OutlineNode[] };

/** An error whose message is written for the person using the app. */
export class UserError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'UserError';
  }
}

export const RGB = mupdf.ColorSpace.DeviceRGB;
export const GRAY = mupdf.ColorSpace.DeviceGray;

export function readBytes(path: string): Uint8Array {
  const b = fs.readFileSync(path);
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
}

export function openBytes(bytes: Uint8Array, password?: string): mupdf.PDFDocument {
  let doc: mupdf.Document;
  try {
    doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  } catch {
    throw new UserError(
      'damaged',
      'This file could not be read as a PDF. It may be damaged. Try Repair PDF.',
    );
  }
  if (doc.needsPassword()) {
    if (!password) throw new UserError('password', 'This PDF is locked with a password.');
    if (!doc.authenticatePassword(password))
      throw new UserError('wrong-password', 'That password is not right for this PDF.');
  }
  const pdf = doc.asPDF();
  if (!pdf) throw new UserError('damaged', 'This file is not a PDF.');
  return pdf as mupdf.PDFDocument;
}

export function openPath(path: string, password?: string) {
  return openBytes(readBytes(path), password);
}

export const SAVE = 'garbage=compact,compress,compress-images,compress-fonts,objstms,encrypt=none';
export const SAVE_SMALL =
  'garbage=deduplicate,compress,compress-images,compress-fonts,objstms,compression-effort=90,encrypt=none';

export function saveBytes(doc: mupdf.PDFDocument, opts = SAVE): Uint8Array {
  // MuPDF loses streams created in this session when it merges duplicates, so write once, reopen, then merge
  if (opts.includes('garbage=deduplicate')) {
    const again = openBytes(
      saveBytes(doc, 'garbage=compact,encrypt=none' + (opts.includes('clean') ? ',clean' : '')),
    );
    const buf = again.saveToBuffer(opts),
      out = buf.asUint8Array().slice();
    buf.destroy();
    again.destroy();
    return out;
  }
  const buf = doc.saveToBuffer(opts);
  const out = buf.asUint8Array().slice();
  buf.destroy();
  return out;
}

export function savePath(doc: mupdf.PDFDocument, out: string, opts = SAVE) {
  fs.writeFileSync(out, saveBytes(doc, opts));
}

export function numArray(o: mupdf.PDFObject): number[] {
  const r: number[] = [];
  for (let i = 0; i < o.length; i++) r.push(o.get(i).asNumber());
  return r;
}

const norm = (b: number[]): Rect => [
  Math.min(b[0], b[2]),
  Math.min(b[1], b[3]),
  Math.max(b[0], b[2]),
  Math.max(b[1], b[3]),
];

/** Visible page box in PDF user space plus rotation. */
export function pageGeometry(page: mupdf.PDFPage) {
  const obj = page.getObject();
  const mb = obj.getInheritable('MediaBox');
  const cb = obj.getInheritable('CropBox');
  let media: Rect = mb.isArray() && mb.length === 4 ? norm(numArray(mb)) : [0, 0, 612, 792];
  if (media[2] - media[0] < 1 || media[3] - media[1] < 1) media = [0, 0, 612, 792];
  let box = media;
  if (cb.isArray() && cb.length === 4) {
    const c = norm(numArray(cb));
    const inter: Rect = [
      Math.max(c[0], media[0]),
      Math.max(c[1], media[1]),
      Math.min(c[2], media[2]),
      Math.min(c[3], media[3]),
    ];
    if (inter[2] - inter[0] > 1 && inter[3] - inter[1] > 1) box = inter;
  }
  const r = obj.getInheritable('Rotate');
  const rotate = r.isNumber() ? (((Math.round(r.asNumber() / 90) * 90) % 360) + 360) % 360 : 0;
  const w = box[2] - box[0];
  const h = box[3] - box[1];
  return { media, box, rotate, width: rotate % 180 ? h : w, height: rotate % 180 ? w : h };
}

/** Matrix from "as displayed" space (origin bottom-left, y up) to PDF user space. */
export function displayToUser(g: ReturnType<typeof pageGeometry>): number[] {
  const [x0, y0, x1, y1] = g.box;
  switch (g.rotate) {
    case 90:
      return [0, 1, -1, 0, x1, y0];
    case 180:
      return [-1, 0, 0, -1, x1, y1];
    case 270:
      return [0, -1, 1, 0, x0, y1];
    default:
      return [1, 0, 0, 1, x0, y0];
  }
}

export function setRotation(doc: mupdf.PDFDocument, index: number, delta: number) {
  if (!delta) return;
  const page = doc.loadPage(index);
  const g = pageGeometry(page);
  page.getObject().put('Rotate', (((g.rotate + delta) % 360) + 360) % 360);
}

export function readOutline(doc: mupdf.PDFDocument): OutlineNode[] {
  const conv = (items: any[] | null | undefined): OutlineNode[] =>
    (items ?? []).map((i) => {
      let page = typeof i.page === 'number' ? i.page : -1;
      if (page < 0 && i.uri && i.uri.startsWith('#')) {
        try {
          page = doc.resolveLink(i.uri);
        } catch {
          page = -1;
        }
      }
      return { title: i.title ?? '', page, children: conv(i.down) };
    });
  try {
    return conv(doc.loadOutline() as any);
  } catch {
    return [];
  }
}

export function writeOutline(doc: mupdf.PDFDocument, nodes: OutlineNode[]) {
  const root = doc.getTrailer().get('Root');
  if (!nodes.length) {
    root.delete('Outlines');
    return;
  }
  const total = doc.countPages();
  const parentRef = doc.addObject(doc.newDictionary());
  const build = (list: OutlineNode[], parent: mupdf.PDFObject) => {
    const refs = list.map(() => doc.addObject(doc.newDictionary()));
    list.forEach((n, i) => {
      const d = refs[i];
      d.put('Title', doc.newString(n.title || 'Untitled'));
      d.put('Parent', parent);
      if (i) d.put('Prev', refs[i - 1]);
      if (i < refs.length - 1) d.put('Next', refs[i + 1]);
      if (n.page >= 0 && n.page < total) {
        const dest = doc.newArray();
        dest.push(doc.findPage(n.page));
        dest.push(doc.newName('Fit'));
        d.put('Dest', dest);
      }
      if (n.children?.length) {
        const kids = build(n.children, d);
        d.put('First', kids[0]);
        d.put('Last', kids[kids.length - 1]);
        d.put('Count', -kids.length);
      }
    });
    return refs;
  };
  const refs = build(nodes, parentRef);
  parentRef.put('Type', doc.newName('Outlines'));
  parentRef.put('First', refs[0]);
  parentRef.put('Last', refs[refs.length - 1]);
  parentRef.put('Count', refs.length);
  root.put('Outlines', parentRef);
}

/** Keep only entries whose page survives, moving children up when a parent goes. */
export function remapOutline(nodes: OutlineNode[], map: (p: number) => number): OutlineNode[] {
  return nodes.flatMap((n) => {
    const kids = remapOutline(n.children ?? [], map);
    const page = n.page >= 0 ? map(n.page) : -1;
    if (page < 0) return kids;
    return [{ title: n.title, page, children: kids }];
  });
}

export function removeMetadata(doc: mupdf.PDFDocument) {
  const t = doc.getTrailer();
  t.delete('Info');
  t.get('Root').delete('Metadata');
}
