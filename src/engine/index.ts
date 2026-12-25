import * as structure from './structure.ts';
import * as optimize from './optimize.ts';
import * as images from './images.ts';
import * as over from './overlay.ts';
import * as office from './export-office.ts';
import * as ocr from './ocr.ts';
import * as forms from './forms.ts';
import * as content from './content.ts';
import * as seal from './seal.ts';
import * as translate from './translate.ts';
import { UserError } from './mu.ts';

const ops: Record<string, (args: any, progress: any) => any> = {
  info: structure.info,
  normalize: structure.normalize,
  merge: structure.merge,
  pickPages: structure.pickPages,
  splitBySize: structure.splitBySize,
  organize: structure.organize,
  rotate: structure.rotate,
  crop: structure.crop,
  protect: structure.protect,
  unlock: structure.unlock,
  repair: structure.repair,
  compress: optimize.compress,
  toPdfA: optimize.toPdfA,
  imagesToPdf: images.imagesToPdf,
  pdfToImages: images.pdfToImages,
  extractImages: images.extractImages,
  renderPage: images.renderPage,
  overlay: over.overlay,
  findText: over.findText,
  redact: over.redact,
  toDocx: office.toDocx,
  toXlsx: office.toXlsx,
  toPptx: office.toPptx,
  toMarkdown: office.toMarkdown,
  scannedPages: ocr.scannedPages,
  ocr: ocr.ocr,
  readFields: forms.readFields,
  fillFields: forms.fillFields,
  addFields: forms.addFields,
  detectFields: forms.detectFields,
  editableText: content.editableText,
  paragraphs: content.paragraphs,
  text: content.text,
  summarize: content.summarize,
  compare: content.compare,
  compareReport: content.compareReport,
  setMetadata: content.setMetadata,
  sign: seal.sign,
  makeIdentity: seal.makeIdentity,
  verify: seal.verify,
  translate: translate.translate,
};

export async function run(op: string, args: any, progress: (d: number, t: number, label?: string) => void) {
  const fn = ops[op];
  if (!fn) throw new Error(`Unknown engine operation: ${op}`);
  return await fn(args, progress);
}

/** What to tell the app about a failure: our own wording when there is one, and whether memory ran out. */
export function describe(err: any): { code: string; message: string; detail: string } {
  const known = err instanceof UserError,
    detail = String(err?.stack ?? err);
  const full =
    !known &&
    /malloc[^\n]*failed|out of memory|cannot enlarge memory|array buffer allocation failed/i.test(detail);
  return {
    code: known ? err.code : full ? 'too-large' : 'internal',
    message: known
      ? err.message
      : full
        ? 'This file is too large to process in one go. Split it into parts and try again.'
        : '',
    detail,
  };
}

// Inside the app this file is a utility process; under plain Node it is just a module.
const port = typeof process === 'undefined' ? null : (process as any).parentPort;
if (port) {
  port.on('message', async (e: any) => {
    const { id, op, args } = e.data;
    let last = 0;
    try {
      const result = await run(op, args, (done, total, label) => {
        const now = Date.now();
        if (now - last > 60 || done >= total) {
          last = now;
          port.postMessage({ id, type: 'progress', done, total, label });
        }
      });
      port.postMessage({ id, type: 'done', result });
    } catch (err: any) {
      port.postMessage({ id, type: 'error', ...describe(err) });
    }
  });
}
