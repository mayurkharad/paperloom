import fs from 'node:fs';
import {
  mupdf,
  openPath,
  openBytes,
  readBytes,
  saveBytes,
  savePath,
  removeMetadata,
  UserError,
  RGB,
  GRAY,
  SAVE_SMALL,
  type Progress,
} from './mu.ts';
import { ghostscript } from './wasm.ts';

const LEVELS = {
  extreme: { dpi: 96, quality: 42 },
  recommended: { dpi: 150, quality: 66 },
  light: { dpi: 220, quality: 82 },
} as const;
export type CompressLevel = keyof typeof LEVELS;

/** Average source pixels into each output pixel. Sharper than nearest, no ringing. */
export function downscale(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  stride: number,
  n: number,
  dw: number,
  dh: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dw * dh * n);
  const xr = sw / dw,
    yr = sh / dh;
  const x0s = new Int32Array(dw),
    x1s = new Int32Array(dw);
  for (let x = 0; x < dw; x++) {
    x0s[x] = Math.floor(x * xr);
    x1s[x] = Math.max(x0s[x] + 1, Math.min(sw, Math.ceil((x + 1) * xr)));
  }
  const sums = new Float64Array(n);
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor(y * yr),
      y1 = Math.max(y0 + 1, Math.min(sh, Math.ceil((y + 1) * yr)));
    for (let x = 0; x < dw; x++) {
      sums.fill(0);
      for (let sy = y0; sy < y1; sy++) {
        let p = sy * stride + x0s[x] * n;
        for (let sx = x0s[x]; sx < x1s[x]; sx++) for (let c = 0; c < n; c++) sums[c] += src[p++];
      }
      const area = (y1 - y0) * (x1s[x] - x0s[x]);
      const o = (y * dw + x) * n;
      for (let c = 0; c < n; c++) out[o + c] = sums[c] / area;
    }
  }
  return out;
}

/** Largest size (in points) at which each image is drawn, keyed by pixel dimensions. */
function displayedSizes(doc: mupdf.PDFDocument) {
  const seen = new Map<string, number>();
  const note = (image: any, ctm: number[]) => {
    const w = image.getWidth(),
      h = image.getHeight();
    image.destroy();
    const pw = Math.hypot(ctm[0], ctm[1]) || 1,
      ph = Math.hypot(ctm[2], ctm[3]) || 1;
    const dpi = Math.min(w / (pw / 72), h / (ph / 72));
    const k = `${w}x${h}`;
    seen.set(k, Math.min(seen.get(k) ?? Infinity, dpi));
  };
  const n = doc.countPages();
  for (let i = 0; i < n; i++) {
    const dev = new mupdf.Device({
      fillImage: (img: any, ctm: any) => note(img, ctm),
      fillImageMask: (img: any, ctm: any) => note(img, ctm),
    } as any);
    try {
      const pg = doc.loadPage(i);
      pg.run(dev, mupdf.Matrix.identity);
      pg.destroy();
    } catch {
      /* unreadable page: leave its images alone */
    }
    try {
      dev.close();
    } catch {
      /* already closed */
    }
    dev.destroy();
  }
  return seen;
}

function recompressImages(doc: mupdf.PDFDocument, dpi: number, quality: number, progress: Progress) {
  const sizes = displayedSizes(doc);
  const count = doc.countObjects();
  let changed = 0;
  for (let i = 1; i < count; i++) {
    if (i % 50 === 0) progress(i, count, 'Compressing images');
    // decoded pictures are huge and live outside the garbage collector, so hand each one back at once
    const held: { destroy(): void }[] = [];
    const hold = <T extends { destroy(): void }>(x: T): T => {
      held.push(x);
      return x;
    };
    const ref = doc.newIndirect(i);
    let obj: mupdf.PDFObject;
    try {
      obj = ref.resolve();
      if (!ref.isStream() || obj.get('Subtype').toString() !== '/Image') continue;
    } catch {
      continue;
    }
    if (
      obj.get('ImageMask').toString() === 'true' ||
      obj.get('Mask').isArray() ||
      obj.get('BitsPerComponent').valueOf() === 1
    )
      continue;
    const filter = obj.get('Filter').toString();
    if (/JBIG2|CCITT/.test(filter)) continue;
    try {
      const rawLen = hold(ref.readRawStream()).getLength();
      if (rawLen < 6000) continue;
      const img = hold(doc.loadImage(ref));
      const w = img.getWidth(),
        h = img.getHeight();
      const shown = sizes.get(`${w}x${h}`);
      const scale = shown && shown > dpi * 1.15 ? dpi / shown : 1;
      const dw = Math.max(1, Math.round(w * scale)),
        dh = Math.max(1, Math.round(h * scale));
      let pm = hold(img.toPixmap());
      const cs = pm.getColorSpace();
      const gray = !!cs?.isGray();
      if (!gray && !cs?.isRGB()) pm = hold(pm.convertToColorSpace(RGB));
      if (pm.getAlpha()) continue;
      const comps = pm.getNumberOfComponents();
      if (comps !== 1 && comps !== 3) continue;
      if (scale < 1) {
        const small = downscale(pm.getPixels(), w, h, pm.getStride(), comps, dw, dh);
        const next = hold(new mupdf.Pixmap(gray ? GRAY : RGB, [0, 0, dw, dh], false));
        const px = next.getPixels(),
          st = next.getStride();
        for (let y = 0; y < dh; y++) px.set(small.subarray(y * dw * comps, (y + 1) * dw * comps), y * st);
        pm = next;
      }
      const jpg = pm.asJPEG(quality, false).slice();
      if (jpg.length > rawLen * 0.92) continue;
      ref.writeRawStream(jpg);
      for (const k of ['DecodeParms', 'Decode', 'Interpolate', 'Intent']) obj.delete(k);
      obj.put('Filter', doc.newName('DCTDecode'));
      obj.put('Width', dw);
      obj.put('Height', dh);
      obj.put('BitsPerComponent', 8);
      obj.put('ColorSpace', doc.newName(gray ? 'DeviceGray' : 'DeviceRGB'));
      changed++;
    } catch {
      /* keep the original image */
    } finally {
      for (const x of new Set(held)) x.destroy();
    }
  }
  return changed;
}

