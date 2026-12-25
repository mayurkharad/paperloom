import type { FC } from 'react';
import type { ToolId } from '../../shared/tools';
import { Compare } from './Compare';
import type { Ctx } from './core';
import {
  Compress,
  Images,
  Numbers,
  Ocr,
  Office,
  Pdfa,
  Protect,
  Repair,
  ToExcel,
  ToImage,
  ToMarkdown,
  ToPpt,
  ToWord,
  Translate,
  Unlock,
  Watermark,
  Web,
} from './convert';
import { Edit } from './Editor';
import { Crop, Forms, Redact } from './marks';
import { numberDefaults, watermarkDefaults, webDefaults } from './options';
import { Extract, Merge, Organize, Remove, Rotate, Split } from './pages';
import { ScanTool } from './Scan';
import { Sign } from './Sign';
import { Summarize } from './Summarize';

type Screen = { Body: FC<{ c: Ctx }>; defaults: any; doing?: string; noFiles?: boolean; quiet?: boolean };
const letter = /^(en-US|en-CA|es-MX|fil)/.test(navigator.language) ? 'letter' : 'a4';
const img = { size: 'fit', orientation: 'auto', margin: 0, separate: false };
export const SCREENS: Record<ToolId, Screen> = {
  merge: { Body: Merge, defaults: { bookmarks: true }, doing: 'Merging your files' },
  split: {
    Body: Split,
    defaults: { mode: 'ranges', every: 1, limitMB: 5, mergeRanges: false },
    doing: 'Splitting your file',
  },
  remove: { Body: Remove, defaults: {}, doing: 'Removing pages' },
  extract: { Body: Extract, defaults: { separate: false }, doing: 'Extracting pages' },
  organize: { Body: Organize, defaults: {}, doing: 'Putting pages in order' },
  scan: {
    Body: ScanTool,
    defaults: { size: letter, look: 'clean', read: true, langs: ['eng'] },
    noFiles: true,
    doing: 'Creating your PDF',
  },
  compress: { Body: Compress, defaults: { level: 'recommended' }, doing: 'Compressing' },
  repair: { Body: Repair, defaults: {}, doing: 'Repairing' },
  ocr: { Body: Ocr, defaults: { langs: ['eng'], force: false }, doing: 'Recognizing text' },
  'image-to-pdf': { Body: Images, defaults: img, doing: 'Creating your PDF' },
  'word-to-pdf': { Body: Office, defaults: {}, doing: 'Converting to PDF' },
  'ppt-to-pdf': { Body: Office, defaults: {}, doing: 'Converting to PDF' },
  'excel-to-pdf': { Body: Office, defaults: {}, doing: 'Converting to PDF' },
  'html-to-pdf': {
    Body: Web,
    defaults: { ...webDefaults, size: letter },
    noFiles: true,
    doing: 'Saving the page',
  },
  'pdf-to-image': {
    Body: ToImage,
    defaults: { mode: 'pages', format: 'jpg', dpi: 150 },
    doing: 'Creating images',
  },
  'pdf-to-word': { Body: ToWord, defaults: { ocr: true, langs: ['eng'] }, doing: 'Converting to Word' },
  'pdf-to-ppt': { Body: ToPpt, defaults: { ocr: true, langs: ['eng'] }, doing: 'Converting to PowerPoint' },
  'pdf-to-excel': {
    Body: ToExcel,
    defaults: { mode: 'pages', ocr: true, langs: ['eng'] },
    doing: 'Converting to Excel',
  },
  'pdf-to-pdfa': { Body: Pdfa, defaults: { level: '2b' }, doing: 'Converting to PDF/A' },
  'pdf-to-markdown': {
    Body: ToMarkdown,
    defaults: { images: true, ocr: true, langs: ['eng'] },
    doing: 'Converting to Markdown',
  },
  rotate: { Body: Rotate, defaults: {}, doing: 'Rotating' },
  numbers: { Body: Numbers, defaults: numberDefaults, doing: 'Adding page numbers' },
  watermark: { Body: Watermark, defaults: watermarkDefaults, doing: 'Adding the watermark' },
  crop: { Body: Crop, defaults: {}, doing: 'Cropping' },
  edit: { Body: Edit, defaults: {}, doing: 'Saving your changes' },
  forms: { Body: Forms, defaults: {}, doing: 'Saving the form' },
  protect: { Body: Protect, defaults: {}, doing: 'Locking your files' },
  unlock: { Body: Unlock, defaults: {}, doing: 'Unlocking' },
  sign: { Body: Sign, defaults: {}, doing: 'Signing' },
  redact: { Body: Redact, defaults: {}, doing: 'Removing the marked content' },
  compare: { Body: Compare, defaults: {}, doing: 'Creating the report' },
  summarize: { Body: Summarize, defaults: { length: 'medium' } },
  translate: { Body: Translate, defaults: { from: 'en', to: 'es' }, doing: 'Translating' },
};
