import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { openPath, openBytes, savePath, GRAY, UserError, type Progress } from './mu.ts';
import { stamp } from './overlay.ts';
import { eraseRules } from './scan-page.ts';

const require = createRequire(import.meta.url);

/** Pages whose content is mostly a picture and which carry little or no text. */
export function scannedPages({ path: p }: { path: string }): { scanned: number[]; pages: number } {
  const doc = openPath(p);
  const scanned: number[] = [];
  const n = doc.countPages();
  for (let i = 0; i < n; i++) {
    const page = doc.loadPage(i);
    const chars = page.toStructuredText('').asText().replace(/\s/g, '').length;
    if (chars > 25) continue;
    const b = page.getBounds();
    let cover = 0;
    page.toStructuredText('preserve-images').walk({
      onImageBlock(r: any) {
        cover +=
          Math.max(0, Math.min(b[2], r[2]) - Math.max(b[0], r[0])) *
          Math.max(0, Math.min(b[3], r[3]) - Math.max(b[1], r[1]));
      },
    } as any);
    if (cover > (b[2] - b[0]) * (b[3] - b[1]) * 0.35) scanned.push(i);
  }
  return { scanned, pages: n };
}

export async function ocr(
  {
    path: src,
    output,
    langs,
    langDir,
    pages,
    force,
  }: { path: string; output: string; langs: string[]; langDir: string; pages?: number[]; force?: boolean },
  progress: Progress,
) {
  // recognition runs in worker threads, which need the real files rather than the packed copy
  const { createWorker, createScheduler } = require(
    require.resolve('tesseract.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'),
  );
  const doc = openPath(src);
  const n = doc.countPages();
  let todo = pages ?? Array.from({ length: n }, (_, i) => i);
  if (!force)
    todo = todo.filter((i) => doc.loadPage(i).toStructuredText('').asText().replace(/\s/g, '').length < 25);
  if (!todo.length) {
    fs.copyFileSync(src, output);
    return { recognised: 0, skipped: n, confidence: 100, words: 0 };
  }
  for (const l of langs)
    if (!fs.existsSync(path.join(langDir, `${l}.traineddata.gz`)))
      throw new UserError('language', `The ${l} language pack is not installed yet.`);
  const count = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2), todo.length));
  progress(0, todo.length, 'Starting text recognition');
  const scheduler = createScheduler();
  const workers: any[] = [];
  let done = 0,
    conf = 0,
    words = 0;
  try {
    const failed: string[] = [];
    for (let i = 0; i < count; i++) {
      const w = await createWorker(langs, 1, {
        langPath: langDir,
        gzip: true,
        cacheMethod: 'none',
        logger: () => {},
        errorHandler: (e: any) => failed.push(String(e)),
      });
      workers.push(w);
      scheduler.addWorker(w);
    }
    let next = 0;
    await Promise.all(
      workers.map(async () => {
        while (next < todo.length) {
          const i = todo[next++];
          const page = doc.loadPage(i);
          const b = page.getBounds();
          const longest = Math.max(b[2] - b[0], b[3] - b[1]);
          const dpi = Math.max(72, Math.min(300, (5200 / longest) * 72));
          const pm = page.toPixmap([dpi / 72, 0, 0, dpi / 72, 0, 0], GRAY, false, true);
          eraseRules(pm, dpi / 72);
          pm.setResolution(Math.round(dpi), Math.round(dpi));
          const png = Buffer.from(pm.asPNG());
          pm.destroy();
          const { data } = await scheduler.addJob(
            'recognize',
            png,
            { pdfTextOnly: true, pdfTitle: '' },
            { pdf: true, text: true, blocks: false },
          );
          if (data.text?.trim() && data.pdf) {
            stamp(doc, openBytes(new Uint8Array(data.pdf)), [{ page: i, from: 0 }], false);
            words += data.text.trim().split(/\s+/).length;
            conf += data.confidence;
          }
          done++;
          progress(done, todo.length, `Reading page ${i + 1}`);
        }
      }),
    );
  } finally {
    await scheduler.terminate().catch(() => {});
  }
  savePath(doc, output);
  return {
    recognised: todo.length,
    skipped: n - todo.length,
    words,
    confidence: Math.round(conf / Math.max(1, todo.length)),
  };
}