export function compress(
  { path, output, level }: { path: string; output: string; level: CompressLevel },
  progress: Progress,
) {
  const before = fs.statSync(path).size;
  const { dpi, quality } = LEVELS[level] ?? LEVELS.recommended;
  const bytes = readBytes(path);
  const doc = openBytes(bytes);
  const images = recompressImages(doc, dpi, quality, progress);
  progress(95, 100, 'Packing the file');
  try {
    doc.subsetFonts();
  } catch {
    /* fonts stay as they are */
  }
  const root = doc.getTrailer().get('Root');
  root.delete('PieceInfo');
  const n = doc.countPages();
  for (let i = 0; i < n; i++) {
    const p = doc.findPage(i);
    p.delete('Thumb');
    p.delete('PieceInfo');
  }
  if (level === 'extreme') removeMetadata(doc);
  let best = saveBytes(doc, SAVE_SMALL);
  doc.destroy();
  try {
    const check = openBytes(best),
      same = check.countPages() === n;
    check.destroy();
    if (!same) throw new Error('page count');
  } catch {
    best = bytes;
  }
  const already = best.length >= before * 0.99;
  fs.writeFileSync(output, already ? bytes : best);
  return { before, after: already ? before : best.length, images, already };
}

const PDFA_DEF = (part: number, title: string) => `%!
[/_objdef {icc} /type /stream /OBJ pdfmark
[{icc} << /N 3 >> /PUT pdfmark
[{icc} (%rom%iccprofiles/srgb.icc) (r) file /PUT pdfmark
[/_objdef {intent} /type /dict /OBJ pdfmark
[{intent} << /Type /OutputIntent /S /GTS_PDFA1 /DestOutputProfile {icc} /OutputConditionIdentifier (sRGB IEC61966-2.1) /Info (sRGB IEC61966-2.1) /RegistryName (http://www.color.org) >> /PUT pdfmark
[{Catalog} << /OutputIntents [ {intent} ] >> /PUT pdfmark
% PDF/A-${part} ${title}
`;

export async function toPdfA(
  { path, output, level }: { path: string; output: string; level: '1b' | '2b' | '3b' },
  progress: Progress,
) {
  const src = openPath(path);
  const total = src.countPages();
  const part = +level[0];
  const r = await ghostscript(
    { 'in.pdf': readBytes(path), 'def.ps': new TextEncoder().encode(PDFA_DEF(part, '')) },
    [
      `-dPDFA=${part}`,
      '-dBATCH',
      '-dNOPAUSE',
      '-dNOSAFER',
      '-dNOOUTERSAVE',
      '-sColorConversionStrategy=RGB',
      '-sProcessColorModel=DeviceRGB',
      '-sDEVICE=pdfwrite',
      ...(part === 1 ? ['-dCompatibilityLevel=1.4'] : ['-dCompatibilityLevel=1.7']),
      '-dPDFACompatibilityPolicy=1',
      '-dEmbedAllFonts=true',
      '-dSubsetFonts=true',
      '-dAutoRotatePages=/None',
      '-sOutputFile=out.pdf',
      'def.ps',
      'in.pdf',
    ],
    (s) => {
      const m = /^Page (\d+)/.exec(s);
      if (m) progress(+m[1], total, 'Converting pages');
    },
  );
  const data = r.read('out.pdf');
  if (r.code !== 0 || !data?.length)
    throw new UserError('pdfa', 'This PDF could not be converted to PDF/A. Try Repair PDF first.');
  if (r.log.some((l) => /not conform|reverting to normal PDF/i.test(l)))
    throw new UserError(
      'pdfa',
      `This document uses features that PDF/A-${level} does not allow. Try level 2b or 3b.`,
    );
  fs.writeFileSync(output, data);
  return { pages: total, log: r.log };
}

export { savePath };
