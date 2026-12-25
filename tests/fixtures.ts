import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/** A folder for one test run, removed when the process ends. */
export function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paperloom-test-'));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  return (name: string) => path.join(dir, name);
}

const PARAGRAPH = [
  'The harbour office keeps a daily ledger of arrivals and departures.',
  'Each entry is checked twice before the evening bell.',
  'Any difference is written in the margin by the clerk who found it.',
];

/** A text document whose pages each carry a title, a paragraph and an account number. */
export async function textPdf(file: string, pages = 3, title = 'Ledger', head = '') {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const plain = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([595, 842]);
    if (head) page.drawText(head, { x: 60, y: 812, size: 8, font: plain });
    page.drawText(`${title} page ${i}`, { x: 60, y: 770, size: 24, font: bold });
    PARAGRAPH.forEach((line, n) => page.drawText(line, { x: 60, y: 720 - n * 18, size: 12, font: plain }));
    page.drawText(`Account no. 4417-22${i}`, { x: 60, y: 640, size: 12, font: plain });
  }
  fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
  return file;
}

export async function linesPdf(file: string, lines: string[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  lines.forEach((line, i) => page.drawText(line, { x: 60, y: 760 - i * 18, size: 12, font }));
  fs.writeFileSync(file, await doc.save());
  return file;
}

/** A paper form as people really make them: labels, rules and boxes, but no fields. */
export async function paperFormPdf(file: string) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText('Name: ______________________', { x: 60, y: 700, size: 12, font });
  page.drawRectangle({ x: 60, y: 600, width: 12, height: 12, borderWidth: 1, borderColor: rgb(0, 0, 0) });
  page.drawText('I accept the terms', { x: 80, y: 602, size: 12, font });
  fs.writeFileSync(file, await doc.save());
  return file;
}

export async function wordFile(file: string, times = 1) {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ text: 'Harbour report', heading: HeadingLevel.HEADING_1 }),
          ...Array(times)
            .fill(PARAGRAPH)
            .flat()
            .map((t) => new Paragraph({ children: [new TextRun(t)] })),
        ],
      },
    ],
  });
  fs.writeFileSync(file, await Packer.toBuffer(doc));
  return file;
}
