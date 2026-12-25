import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { mupdf, openPath, readBytes, savePath, UserError, RGB, GRAY, type Progress } from './mu.ts';

const require = createRequire(import.meta.url);

/** EXIF orientation (1-8) from a JPEG, 1 when absent. */
export function jpegOrientation(b: Uint8Array): number {
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1;
  let p = 2;
  while (p + 4 < b.length && b[p] === 0xff) {
    const marker = b[p + 1],
      len = (b[p + 2] << 8) | b[p + 3];
    if (marker === 0xe1 && String.fromCharCode(...b.subarray(p + 4, p + 8)) === 'Exif') {
      const t = p + 10;
      const le = b[t] === 0x49;
      const u16 = (o: number) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
      const u32 = (o: number) => (le ? u16(o) | (u16(o + 2) << 16) : (u16(o) << 16) | u16(o + 2));
      const ifd = t + u32(t + 4);
      const n = u16(ifd);
      for (let i = 0; i < n && i < 200; i++)
        if (u16(ifd + 2 + i * 12) === 0x0112) {
          const v = u16(ifd + 2 + i * 12 + 8);
          return v >= 1 && v <= 8 ? v : 1;
        }
      return 1;
    }
    if (marker === 0xda) break;
    p += 2 + len;
  }
  return 1;
}

async function decodeHeic(bytes: Uint8Array): Promise<mupdf.Image> {
  const libheif = require('libheif-js/wasm-bundle');
  const imgs = new libheif.HeifDecoder().decode(bytes);
  if (!imgs.length) throw new UserError('image', 'This HEIC photo could not be read.');
  const im = imgs[0];
  const w = im.get_width(),
    h = im.get_height();
  const rgba: { data: Uint8ClampedArray } = await new Promise((ok, no) =>
    im.display({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }, (d: any) =>
      d ? ok(d) : no(new UserError('image', 'This HEIC photo could not be read.')),
    ),
  );
  const pm = new mupdf.Pixmap(RGB, [0, 0, w, h], false);
  const px = pm.getPixels(),
    st = pm.getStride();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4,
        d = y * st + x * 3;
      px[d] = rgba.data[s];
      px[d + 1] = rgba.data[s + 1];
      px[d + 2] = rgba.data[s + 2];
    }
  return new mupdf.Image(pm.asJPEG(92, false).slice());
}

const SIZES: Record<string, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
  a3: [841.89, 1190.55],
  legal: [612, 1008],
};

export type ImagePageOptions = {
  size: 'fit' | 'a4' | 'letter' | 'a3' | 'legal';
  orientation: 'auto' | 'portrait' | 'landscape';
  margin: number;
};

export async function imagesToPdf(
  {
    inputs,
    output,
    size,
    orientation,
    margin,
  }: { inputs: { path: string; rotate?: number }[]; output: string } & ImagePageOptions,
  progress: Progress,
) {
  const doc = new mupdf.PDFDocument();
  for (const [i, f] of inputs.entries()) {
    progress(i, inputs.length);
    const bytes = readBytes(f.path);
    const ext = path.extname(f.path).toLowerCase();
    if (ext === '.tif' || ext === '.tiff') {
      // TIFF may hold several pages
      const t = mupdf.Document.openDocument(bytes, 'image/tiff');
      for (let p = 0; p < t.countPages(); p++) {
        const pg = t.loadPage(p);
        const b = pg.getBounds();
        const pm = pg.toPixmap(mupdf.Matrix.scale(200 / 72, 200 / 72), RGB, false);
        place(
          doc,
          new mupdf.Image(pm.asJPEG(92, false).slice()),
          f.rotate ?? 0,
          1,
          size,
          orientation,
          margin,
          [b[2] - b[0], b[3] - b[1]],
        );
      }
      continue;
    }
    let img: mupdf.Image,
      exif = 1;
    try {
      if (ext === '.heic' || ext === '.heif') img = await decodeHeic(bytes);
      else {
        img = new mupdf.Image(bytes);
        exif = jpegOrientation(bytes);
      }
    } catch (e) {
      if (e instanceof UserError) throw e;
      throw new UserError('image', `“${path.basename(f.path)}” could not be read as an image.`);
    }
    place(doc, img, f.rotate ?? 0, exif, size, orientation, margin);
  }
  savePath(doc, output, 'garbage=compact,compress,objstms');
  return { pages: doc.countPages() };
}

function place(
  doc: mupdf.PDFDocument,
  img: mupdf.Image,
  turn: number,
  exif: number,
  size: ImagePageOptions['size'],
  orientation: ImagePageOptions['orientation'],
  margin: number,
  natural?: [number, number],
) {
  const pw = img.getWidth(),
    ph = img.getHeight();
  const exifTurn = ({ 3: 180, 4: 180, 5: 90, 6: 90, 7: 270, 8: 270 } as Record<number, number>)[exif] ?? 0;
  const mirror = exif === 2 || exif === 4 || exif === 5 || exif === 7;
  const rot = (((exifTurn + turn) % 360) + 360) % 360;
  const swap = rot % 180 !== 0;
  const w = swap ? ph : pw,
    h = swap ? pw : ph;
  let W: number, H: number;
  if (size === 'fit') {
    // 96 px per inch, kept within a sensible page size
    let k = natural ? (swap ? natural[1] : natural[0]) / w : 0.75;
    const longest = Math.max(w, h) * k;
    if (longest > 1190) k *= 1190 / longest;
    W = w * k + margin * 2;
    H = h * k + margin * 2;
  } else {
    [W, H] = SIZES[size];
    const land = orientation === 'landscape' || (orientation === 'auto' && w > h);
    if (land) [W, H] = [H, W];
  }
  const k = Math.min((W - margin * 2) / w, (H - margin * 2) / h);
  const dw = w * k,
    dh = h * k,
    x = (W - dw) / 2,
    y = (H - dh) / 2;
  let m =
    rot === 90
      ? [0, -dh, dw, 0, x, y + dh]
      : rot === 180
        ? [-dw, 0, 0, -dh, x + dw, y + dh]
        : rot === 270
          ? [0, dh, -dw, 0, x + dw, y]
          : [dw, 0, 0, dh, x, y];
  if (mirror) m = [-m[0], -m[1], m[2], m[3], m[4] + m[0], m[5] + m[1]];
  const res = doc.newDictionary();
  const xo = doc.newDictionary();
  xo.put('Im0', doc.addImage(img));
  res.put('XObject', xo);
  doc.insertPage(
    -1,
    doc.addPage([0, 0, W, H], 0, res, `q ${m.map((n) => n.toFixed(4)).join(' ')} cm /Im0 Do Q`),
  );
}

