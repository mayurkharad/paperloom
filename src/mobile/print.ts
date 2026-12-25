import fs from './shims/fs.ts';
import path from './shims/path.ts';
import { mupdf, openBytes, savePath } from '../engine/mu.ts';
import { ask } from './ask.ts';
import { ToolError } from './engine.ts';

export type Sheet = { w: number; h: number; html: string };
export type WebOptions = {
  size: 'a4' | 'letter' | 'a3' | 'legal' | 'long';
  landscape: boolean;
  margin: number;
  width: number;
  background: boolean;
};
const wrap = async <T>(p: Promise<T>): Promise<T> => {
  try {
    return await p;
  } catch (e: any) {
    throw new ToolError(e.code ?? 'internal', e.message);
  }
};

/** Draw sheets of our own markup into a PDF, one page each. Android prints one paper size at a time. */
export async function printSheets(sheets: Sheet[], output: string, _tmp: string, script = ''): Promise<void> {
  const sizes = new Map<string, number[]>();
  sheets.forEach((s, i) => {
    const k = `${s.w.toFixed(2)}x${s.h.toFixed(2)}`;
    sizes.set(k, [...(sizes.get(k) ?? []), i]);
  });
  const where: { doc: mupdf.PDFDocument; page: number }[] = [];
  for (const list of sizes.values()) {
    const { w, h } = sheets[list[0]];
    const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>@page{margin:0;size:${w}pt ${h}pt}*{box-sizing:border-box}html,body{margin:0;padding:0}section{position:relative;overflow:hidden;contain:strict;width:${w}pt;height:${h}pt;break-after:page;break-inside:avoid;-webkit-print-color-adjust:exact;print-color-adjust:exact}section:last-child{break-after:auto}</style>${list.map((i) => `<section>${sheets[i].html}</section>`).join('')}${script ? `<script>${script}</script>` : ''}`;
    const { bytes } = await wrap(ask<{ bytes: Uint8Array }>('html-pdf', { html, w, h }));
    const doc = openBytes(bytes);
    if (doc.countPages() < list.length) throw new ToolError('internal', 'The page could not be drawn.');
    list.forEach((i, page) => (where[i] = { doc, page }));
  }
  if (sizes.size === 1) return savePath(where[0].doc, output);
  const all = new mupdf.PDFDocument();
  where.forEach(({ doc, page }, i) => all.graftPage(i, doc, page));
  savePath(all, output);
}

const PAPER = { a4: [595.28, 841.89], letter: [612, 792], a3: [841.89, 1190.55], legal: [612, 1008] };
/** Save a web address or a local HTML file as PDF. */
export async function webToPdf(
  target: string,
  output: string,
  o: WebOptions,
  stage: (s: string) => void,
): Promise<{ title: string }> {
  stage('Opening the page');
  const [w, h] = o.size === 'long' ? [0, 0] : PAPER[o.size];
  const isFile = !/^https?:\/\//i.test(target);
  const r = await wrap(
    ask<{ bytes: Uint8Array; title: string }>('html-pdf', {
      ...(isFile ? { html: fs.readFileSync(target, 'utf8') } : { url: target }),
      w: o.landscape ? h : w,
      h: o.landscape ? w : h,
      long: o.size === 'long',
      width: o.width,
      margin: o.margin,
      plain: !o.background,
      web: true,
    }),
  );
  fs.writeFileSync(output, r.bytes);
  return { title: r.title };
}

/** Decode formats the PDF engine cannot read (WebP, AVIF, SVG) with the browser. */
export async function rasterize(file: string, output: string): Promise<void> {
  const ext = path.extname(file).slice(1).toLowerCase();
  const png = await ask<Uint8Array | null>('picture', {
    bytes: fs.readFileSync(file),
    mime: ext === 'svg' ? 'image/svg+xml' : `image/${ext}`,
  });
  if (!png) throw new ToolError('image', `“${path.basename(file)}” could not be read as an image.`);
  fs.writeFileSync(output, png);
}
