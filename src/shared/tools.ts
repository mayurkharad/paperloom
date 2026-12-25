import { PHONE } from './phone.ts';

/** The groups on the home screen. */
export type Category = 'to' | 'from' | 'pages' | 'mark' | 'care' | 'guard' | 'read';
export type ToolId =
  | 'merge'
  | 'split'
  | 'remove'
  | 'extract'
  | 'organize'
  | 'scan'
  | 'compress'
  | 'repair'
  | 'ocr'
  | 'image-to-pdf'
  | 'word-to-pdf'
  | 'ppt-to-pdf'
  | 'excel-to-pdf'
  | 'html-to-pdf'
  | 'pdf-to-image'
  | 'pdf-to-word'
  | 'pdf-to-ppt'
  | 'pdf-to-excel'
  | 'pdf-to-pdfa'
  | 'pdf-to-markdown'
  | 'rotate'
  | 'numbers'
  | 'watermark'
  | 'crop'
  | 'edit'
  | 'forms'
  | 'unlock'
  | 'protect'
  | 'sign'
  | 'redact'
  | 'compare'
  | 'summarize'
  | 'translate';
export type Tool = {
  id: ToolId;
  name: string;
  blurb: string;
  cat: Category;
  accept: string[];
  multi: boolean;
  min?: number;
  verb: string;
  words: string;
};

export const PDF = ['pdf'];
export const IMAGES = [
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'bmp',
  'tif',
  'tiff',
  'heic',
  'heif',
  'avif',
  'svg',
];
export const WORD = ['docx', 'doc', 'odt', 'rtf', 'txt', 'docm', 'dotx'];
export const SLIDES = ['pptx', 'ppt', 'odp', 'ppsx', 'pptm'];
export const SHEETS = ['xlsx', 'xls', 'ods', 'csv', 'xlsm'];

export const CATEGORIES: { id: Category; name: string }[] = [
  { id: 'pages', name: 'Organize' },
  { id: 'care', name: 'Optimize' },
  { id: 'to', name: 'Convert to PDF' },
  { id: 'from', name: 'Convert from PDF' },
  { id: 'mark', name: 'Edit' },
  { id: 'guard', name: 'Security' },
  { id: 'read', name: 'Review' },
];