export function pdfToImages(
  {
    path: p,
    outputPrefix,
    format,
    dpi,
    quality,
    pages,
  }: {
    path: string;
    outputPrefix: string;
    format: 'jpg' | 'png';
    dpi: number;
    quality: number;
    pages?: number[];
  },
  progress: Progress,
) {
  const doc = openPath(p);
  const n = doc.countPages();
  const list = pages?.length ? pages : Array.from({ length: n }, (_, i) => i);
  const pad = String(n).length;
  return list.map((i, k) => {
    progress(k, list.length);
    const s = dpi / 72;
    const pm = doc.loadPage(i).toPixmap([s, 0, 0, s, 0, 0], RGB, false, true);
    pm.setResolution(dpi, dpi);
    const out = `${outputPrefix}${String(i + 1).padStart(pad, '0')}.${format}`;
    fs.writeFileSync(out, format === 'jpg' ? pm.asJPEG(quality, false) : pm.asPNG());
    pm.destroy();
    return out;
  });
}

/** Save every distinct embedded picture. */
export function extractImages(
  { path: p, outputPrefix, format }: { path: string; outputPrefix: string; format: 'jpg' | 'png' },
  progress: Progress,
) {
  const doc = openPath(p);
  const count = doc.countObjects();
  const out: string[] = [];
  for (let i = 1; i < count; i++) {
    progress(i, count);
    const ref = doc.newIndirect(i);
    try {
      if (
        !ref.isStream() ||
        ref.get('Subtype').toString() !== '/Image' ||
        ref.get('ImageMask').toString() === 'true'
      )
        continue;
      if (isSoftMask(doc, i, count)) continue;
      const w = ref.get('Width').asNumber(),
        h = ref.get('Height').asNumber();
      if (w < 24 || h < 24) continue;
      const jpeg =
        ref.get('Filter').toString() === '/DCTDecode' &&
        !/CMYK/.test(ref.get('ColorSpace').toString()) &&
        ref.get('SMask').isNull();
      let data: Uint8Array, ext: string;
      if (jpeg && format === 'jpg') {
        data = ref.readRawStream().asUint8Array().slice();
        ext = 'jpg';
      } else {
        let pm = doc.loadImage(ref).toPixmap();
        if (!pm.getColorSpace()?.isRGB() && !pm.getColorSpace()?.isGray()) pm = pm.convertToColorSpace(RGB);
        ext = format;
        data = format === 'jpg' ? pm.asJPEG(92, false) : pm.asPNG();
      }
      const file = `${outputPrefix}${String(out.length + 1).padStart(3, '0')}.${ext}`;
      fs.writeFileSync(file, data);
      out.push(file);
    } catch {
      /* skip images that cannot be decoded */
    }
  }
  if (!out.length)
    throw new UserError(
      'no-images',
      'This PDF has no embedded pictures to extract. Use “Pages to images” instead.',
    );
  return out;
}

let maskCache: { doc: any; set: Set<number> } | null = null;
function isSoftMask(doc: mupdf.PDFDocument, num: number, count: number) {
  if (maskCache?.doc !== doc) {
    const set = new Set<number>();
    for (let i = 1; i < count; i++) {
      try {
        const o = doc.newIndirect(i);
        if (o.isStream())
          for (const k of ['SMask', 'Mask']) {
            const m = o.get(k);
            if (m.isIndirect()) set.add(m.asIndirect());
          }
      } catch {
        /* ignore */
      }
    }
    maskCache = { doc, set };
  }
  return maskCache.set.has(num);
}

/** One page as PNG bytes, optionally with regions of text removed (used by the editor preview). */
export function renderPage({
  path: p,
  page,
  scale,
  erase,
}: {
  path: string;
  page: number;
  scale: number;
  erase?: [number, number, number, number][];
}) {
  const doc = openPath(p);
  const pg = doc.loadPage(page);
  if (erase?.length) eraseText(pg, erase);
  return pg.toPixmap([scale, 0, 0, scale, 0, 0], RGB, false, true).asPNG().slice();
}

export function eraseText(page: mupdf.PDFPage, rects: number[][]) {
  for (const r of rects) page.createAnnotation('Redact').setRect(r as any);
  page.applyRedactions(
    false,
    mupdf.PDFPage.REDACT_IMAGE_NONE,
    mupdf.PDFPage.REDACT_LINE_ART_NONE,
    mupdf.PDFPage.REDACT_TEXT_REMOVE,
  );
}
export { GRAY };
