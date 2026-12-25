/** 'to' and 'from' are the two directions of the converter; the rest are the groups in the tool index. */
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
  { id: 'pages', name: 'Pages' },
  { id: 'mark', name: 'Write and mark' },
  { id: 'care', name: 'Tidy up' },
  { id: 'guard', name: 'Keep private' },
  { id: 'read', name: 'Read closely' },
  { id: 'to', name: 'Make a PDF' },
  { id: 'from', name: 'Turn a PDF into' },
];

export const TOOLS: Tool[] = [
  {
    id: 'merge',
    name: 'Combine files',
    blurb: 'Several PDFs become one',
    cat: 'pages',
    accept: PDF,
    multi: true,
    min: 2,
    verb: 'Combine',
    words: 'pdf merge combine join together',
  },
  {
    id: 'split',
    name: 'Split a file',
    blurb: 'One PDF becomes several',
    cat: 'pages',
    accept: PDF,
    multi: false,
    verb: 'Split',
    words: 'pdf split separate divide size range',
  },
  {
    id: 'organize',
    name: 'Rearrange pages',
    blurb: 'Drag pages into a new order',
    cat: 'pages',
    accept: PDF,
    multi: true,
    verb: 'Save new order',
    words: 'pdf organize sort reorder arrange blank insert',
  },
  {
    id: 'extract',
    name: 'Pick out pages',
    blurb: 'Copy chosen pages to a new file',
    cat: 'pages',
    accept: PDF,
    multi: false,
    verb: 'Save these pages',
    words: 'pdf extract pull take select',
  },
  {
    id: 'remove',
    name: 'Delete pages',
    blurb: 'Drop the ones you don’t need',
    cat: 'pages',
    accept: PDF,
    multi: false,
    verb: 'Delete pages',
    words: 'pdf remove drop cut',
  },
  {
    id: 'rotate',
    name: 'Turn pages',
    blurb: 'Set sideways pages upright',
    cat: 'pages',
    accept: PDF,
    multi: true,
    verb: 'Save turned pages',
    words: 'pdf rotate orientation',
  },
  {
    id: 'crop',
    name: 'Trim margins',
    blurb: 'Cut pages down to size',
    cat: 'pages',
    accept: PDF,
    multi: false,
    verb: 'Trim',
    words: 'pdf crop margins cut',
  },
  {
    id: 'edit',
    name: 'Edit a PDF',
    blurb: 'Rewrite text, draw, add pictures',
    cat: 'mark',
    accept: PDF,
    multi: false,
    verb: 'Save changes',
    words: 'pdf edit annotate text draw write highlight',
  },
  {
    id: 'sign',
    name: 'Sign',
    blurb: 'By hand, typed or with a certificate',
    cat: 'mark',
    accept: PDF,
    multi: false,
    verb: 'Sign',
    words: 'pdf signature initials certificate',
  },
  {
    id: 'forms',
    name: 'Forms',
    blurb: 'Fill one in, or build your own',
    cat: 'mark',
    accept: PDF,
    multi: false,
    verb: 'Save form',
    words: 'pdf fill fields checkbox create',
  },
  {
    id: 'numbers',
    name: 'Number pages',
    blurb: 'In any corner and style',
    cat: 'mark',
    accept: PDF,
    multi: true,
    verb: 'Add numbers',
    words: 'pdf page numbers numbering footer pagination',
  },
  {
    id: 'watermark',
    name: 'Watermark',
    blurb: 'Lay text or a logo over pages',
    cat: 'mark',
    accept: PDF,
    multi: true,
    verb: 'Add watermark',
    words: 'pdf stamp logo confidential',
  },
  {
    id: 'compress',
    name: 'Make smaller',
    blurb: 'Shrink a file so it’s easy to send',
    cat: 'care',
    accept: PDF,
    multi: true,
    verb: 'Make smaller',
    words: 'pdf compress reduce shrink size small optimize',
  },
  {
    id: 'ocr',
    name: 'Make searchable',
    blurb: 'Read the text in scanned pages',
    cat: 'care',
    accept: PDF,
    multi: true,
    verb: 'Recognize text',
    words: 'pdf ocr text recognition scan searchable',
  },
  {
    id: 'repair',
    name: 'Repair',
    blurb: 'Rescue a file that won’t open',
    cat: 'care',
    accept: PDF,
    multi: true,
    verb: 'Repair',
    words: 'pdf fix broken corrupt damaged recover',
  },
  {
    id: 'protect',
    name: 'Add a password',
    blurb: 'Lock a file with strong encryption',
    cat: 'guard',
    accept: PDF,
    multi: true,
    verb: 'Lock',
    words: 'pdf protect encrypt password lock secure',
  },
  {
    id: 'unlock',
    name: 'Remove a password',
    blurb: 'When you know it and no longer need it',
    cat: 'guard',
    accept: PDF,
    multi: true,
    verb: 'Unlock',
    words: 'pdf unlock decrypt password restrictions',
  },
  {
    id: 'redact',
    name: 'Black out details',
    blurb: 'Gone for good, not just covered',
    cat: 'guard',
    accept: PDF,
    multi: false,
    verb: 'Black out',
    words: 'pdf redact hide censor private remove',
  },
  {
    id: 'compare',
    name: 'Compare versions',
    blurb: 'See what changed, side by side',
    cat: 'read',
    accept: PDF,
    multi: true,
    min: 2,
    verb: 'Compare',
    words: 'pdf compare diff difference changes',
  },
  {
    id: 'summarize',
    name: 'Summarize',
    blurb: 'Key points with page links',
    cat: 'read',
    accept: PDF,
    multi: false,
    verb: 'Summarize',
    words: 'pdf ai summary key points',
  },
  {
    id: 'translate',
    name: 'Translate',
    blurb: 'Another language, same layout',
    cat: 'read',
    accept: PDF,
    multi: true,
    verb: 'Translate',
    words: 'pdf language spanish french ai',
  },
  {
    id: 'scan',
    name: 'Scan paper',
    blurb: 'With your phone, webcam or photos',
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
    verb: 'Create PDF',
    words: 'pdf docx doc document convert',
  },
  {
    id: 'ppt-to-pdf',
    name: 'PowerPoint to PDF',
    blurb: 'PPT, PPTX, ODP',
    cat: 'to',
    accept: SLIDES,
    multi: true,
    verb: 'Create PDF',
    words: 'pdf slides presentation pptx convert',
  },
  {
    id: 'excel-to-pdf',
    name: 'Excel to PDF',
    blurb: 'XLS, XLSX, ODS, CSV',
    cat: 'to',
    accept: SHEETS,
    multi: true,
    verb: 'Create PDF',
    words: 'pdf spreadsheet xlsx csv sheet convert',
  },
  {
    id: 'image-to-pdf',
    name: 'Pictures to PDF',
    blurb: 'JPG, PNG, HEIC, TIFF and more',
    cat: 'to',
    accept: IMAGES,
    multi: true,
    verb: 'Create PDF',
    words: 'pdf image photo jpg jpeg png heic convert',
  },
  {
    id: 'html-to-pdf',
    name: 'Web page to PDF',
    blurb: 'From an address or a saved page',
    cat: 'to',
    accept: ['html', 'htm'],
    multi: true,
    verb: 'Create PDF',
    words: 'pdf html website url link convert',
  },
  {
    id: 'pdf-to-word',
    name: 'PDF to Word',
    blurb: 'A document you can edit',
    cat: 'from',
    accept: PDF,
    multi: true,
    verb: 'Create Word file',
    words: 'pdf docx doc editable convert',
  },
  {
    id: 'pdf-to-ppt',
    name: 'PDF to PowerPoint',
    blurb: 'Slides you can edit',
    cat: 'from',
    accept: PDF,
    multi: true,
    verb: 'Create slides',
    words: 'pdf pptx slides convert',
  },
  {
    id: 'pdf-to-excel',
    name: 'PDF to Excel',
    blurb: 'Tables land in real cells',
    cat: 'from',
    accept: PDF,
    multi: true,
    verb: 'Create spreadsheet',
    words: 'pdf xlsx table spreadsheet convert',
  },
  {
    id: 'pdf-to-image',
    name: 'PDF to pictures',
    blurb: 'Whole pages, or the images inside',
    cat: 'from',
    accept: PDF,
    multi: true,
    verb: 'Create pictures',
    words: 'pdf jpg jpeg png image export convert',
  },
  {
    id: 'pdf-to-markdown',
    name: 'PDF to Markdown',
    blurb: 'Plain text that keeps its headings and tables',
    cat: 'from',
    accept: PDF,
    multi: true,
    verb: 'Create Markdown',
    words: 'pdf md text plain convert',
  },
  {
    id: 'pdf-to-pdfa',
    name: 'PDF to archive copy',
    blurb: 'PDF/A, made to be kept for decades',
    cat: 'from',
    accept: PDF,
    multi: true,
    verb: 'Create archive copy',
    words: 'pdf pdfa archive iso standard convert',
  },
];
/** Short label for a converter button: “Word”, “Pictures”, “Archive copy”. */
export const shortName = (t: Tool) => {
  const s = t.name.replace(/ to PDF$|^PDF to /, '');
  return s[0].toUpperCase() + s.slice(1);
};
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