const EVERY: Tool[] = [
  {
    id: 'merge',
    name: 'Merge PDF',
    blurb: 'Combine files in any order',
    cat: 'pages',
    accept: PDF,
    multi: true,
    min: 2,
    verb: 'Merge PDF',
    words: 'pdf merge combine join together',
  },
  {
    id: 'split',
    name: 'Split PDF',
    blurb: 'Separate one PDF into several files',
    cat: 'pages',
    accept: PDF,
    multi: false,
    verb: 'Split PDF',
    words: 'pdf split separate divide size range',
  },
  {
    id: 'organize',
    name: 'Organize PDF',
    blurb: 'Reorder, rotate, add or delete pages',
    cat: 'pages',
    accept: PDF,
    multi: true,
    verb: 'Save PDF',
    words: 'pdf organize sort reorder rearrange arrange blank insert',
  },
  {
    id: 'extract',
    name: 'Extract pages',
    blurb: 'Save selected pages as a new PDF',
    cat: 'pages',
    accept: PDF,
    multi: false,
    verb: 'Extract pages',
    words: 'pdf extract pull take select',
  },
  {
    id: 'remove',
    name: 'Remove pages',
    blurb: 'Delete pages you don’t need',
    cat: 'pages',
    accept: PDF,
    multi: false,
    verb: 'Remove pages',
    words: 'pdf remove delete drop cut',
  },
  {
    id: 'rotate',
    name: 'Rotate PDF',
    blurb: 'Rotate all pages or only some',
    cat: 'pages',
    accept: PDF,
    multi: true,
    verb: 'Rotate PDF',
    words: 'pdf rotate turn orientation',
  },
  {
    id: 'edit',
    name: 'Edit PDF',
    blurb: 'Change text, draw, add images',
    cat: 'mark',
    accept: PDF,
    multi: false,
    verb: 'Save changes',
    words: 'pdf edit annotate text draw write highlight',
  },
  {
    id: 'sign',
    name: 'Sign PDF',
    blurb: 'Draw, type or use a certificate',
    cat: 'mark',
    accept: PDF,
    multi: false,
    verb: 'Sign PDF',
    words: 'pdf signature initials certificate',
  },
  {
    id: 'forms',
    name: 'PDF forms',
    blurb: 'Fill in or create form fields',
    cat: 'mark',
    accept: PDF,
    multi: false,
    verb: 'Save form',
    words: 'pdf fill fields checkbox create',
  },
  {
    id: 'numbers',
    name: 'Page numbers',
    blurb: 'Choose position, style and range',
    cat: 'mark',
    accept: PDF,
    multi: true,
    verb: 'Add page numbers',
    words: 'pdf page numbers numbering footer pagination',
  },
  {
    id: 'watermark',
    name: 'Watermark',
    blurb: 'Add text or a logo to every page',
    cat: 'mark',
    accept: PDF,
    multi: true,
    verb: 'Add watermark',
    words: 'pdf stamp logo confidential',
  },
  {
    id: 'crop',
    name: 'Crop PDF',
    blurb: 'Trim margins or select an area',
    cat: 'mark',
    accept: PDF,
    multi: false,
    verb: 'Crop PDF',
    words: 'pdf crop margins cut',
  },
  {
    id: 'compress',
    name: 'Compress PDF',
    blurb: 'Reduce file size, keep the quality',
    cat: 'care',
    accept: PDF,
    multi: true,
    verb: 'Compress PDF',
    words: 'pdf compress reduce shrink size small optimize',
  },
  {
    id: 'ocr',
    name: 'OCR PDF',
    blurb: 'Make scanned text searchable',
    cat: 'care',
    accept: PDF,
    multi: true,
    verb: 'Recognize text',
    words: 'pdf ocr text recognition recognize scan searchable',
  },
  {
    id: 'repair',
    name: 'Repair PDF',
    blurb: 'Recover data from a damaged PDF',
    cat: 'care',
    accept: PDF,
    multi: true,
    verb: 'Repair PDF',
    words: 'pdf fix broken corrupt damaged recover',
  },
  {
    id: 'protect',
    name: 'Protect PDF',
    blurb: 'Encrypt with a password',
    cat: 'guard',
    accept: PDF,
    multi: true,
    verb: 'Protect PDF',
    words: 'pdf protect encrypt add password lock secure',
  },
  {
    id: 'unlock',
    name: 'Unlock PDF',
    blurb: 'Remove a password you know',
    cat: 'guard',
    accept: PDF,
    multi: true,
    verb: 'Unlock PDF',
    words: 'pdf unlock decrypt password restrictions',
  },
  {
    id: 'redact',
    name: 'Redact PDF',
    blurb: 'Permanently remove private content',
    cat: 'guard',
    accept: PDF,
    multi: false,
    verb: 'Redact PDF',
    words: 'pdf redact black out hide censor private remove',
  },
  {
    id: 'compare',
    name: 'Compare PDF',
    blurb: 'See the changes between two versions',
    cat: 'read',
    accept: PDF,
    multi: true,
    min: 2,
    verb: 'Compare',
    words: 'pdf compare diff difference changes',
  },
  {
    id: 'summarize',
    name: 'Summarize PDF',
    blurb: 'Key points with page links',
    cat: 'read',
    accept: PDF,
    multi: false,
    verb: 'Summarize',
    words: 'pdf ai summary key points',
  },
  {
    id: 'translate',
    name: 'Translate PDF',
    blurb: 'Change the language, keep the layout',
    cat: 'read',
    accept: PDF,
    multi: true,
    verb: 'Translate PDF',
    words: 'pdf language spanish french ai',
  },
  {
    id: 'scan',
    name: 'Scan to PDF',
    blurb: PHONE ? 'Use your camera or photos' : 'Use your phone, webcam or photos',
    cat: 'to',
    accept: IMAGES,
    multi: true,
    verb: 'Create PDF',
    words: 'pdf scan camera phone photo document',
  },
  {
    id: 'word-to-pdf',
    name: 'Word to PDF',
    blurb: 'DOC, DOCX, ODT, RTF, TXT',
    cat: 'to',
    accept: WORD,
    multi: true,
    verb: 'Convert to PDF',
    words: 'pdf docx doc document convert',
  },
  {
    id: 'ppt-to-pdf',
    name: 'PowerPoint to PDF',
    blurb: 'PPT, PPTX, ODP',
    cat: 'to',
    accept: SLIDES,
    multi: true,
    verb: 'Convert to PDF',
    words: 'pdf slides presentation pptx convert',
  },
  {
    id: 'excel-to-pdf',
    name: 'Excel to PDF',
    blurb: 'XLS, XLSX, ODS, CSV',
    cat: 'to',
    accept: SHEETS,
    multi: true,
    verb: 'Convert to PDF',
    words: 'pdf spreadsheet xlsx csv sheet convert',
  },
  {
    id: 'image-to-pdf',
    name: 'Image to PDF',
    blurb: 'JPG, PNG, HEIC, TIFF and more',
    cat: 'to',
    accept: IMAGES,
    multi: true,
    verb: 'Convert to PDF',
    words: 'pdf image picture photo jpg jpeg png heic convert',
  },
  {
    id: 'html-to-pdf',
    name: 'HTML to PDF',
    blurb: 'Convert a web page or HTML file',
    cat: 'to',
    accept: ['html', 'htm'],
    multi: true,
    verb: 'Convert to PDF',
    words: 'pdf html web page website url link convert',
  },
  {
    id: 'pdf-to-word',
    name: 'PDF to Word',
    blurb: 'Convert to an editable DOCX',
    cat: 'from',
    accept: PDF,
    multi: true,
    verb: 'Convert to Word',
    words: 'pdf docx doc editable convert',
  },
  {
    id: 'pdf-to-ppt',
    name: 'PDF to PowerPoint',
    blurb: 'Convert to editable slides',
    cat: 'from',
    accept: PDF,
    multi: true,
    verb: 'Convert to PowerPoint',
    words: 'pdf pptx slides convert',
  },
  {
    id: 'pdf-to-excel',
    name: 'PDF to Excel',
    blurb: 'Extract tables to a spreadsheet',
    cat: 'from',
    accept: PDF,
    multi: true,
    verb: 'Convert to Excel',
    words: 'pdf xlsx table spreadsheet convert',
  },
  {
    id: 'pdf-to-image',
    name: 'PDF to Image',
    blurb: 'Save pages as JPG or PNG',
    cat: 'from',
    accept: PDF,
    multi: true,
    verb: 'Convert to images',
    words: 'pdf jpg jpeg png image picture export convert',
  },
  {
    id: 'pdf-to-markdown',
    name: 'PDF to Markdown',
    blurb: 'Text with headings and tables',
    cat: 'from',
    accept: PDF,
    multi: true,
    verb: 'Convert to Markdown',
    words: 'pdf md text plain convert',
  },
  {
    id: 'pdf-to-pdfa',
    name: 'PDF to PDF/A',
    blurb: 'Convert for long-term archiving',
    cat: 'from',
    accept: PDF,
    multi: true,
    verb: 'Convert to PDF/A',
    words: 'pdf pdfa archive iso standard convert',
  },
];
/** Turning Office files into PDF needs more memory than a phone gives one app. */
const HEAVY = ['word-to-pdf', 'ppt-to-pdf', 'excel-to-pdf'];
export const TOOLS = PHONE ? EVERY.filter((t) => !HEAVY.includes(t.id)) : EVERY;
export const toolById = (id: string) => TOOLS.find((t) => t.id === id)!;
export const extOf = (p: string) => (/\.([^.\\/]+)$/.exec(p)?.[1] ?? '').toLowerCase();
export const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
export const stem = (p: string) => baseName(p).replace(/\.[^.]+$/, '');

/** "1-3, 7, 10-" to zero-based page indexes, or an error for the person typing. */
export function parsePages(text: string, total: number): { pages: number[]; error?: string } {
  const pages: number[] = [];
  for (const part of text.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)?(?:([-–])(\d+)?)?$/.exec(part);
    if (!m || (!m[1] && !m[3])) return { pages: [], error: `“${part}” is not a page or range.` };
    const a = m[1] ? +m[1] : 1,
      b = m[2] ? (m[3] ? +m[3] : total) : a;
    if (a < 1 || b < 1 || a > total || b > total)
      return { pages: [], error: `This file has pages 1 to ${total}.` };
    for (let i = a; a <= b ? i <= b : i >= b; i += a <= b ? 1 : -1) pages.push(i - 1);
  }
  return { pages };
}
export function formatPages(pages: number[]): string {
  const s = [...pages].sort((a, b) => a - b),
    out: string[] = [];
  for (let i = 0; i < s.length;) {
    let j = i;
    while (s[j + 1] === s[j] + 1) j++;
    out.push(i === j ? `${s[i] + 1}` : `${s[i] + 1}-${s[j] + 1}`);
    i = j + 1;
  }
  return out.join(', ');
}
