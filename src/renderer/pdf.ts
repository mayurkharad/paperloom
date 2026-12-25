import * as pdfjs from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useEffect, useState } from 'react';
import { baseName } from '../shared/tools';
import { AppError } from './api';

pdfjs.GlobalWorkerOptions.workerSrc = worker;
(globalThis as any).pdfjsLib = pdfjs;
export { pdfjs };
export type Doc = pdfjs.PDFDocumentProxy;

const b64 = (s: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export const fileUrl = (p: string) => `/~file/${b64(p)}/${encodeURIComponent(baseName(p))}`;
export const docOptions = (path: string) => ({
  url: new URL(fileUrl(path), location.href).href,
  disableAutoFetch: true,
  disableStream: true,
  rangeChunkSize: 262144,
  cMapUrl: '/pdfjs/cmaps/',
  cMapPacked: true,
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  wasmUrl: '/pdfjs/wasm/',
  iccUrl: '/pdfjs/iccs/',
  enableXfa: false,
  isEvalSupported: false,
});

type Entry = { task: pdfjs.PDFDocumentLoadingTask; users: number; timer?: number };
const open = new Map<string, Entry>();
/** Open a document once and share it; it closes shortly after the last user lets go. */
export function acquire(
  path: string,
  password = '',
  version = 0,
): { doc: Promise<Doc>; release: () => void } {
  const k = `${path}|${password}|${version}`;
  let e = open.get(k);
  if (!e) {
    const task = pdfjs.getDocument({ ...docOptions(path), password: password || undefined });
    task.onPassword = (_: any, why: number) => {
      task.destroy();
      const err = new AppError(
        'password',
        why === 2 ? 'That password is not right.' : 'This PDF needs a password.',
      );
      (task as any).why = err;
    };
    e = { task, users: 0 };
    open.set(k, e);
  }
  const entry = e;
  entry.users++;
  clearTimeout(entry.timer);
  let released = false;
  return {
    doc: entry.task.promise.catch((x: any) => {
      open.delete(k);
      throw (
        (entry.task as any).why ??
        new AppError(
          'damaged',
          x?.name === 'ResponseException' || x?.name === 'MissingPDFException'
            ? 'This file was moved or deleted.'
            : 'This file is damaged and cannot be shown.',
        )
      );
    }),
    release: () => {
      if (released) return;
      released = true;
      if (--entry.users === 0)
        entry.timer = window.setTimeout(() => {
          if (!entry.users) {
            open.delete(k);
            entry.task.destroy();
          }
        }, 4000);
    },
  };
}
export function usePdf(
  path?: string,
  password?: string,
  version = 0,
): { doc: Doc | null; error: AppError | null } {
  const [s, set] = useState<{ doc: Doc | null; error: AppError | null }>({ doc: null, error: null });
  useEffect(() => {
    set({ doc: null, error: null });
    if (!path) return;
    let live = true;
    const a = acquire(path, password, version);
    a.doc.then(
      (doc) => live && set({ doc, error: null }),
      (error) => live && set({ doc: null, error }),
    );
    return () => {
      live = false;
      a.release();
    };
  }, [path, password, version]);
  return s;
}

// thumbnails and page previews draw a few at a time so scrolling stays smooth
const queue: (() => Promise<void>)[] = [];
let busy = 0;
function pump() {
  while (busy < 3 && queue.length) {
    busy++;
    queue.shift()!().finally(() => {
      busy--;
      pump();
    });
  }
}
export function schedule(job: () => Promise<void>): () => void {
  queue.push(job);
  pump();
  return () => {
    const i = queue.indexOf(job);
    if (i >= 0) queue.splice(i, 1);
  };
}

export async function drawPage(
  doc: Doc,
  index: number,
  canvas: HTMLCanvasElement,
  cssWidth: number,
  rotate = 0,
  alive: () => boolean = () => true,
  over = 1,
): Promise<void> {
  const page = await doc.getPage(index + 1);
  if (!alive()) return;
  const base = page.getViewport({ scale: 1, rotation: (page.rotate + rotate) % 360 });
  const dpr = Math.min(3, (window.devicePixelRatio || 1) * over);
  let scale = (cssWidth / base.width) * dpr;
  scale = Math.min(scale, Math.sqrt(2.4e7 / (base.width * base.height)));
  const vp = page.getViewport({ scale, rotation: (page.rotate + rotate) % 360 });
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.round(vp.width));
  off.height = Math.max(1, Math.round(vp.height));
  const task = page.render({ canvas: off, viewport: vp, annotationMode: pdfjs.AnnotationMode.ENABLE });
  try {
    await task.promise;
  } catch (e: any) {
    if (e?.name !== 'RenderingCancelledException') throw e;
    return;
  }
  if (!alive()) return;
  canvas.width = off.width;
  canvas.height = off.height;
  canvas.getContext('2d')!.drawImage(off, 0, 0);
}
