import fs from 'node:fs';
import path from 'node:path';
import * as D from 'docx';
import ExcelJS from 'exceljs';
import PptxGen from 'pptxgenjs';
import { mupdf, openPath, RGB, UserError, type Progress } from './mu.ts';
import {
  analyse,
  withPicture,
  toRows,
  cellText,
  type PageLayout,
  type Para,
  type Span,
  type Table,
  type Picture,
  type Line,
  type Cell,
} from './layout.ts';

const tw = (pt: number) => Math.round(pt * 20);
const emu = (pt: number) => Math.round(pt * 12700);
const col = (c: string) => c.replace('#', '').toUpperCase();
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');

/** PNG or JPEG bytes for a picture block. Vector figures are rendered at 3x. */
function pictureBytes(
  doc: any,
  page: number,
  p: Picture,
  scale = 3,
): { data: Uint8Array; type: 'png' | 'jpg' } {
  if (!p.figure && p.image !== undefined && !p.flip) {
    try {
      const got = withPicture(
        doc.loadPage(page),
        p.image,
        (image): { data: Uint8Array; type: 'png' | 'jpg' } | null => {
          if (image.getMask()) return null;
          let pm = image.toPixmap();
          const cs = pm.getColorSpace();
          if (!cs?.isRGB() && !cs?.isGray()) {
            const next = pm.convertToColorSpace(RGB);
            pm.destroy();
            pm = next;
          }
          const big = pm.getWidth() * pm.getHeight() > 250000;
          const data = big ? pm.asJPEG(88, false).slice() : pm.asPNG().slice();
          pm.destroy();
          return { data, type: big ? 'jpg' : 'png' };
        },
      );
      if (got) return got;
    } catch {
      /* fall back to rendering the region */
    }
  }
  const s = scale;
  const box: any = [Math.floor(p.x0 * s), Math.floor(p.y0 * s), Math.ceil(p.x1 * s), Math.ceil(p.y1 * s)];
  const pm = new mupdf.Pixmap(RGB, box, false);
  pm.clear(255);
  const dev = new mupdf.DrawDevice([s, 0, 0, s, 0, 0], pm);
  doc.loadPage(page).runPageContents(dev, mupdf.Matrix.identity);
  dev.close();
  dev.destroy();
  const data = pm.asPNG().slice();
  pm.destroy();
  return { data, type: 'png' };
}

function runs(spans: Span[], opt: { scale?: number } = {}): D.ParagraphChild[] {
  return spans.flatMap((s): D.ParagraphChild[] => {
    const base = {
      font: s.family,
      size: Math.max(2, Math.round(s.size * (s.rise ? 1.45 : 1) * (opt.scale ?? 1) * 2)),
      bold: s.bold || undefined,
      italics: s.italic || undefined,
      color: col(s.color),
      superScript: s.rise === 'sup' || undefined,
      subScript: s.rise === 'sub' || undefined,
    };
    const make = (text: string, extra = {}) => {
      const bits = clean(text).split('\t');
      return bits.flatMap((b, i) => [
        ...(i ? [new D.TextRun({ ...base, ...extra, children: [new D.Tab()] })] : []),
        ...(b ? [new D.TextRun({ ...base, ...extra, text: b })] : []),
      ]);
    };
    if (s.link) return [new D.ExternalHyperlink({ link: s.link, children: make(s.text) })];
    return make(s.text);
  });
}

const ALIGN = {
  left: D.AlignmentType.LEFT,
  center: D.AlignmentType.CENTER,
  right: D.AlignmentType.RIGHT,
  justify: D.AlignmentType.JUSTIFIED,
} as const;
const HEAD = [
  undefined,
  D.HeadingLevel.HEADING_1,
  D.HeadingLevel.HEADING_2,
  D.HeadingLevel.HEADING_3,
  D.HeadingLevel.HEADING_4,
] as const;

/** Vertical extent of a paragraph once Word lays it out with exact line spacing. */
const extent = (k: Para) => ({
  top: k.lines[0].base - k.leading * 0.8,
  bottom: k.lines[k.lines.length - 1].base + k.leading * 0.2,
});

export async function toDocx({ path: src, output }: { path: string; output: string }, progress: Progress) {
  const doc = openPath(src);
  const pages = analyse(doc, { onPage: (i, n) => progress(i, n * 2, 'Reading layout') });
  if (!pages.some((p) => p.lines.length || p.pics.length))
    throw new UserError('empty', 'There is nothing in this PDF to convert.');
  const sections: D.ISectionOptions[] = [];
  let numbering = 0;
  const numberRefs: string[] = [];
  let lastNumber: { ref: string; value: number; x: number } | null = null;

  const para = (k: Para, x0: number, before: number, opts: { cell?: boolean } = {}): D.Paragraph => {
    const lead = k.lines.length > 1 ? k.leading : k.size * 1.2;
    const o: any = {
      children: runs(k.spans),
      alignment: ALIGN[k.align],
      heading: k.heading && !opts.cell ? HEAD[k.heading] : undefined,
      spacing: {
        before: tw(Math.max(0, before)),
        after: 0,
        line: tw(lead),
        lineRule: opts.cell ? D.LineRuleType.AT_LEAST : D.LineRuleType.EXACT,
      },
      indent:
        k.indent > 1 || Math.abs(k.firstIndent) > 1
          ? {
              left: tw(k.indent),
              ...(k.firstIndent > 1
                ? { firstLine: tw(k.firstIndent) }
                : k.firstIndent < -1
                  ? { hanging: tw(-k.firstIndent) }
                  : {}),
            }
          : undefined,
      border: k.ruleBelow
        ? {
            bottom: {
              style: D.BorderStyle.SINGLE,
              size: Math.max(4, Math.round(k.ruleBelow.w * 8)),
              color: col(k.ruleBelow.color),
              space: 1,
            },
          }
        : undefined,
    };
    if (k.text.includes('\t')) {
      const stops: number[] = [];
      let seen = false;
      for (const s of k.spans) {
        if (s.text === '\t') {
          seen = true;
          continue;
        }
        if (seen) stops.push(s.x0 - x0);
        seen = false;
      }
      o.tabStops = stops.map((p) => ({ type: D.TabStopType.LEFT, position: tw(p) }));
    }
    if (k.list) {
      const hang = Math.min(k.indent, Math.max(9, k.indent - (k.lines[0].x0 - x0)));
      if (k.list.type === 'bullet') o.numbering = { reference: 'bullets', level: 0 };
      else {
        const value = parseInt(k.list.label.replace(/\D/g, ''), 10);
        if (Number.isFinite(value) && /^\d+\.$/.test(k.list.label)) {
          if (!lastNumber || value !== lastNumber.value + 1 || Math.abs(lastNumber.x - k.lines[0].x0) > 6) {
            const ref = `num${numbering++}`;
            numberRefs.push(`${ref}|${value}`);
            lastNumber = { ref, value, x: k.lines[0].x0 };
          } else lastNumber.value = value;
          o.numbering = { reference: lastNumber.ref, level: 0 };
        } else
          o.children = [
            new D.TextRun({
              text: k.list.label,
              font: k.spans[0]?.family,
              size: Math.round(k.size * 2),
              bold: k.spans[0]?.bold,
              color: col(k.spans[0]?.color ?? '#000000'),
            }),
            new D.TextRun({ children: [new D.Tab()] }),
            ...o.children,
          ];
      }
      o.indent = { left: tw(k.indent), hanging: tw(hang) };
      if (!o.numbering) o.tabStops = [{ type: D.TabStopType.LEFT, position: tw(k.indent) }];
    }
    return new D.Paragraph(o);
  };

  const table = (t: Table, x0: number): D.Table => {
    const edge = (on: boolean) => ({
      style: on ? D.BorderStyle.SINGLE : D.BorderStyle.NONE,
      size: on ? 4 : 0,
      color: on ? col(t.border) : 'auto',
    });
    const b = edge(t.ruled);
    const R = t.ys.length - 1;
    return new D.Table({
      layout: D.TableLayoutType.FIXED,
      width: { size: tw(t.x1 - t.x0), type: D.WidthType.DXA },
      columnWidths: t.xs.slice(1).map((x, i) => tw(x - t.xs[i])),
      indent: { size: tw(t.x0 - x0), type: D.WidthType.DXA },
      borders: { top: b, bottom: b, left: b, right: b, insideHorizontal: b, insideVertical: b },
      rows: Array.from(
        { length: R },
        (_, r) =>
          new D.TableRow({
            height: { value: tw(t.ys[r + 1] - t.ys[r]), rule: D.HeightRule.ATLEAST },
            cantSplit: true,
            children: t.cells
              .filter((c) => c.r === r)
              .sort((a, z) => a.c - z.c)
              .map((c) => {
                const paras = cellParas(c);
                return new D.TableCell({
                  columnSpan: c.cs > 1 ? c.cs : undefined,
                  rowSpan: c.rs > 1 ? c.rs : undefined,
                  width: { size: tw(c.box[2] - c.box[0]), type: D.WidthType.DXA },
                  verticalAlign: D.VerticalAlignTable.CENTER,
                  shading:
                    c.fill && c.fill !== '#ffffff'
                      ? { fill: col(c.fill), type: D.ShadingType.CLEAR, color: 'auto' }
                      : undefined,
                  margins: { top: 0, bottom: 0, left: tw(3), right: tw(3) },
                  children: paras.length
                    ? paras.map((k) => para({ ...k, indent: 0, firstIndent: 0 }, c.box[0], 0, { cell: true }))
                    : [new D.Paragraph({ spacing: { before: 0, after: 0 } })],
                });
              }),
          }),
      ),
    });
  };

  const image = (p: PageLayout, k: Picture, opts: any = {}) => {
    const { data, type } = pictureBytes(doc, p.index, k);
    return new D.ImageRun({
      type,
      data: Buffer.from(data),
      transformation: { width: ((k.x1 - k.x0) * 96) / 72, height: ((k.y1 - k.y0) * 96) / 72 },
      ...opts,
    } as any);
  };

  let firstWithHeader = true;
  for (const [pi, p] of pages.entries()) {
    progress(pages.length + pi, pages.length * 2, 'Writing Word document');
    const left = Math.max(14, p.body[0]),
      right = Math.max(10, Math.min(p.width - p.body[2], left + 40) - 2),
      top = Math.max(10, p.body[1] - 2);
    const headers = pi < 1 || firstWithHeader ? runningParts(p, pages) : null;
    if (headers) firstWithHeader = false;
    const bottom = Math.max(
      12,
      Math.min(p.height - p.body[3] - 4, p.footer?.length ? p.height - p.footer[0].y0 + 4 : 48),
    );
    const page = {
      size: {
        width: tw(Math.min(p.width, p.height)),
        height: tw(Math.max(p.width, p.height)),
        orientation: p.width > p.height ? D.PageOrientation.LANDSCAPE : D.PageOrientation.PORTRAIT,
      },
      margin: {
        top: tw(top),
        left: tw(left),
        right: tw(right),
        bottom: tw(bottom),
        header: tw(Math.max(10, (p.header?.[0]?.y0 ?? 30) - 1)),
        footer: tw(Math.max(10, p.footer?.length ? p.height - p.footer[p.footer.length - 1].y1 : 24)),
      },
    };
    const floats = p.pics
      .filter((q) => !q.inline)
      .map((k) =>
        image(p, k, {
          floating: {
            horizontalPosition: { relative: D.HorizontalPositionRelativeFrom.PAGE, offset: emu(k.x0) },
            verticalPosition: { relative: D.VerticalPositionRelativeFrom.PAGE, offset: emu(k.y0) },
            wrap: { type: D.TextWrappingType.NONE },
            behindDocument: (k.x1 - k.x0) * (k.y1 - k.y0) > p.width * p.height * 0.25,
            allowOverlap: true,
          },
        }),
      );
    let y = top;
    const bands = p.bands.length
      ? p.bands
      : [{ cols: [{ x0: left, x1: p.width - right, blocks: [] }], y0: top, y1: top }];
    bands.forEach((band, bi) => {
      const children: (D.Paragraph | D.Table)[] = [];
      if (bi === 0 && floats.length)
        children.push(
          new D.Paragraph({
            children: floats,
            spacing: { before: 0, after: 0, line: 20, lineRule: D.LineRuleType.EXACT },
          }),
        );
      const multi = band.cols.length > 1;
      let deepest = y;
      band.cols.forEach((c, ci) => {
        let cy = multi && ci > 0 ? Math.min(...band.cols.map((k) => startOf(k.blocks[0]))) : y;
        if (multi && ci === 0) cy = Math.min(y, Math.min(...band.cols.map((k) => startOf(k.blocks[0]))));
        if (ci > 0)
          children.push(
            new D.Paragraph({
              children: [new D.ColumnBreak()],
              spacing: { before: 0, after: 0, line: 20, lineRule: D.LineRuleType.EXACT },
            }),
          );
        const x0 = multi ? c.x0 : left;
        for (const k of c.blocks) {
          if (k.kind === 'para') {
            const e = extent(k.lines.length > 1 ? k : { ...k, leading: k.size * 1.2 });
            children.push(
              para(
                multi
                  ? k
                  : {
                      ...k,
                      indent:
                        k.align === 'left' || k.align === 'justify' ? k.indent + (c.x0 - left) : k.indent,
                    },
                x0,
                e.top - cy,
              ),
            );
            cy = e.bottom;
          } else if (k.kind === 'table') {
            const gap = Math.max(1, k.y0 - cy);
            children.push(
              new D.Paragraph({
                children: [],
                spacing: { before: 0, after: 0, line: tw(gap), lineRule: D.LineRuleType.EXACT },
              }),
              table(k, x0),
            );
            cy = k.y1;
          } else {
            const mid = (k.x0 + k.x1) / 2,
              centre = Math.abs(mid - (c.x0 + c.x1) / 2) < 6;
            children.push(
              new D.Paragraph({
                children: [image(p, k)],
                alignment: centre ? D.AlignmentType.CENTER : D.AlignmentType.LEFT,
                indent: centre ? undefined : { left: tw(Math.max(0, k.x0 - x0)) },
                spacing: { before: tw(Math.max(0, k.y0 - cy)), after: 0 },
              }),
            );
            cy = k.y1;
          }
        }
        if (c.blocks[c.blocks.length - 1]?.kind === 'table')
          children.push(
            new D.Paragraph({
              children: [],
              spacing: { before: 0, after: 0, line: 20, lineRule: D.LineRuleType.EXACT },
            }),
          );
        deepest = Math.max(deepest, cy);
      });
      y = deepest;
      if (!children.length) children.push(new D.Paragraph({}));
      const colDefs = multi
        ? {
            column: {
              count: band.cols.length,
              equalWidth: false,
              space: tw(Math.max(6, band.cols[1].x0 - band.cols[0].x1)),
              children: band.cols.map(
                (c, i) =>
                  new D.Column({
                    width: tw(
                      (band.cols[i + 1]?.x0 ?? p.width - right) -
                        c.x0 -
                        (band.cols[i + 1] ? Math.max(6, band.cols[i + 1].x0 - c.x1) : 0),
                    ),
                    space: tw(band.cols[i + 1] ? Math.max(6, band.cols[i + 1].x0 - c.x1) : 0),
                  }),
              ),
            },
          }
        : {};
      sections.push({
        properties: { type: bi === 0 ? D.SectionType.NEXT_PAGE : D.SectionType.CONTINUOUS, page, ...colDefs },
        ...(bi === 0 && headers ? headers : {}),
        children,
      });
    });
  }
  const out = new D.Document({
    creator: 'Paperloom',
    title: doc.getMetaData('info:Title') || undefined,
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 22 }, paragraph: { spacing: { before: 0, after: 0 } } },
      },
    },
    numbering: {
      config: [
        {
          reference: 'bullets',
          levels: [{ level: 0, format: D.LevelFormat.BULLET, text: '•', alignment: D.AlignmentType.LEFT }],
        },
        ...numberRefs.map((r) => {
          const [reference, start] = r.split('|');
          return {
            reference,
            levels: [
              {
                level: 0,
                format: D.LevelFormat.DECIMAL,
                text: '%1.',
                start: +start,
                alignment: D.AlignmentType.LEFT,
              },
            ],
          };
        }),
      ],
    },
    sections,
  });
  fs.writeFileSync(output, await D.Packer.toBuffer(out));
  return { pages: pages.length };
}

const startOf = (k: any) => (!k ? Infinity : k.kind === 'para' ? extent(k).top : k.y0);

function cellParas(c: Cell): Para[] {
  const rows = toRows(c.lines);
  const w0 = c.box[0],
    w1 = c.box[2];
  const out: Para[] = [];
  for (const r of rows) {
    const spans = r.segs.flatMap((s, i) => [...(i ? [{ ...s.spans[0], text: ' ' }] : []), ...s.spans]);
    const l = r.segs[0],
      x0 = l.x0,
      x1 = r.segs[r.segs.length - 1].x1;
    const lg = x0 - w0,
      rg = w1 - x1;
    const align =
      Math.abs(lg - rg) < Math.max(3, (w1 - w0) * 0.06) && lg > 6
        ? 'center'
        : rg < lg * 0.5 && lg > 8
          ? 'right'
          : 'left';
    const prev = out[out.length - 1];
    if (
      prev &&
      Math.abs(prev.size - l.size) < 0.5 &&
      l.base - prev.lines[prev.lines.length - 1].base < l.size * 1.5 &&
      prev.align === align
    ) {
      const last = prev.spans[prev.spans.length - 1];
      if (!/\s$/.test(last.text)) last.text += ' ';
      prev.spans.push(...spans.map((s) => ({ ...s })));
      prev.lines.push(l);
    } else
      out.push({
        kind: 'para',
        x0,
        x1,
        y0: r.y0,
        y1: r.y1,
        lines: [l],
        spans: spans.map((s) => ({ ...s })),
        text: '',
        size: l.size,
        leading: l.size * 1.2,
        align,
        indent: 0,
        firstIndent: 0,
      });
  }
  out.forEach((k) => {
    k.text = k.spans.map((s) => s.text).join('');
    k.leading = k.size * 1.2;
  });
  return out;
}

/** Turn repeated heads and feet into real Word headers and footers with live page numbers. */
function runningParts(p: PageLayout, pages: PageLayout[]) {
  if (!p.header?.length && !p.footer?.length) return null;
  const total = pages.length;
  const part = (lines: Line[] | undefined) =>
    (lines ?? []).map((l) => {
      const mid = (l.x0 + l.x1) / 2;
      const align =
        Math.abs(mid - p.width / 2) < 12
          ? D.AlignmentType.CENTER
          : l.x0 > p.width * 0.6
            ? D.AlignmentType.RIGHT
            : D.AlignmentType.LEFT;
      const kids = l.spans.flatMap((s) => {
        const base = {
          font: s.family,
          size: Math.round(s.size * 2),
          bold: s.bold || undefined,
          italics: s.italic || undefined,
          color: col(s.color),
        };
        return s.text
          .split(/(\d+)/)
          .filter(Boolean)
          .map(
            (t) =>
              new D.TextRun(
                +t === p.index + 1 && /^\d+$/.test(t)
                  ? { ...base, children: [D.PageNumber.CURRENT] }
                  : +t === total && total > 1 && /^\d+$/.test(t)
                    ? { ...base, children: [D.PageNumber.TOTAL_PAGES] }
                    : { ...base, text: clean(t) },
              ),
          );
      });
      return new D.Paragraph({ alignment: align, children: kids });
    });
  return {
    ...(p.header?.length ? { headers: { default: new D.Header({ children: part(p.header) }) } } : {}),
    ...(p.footer?.length ? { footers: { default: new D.Footer({ children: part(p.footer) }) } } : {}),
  };
}

/** Best-effort typed value: "1,280" and "$12.50" become numbers Excel can add up. */
export function cellValue(text: string): { v: string | number | null; fmt?: string } {
  const t = text.trim();
  if (!t) return { v: null };
  const m =
    /^(\()?\s*([-−–])?\s*([$€£₹¥])?\s*([-−–])?(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d+)?\s*(%)?\s*(\))?$/.exec(t);
  if (!m || (/^0\d/.test(m[5]) && !m[6])) return { v: t };
  if (m[5].replace(/,/g, '').length > 15) return { v: t };
  let v = parseFloat(m[5].replace(/,/g, '') + (m[6] ?? ''));
  if (m[2] || m[4] || (m[1] && m[8])) v = -v;
  const dec = m[6] ? '.' + '0'.repeat(m[6].length - 1) : '';
  const base = (m[5].includes(',') || m[3] ? '#,##0' : '0') + dec;
  if (m[7]) return { v: v / 100, fmt: '0' + dec + '%' };
  return { v, fmt: m[3] ? `"${m[3]}"${base}` : m[5].includes(',') || dec ? base : undefined };
}

export async function toXlsx(
  { path: src, output, mode }: { path: string; output: string; mode: 'pages' | 'single' | 'tables' },
  progress: Progress,
) {
  const doc = openPath(src);
  const pages = analyse(doc, { onPage: (i, n) => progress(i, n, 'Finding tables') });
  if (!pages.some((p) => p.lines.length))
    throw new UserError('no-text', 'No text was found in this PDF. Run OCR first if it is a scan.');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Paperloom';
  let ws: ExcelJS.Worksheet | null = null,
    row = 1,
    tables = 0;
  const widths: number[] = [];
  const finish = () => {
    if (ws)
      widths.forEach((w, i) => {
        ws!.getColumn(i + 1).width = Math.min(70, Math.max(9, w));
      });
    widths.length = 0;
  };
  const start = (name: string) => {
    finish();
    ws = wb.addWorksheet(name);
    row = 1;
  };
  const style = (cell: ExcelJS.Cell, l?: Line, fill?: string) => {
    const s = l?.spans[0];
    if (s)
      cell.font = {
        name: s.family,
        size: Math.round(s.size),
        bold: s.bold,
        italic: s.italic,
        color: { argb: 'FF' + col(s.color) },
      };
    if (fill && fill !== '#ffffff')
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + col(fill) } };
  };
  for (const p of pages) {
    if (!ws || mode === 'pages') {
      if (mode !== 'tables') start(mode === 'single' ? 'Sheet 1' : `Page ${p.index + 1}`);
    }
    for (const b of p.bands)
      for (const c of b.cols)
        for (const k of c.blocks) {
          if (k.kind === 'table') {
            tables++;
            if (mode === 'tables') start(`Table ${tables}`);
            else if (row > 1) row++;
            const sheet = ws!;
            for (const cell of k.cells) {
              const x = sheet.getCell(row + cell.r, 1 + cell.c);
              const text = cellText(cell);
              const { v, fmt } = cellValue(text);
              x.value = typeof v === 'string' ? clean(v) : v;
              if (fmt) x.numFmt = fmt;
              style(x, cell.lines[0], cell.fill);
              const multi = text.includes('\n');
              const lg = (cell.lines[0]?.x0 ?? 0) - cell.box[0],
                rg = cell.box[2] - (cell.lines[0]?.x1 ?? 0);
              x.alignment = {
                wrapText: multi || undefined,
                vertical: 'middle',
                horizontal:
                  typeof v === 'number'
                    ? undefined
                    : cell.lines.length && Math.abs(lg - rg) < 4 && lg > 8
                      ? 'center'
                      : undefined,
              };
              if (k.ruled) {
                const e = { style: 'thin' as const, color: { argb: 'FF' + col(k.border) } };
                x.border = { top: e, bottom: e, left: e, right: e };
              }
              if (cell.cs > 1 || cell.rs > 1) {
                try {
                  sheet.mergeCells(row + cell.r, 1 + cell.c, row + cell.r + cell.rs - 1, cell.c + cell.cs);
                } catch {
                  /* overlapping merge: keep the value only */
                }
              } else
                widths[cell.c] = Math.max(
                  widths[cell.c] ?? 0,
                  ...text.split('\n').map((t) => t.length * 1.15 + 2),
                  ((cell.box[2] - cell.box[0]) / 5.6) * 0.9,
                );
            }
            row += k.ys.length - 1;
            if (mode !== 'tables') row++;
          } else if (k.kind === 'para' && mode !== 'tables') {
            const parts = k.text.split('\t');
            parts.forEach((t, i) => {
              const x = ws!.getCell(row, i + 1);
              const { v, fmt } = cellValue(t);
              x.value = typeof v === 'string' ? clean((k.list && !i ? k.list.label + ' ' : '') + v) : v;
              if (fmt) x.numFmt = fmt;
              style(x, k.lines[0]);
            });
            row++;
          }
        }
  }
  if (mode === 'tables' && !tables)
    throw new UserError(
      'no-tables',
      'No tables were found. Choose “One sheet per page” to export all text instead.',
    );
  finish();
  fs.writeFileSync(output, new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer));
  return { tables, sheets: wb.worksheets.length };
}

/** Page picture with text and photos left out, for use behind editable text. */
function backdrop(doc: any, p: PageLayout, scale: number): Uint8Array | null {
  const pm = new mupdf.Pixmap(RGB, [0, 0, Math.round(p.width * scale), Math.round(p.height * scale)], false);
  pm.clear(255);
  const draw: any = new mupdf.DrawDevice([scale, 0, 0, scale, 0, 0], pm);
  const h: any = {};
  for (const m of [
    'fillPath',
    'strokePath',
    'clipPath',
    'clipStrokePath',
    'clipText',
    'clipStrokeText',
    'fillShade',
    'fillImageMask',
    'clipImageMask',
    'popClip',
    'beginMask',
    'endMask',
    'beginGroup',
    'endGroup',
    'beginTile',
    'endTile',
  ])
    h[m] = (...a: any[]) => draw[m](...a);
  const dev = new mupdf.Device(h);
  try {
    doc.loadPage(p.index).runPageContents(dev, mupdf.Matrix.identity);
    dev.close();
    draw.close();
  } catch {
    return null;
  }
  const px = pm.getPixels();
  let ink = false;
  for (let i = 0; i < px.length; i += 7)
    if (px[i] < 250) {
      ink = true;
      break;
    }
  return ink ? pm.asPNG().slice() : null;
}

export async function toPptx({ path: src, output }: { path: string; output: string }, progress: Progress) {
  const doc = openPath(src);
  const pages = analyse(doc, { onPage: (i, n) => progress(i, n * 2, 'Reading layout') });
  const X: any = (PptxGen as any).default ?? PptxGen;
  const ppt = new X();
  const W = pages[0].width / 72,
    H = pages[0].height / 72;
  ppt.defineLayout({ name: 'PDF', width: W, height: H });
  ppt.layout = 'PDF';
  const b64 = (d: Uint8Array, t: string) => `image/${t};base64,${Buffer.from(d).toString('base64')}`;
  for (const [i, p] of pages.entries()) {
    progress(pages.length + i, pages.length * 2, 'Building slides');
    const slide = ppt.addSlide();
    const k = Math.min(W / (p.width / 72), H / (p.height / 72));
    const ox = (W - (p.width / 72) * k) / 2,
      oy = (H - (p.height / 72) * k) / 2;
    const box = (x0: number, y0: number, x1: number, y1: number) => ({
      x: ox + (x0 / 72) * k,
      y: oy + (y0 / 72) * k,
      w: ((x1 - x0) / 72) * k,
      h: ((y1 - y0) / 72) * k,
    });
    const bg = backdrop(doc, p, 2);
    if (bg) slide.addImage({ data: b64(bg, 'png'), ...box(0, 0, p.width, p.height) });
    for (const q of p.pics)
      if (!q.figure) {
        const { data, type } = pictureBytes(doc, p.index, q);
        slide.addImage({ data: b64(data, type === 'jpg' ? 'jpeg' : 'png'), ...box(q.x0, q.y0, q.x1, q.y1) });
      }
    const lines: Line[] = [...p.lines];
    const paras: Para[] = p.bands.flatMap((b) =>
      b.cols.flatMap((c) => c.blocks.filter((z): z is Para => z.kind === 'para')),
    );
    const used = new Set(
      paras.flatMap((z) => z.lines.map((l) => `${l.text}|${l.base.toFixed(1)}|${l.x0.toFixed(1)}`)),
    );
    const textRuns = (spans: Span[]) =>
      spans.map((s) => ({
        text: clean(s.text).replace(/\t/g, '   '),
        options: {
          fontFace: s.family,
          fontSize: Math.round(s.size * k * (s.rise ? 1.45 : 1) * 10) / 10,
          bold: s.bold,
          italic: s.italic,
          color: col(s.color),
          superscript: s.rise === 'sup' || undefined,
          subscript: s.rise === 'sub' || undefined,
          ...(s.link ? { hyperlink: { url: s.link } } : {}),
        },
      }));
    for (const z of paras) {
      if (z.text.includes('\t')) {
        for (const l of z.lines) used.delete(`${l.text}|${l.base.toFixed(1)}|${l.x0.toFixed(1)}`);
        continue;
      }
      const lead = z.lines.length > 1 ? z.leading : z.size * 1.2;
      const top = z.lines[0].base - lead * 0.82;
      const spans = textRuns(z.spans);
      if (z.list) spans.unshift({ text: z.list.label + '  ', options: { ...spans[0]?.options } } as any);
      const slack = z.size * (z.lines.length > 1 ? 0.6 : 1.5);
      const xa = z.align === 'center' ? z.x0 - slack : z.align === 'right' ? z.x0 - slack * 2 : z.x0,
        xb =
          z.align === 'left' || z.align === 'justify'
            ? z.x1 + slack * (z.lines.length > 1 ? 1 : 2)
            : z.align === 'center'
              ? z.x1 + slack
              : z.x1;
      slide.addText(spans, {
        ...box(xa, top, xb, top + lead * z.lines.length + z.size * 0.2),
        margin: 0,
        valign: 'top',
        align: z.align,
        lineSpacing: z.lines.length > 1 ? Math.round(lead * k * 10) / 10 : undefined,
        fit: 'none',
        wrap: z.lines.length > 1,
      });
    }
    // table cells, chart labels and tabbed rows keep their exact spots
    for (const l of lines) {
      if (
        used.has(`${l.text}|${l.base.toFixed(1)}|${l.x0.toFixed(1)}`) ||
        paras.some(
          (z) =>
            !z.text.includes('\t') &&
            z.lines.some((q) => Math.abs(q.base - l.base) < 0.5 && l.x0 >= q.x0 - 0.5 && l.x1 <= q.x1 + 0.5),
        )
      )
        continue;
      if (!l.upright) {
        slide.addText(textRuns(l.spans), {
          ...box(l.x0, l.y0, l.x1, l.y1),
          margin: 0,
          wrap: false,
          rotate: l.x1 - l.x0 < l.y1 - l.y0 ? 270 : 0,
        });
        continue;
      }
      slide.addText(textRuns(l.spans), {
        ...box(l.x0, l.base - l.size * 0.98, l.x1 + l.size, l.base + l.size * 0.24),
        margin: 0,
        valign: 'top',
        wrap: false,
      });
    }
  }
  fs.writeFileSync(output, (await ppt.write({ outputType: 'uint8array' })) as Uint8Array);
  return { slides: pages.length };
}

export function toMarkdown(
  { path: src, output, images }: { path: string; output: string; images: boolean },
  progress: Progress,
) {
  const doc = openPath(src);
  const pages = analyse(doc, { onPage: (i, n) => progress(i, n, 'Reading layout') });
  if (!pages.some((p) => p.lines.length))
    throw new UserError('no-text', 'No text was found in this PDF. Run OCR first if it is a scan.');
  const esc = (s: string) => s.replace(/([\\`*_[\]<>#|])/g, '\\$1');
  const inline = (spans: Span[], plain = false) =>
    spans
      .map((s) => {
        let t = esc(s.text.replace(/\t/g, ' '));
        const [, a, m, z] = /^(\s*)([\s\S]*?)(\s*)$/.exec(t)!;
        if (!m) return t;
        t = m;
        if (s.mono) t = '`' + s.text.trim() + '`';
        else if (!plain) {
          if (s.bold && s.italic) t = `***${t}***`;
          else if (s.bold) t = `**${t}**`;
          else if (s.italic) t = `*${t}*`;
        }
        if (s.link) t = `[${t}](${s.link})`;
        return a + t + z;
      })
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  const out: string[] = [];
  const files: string[] = [];
  const dir = output.replace(/\.md$/i, '') + '-images';
  let inList = false;
  for (const p of pages)
    for (const b of p.bands)
      for (const c of b.cols)
        for (const k of c.blocks) {
          if (k.kind === 'para') {
            if (k.list) {
              const line = `${k.list.type === 'bullet' ? '-' : k.list.label.replace(/^\(?(\w+)[.)]$/, (_m, x) => (/^\d+$/.test(x) ? `${x}.` : `- ${x})`))} ${inline(k.spans)}`;
              if (inList) out[out.length - 1] += '\n' + line;
              else out.push(line);
              inList = true;
              continue;
            }
            inList = false;
            const prev = out[out.length - 1];
            const text = k.heading
              ? `${'#'.repeat(Math.min(k.heading, 4))} ${inline(k.spans, true)}`
              : inline(k.spans);
            // a sentence that continues over the page break
            if (prev && !k.heading && /^[a-z]/.test(k.text) && /[a-z,]$/.test(prev) && !/^[#|>-]/.test(prev))
              out[out.length - 1] = `${prev} ${text}`;
            else if (text) out.push(text);
          } else if (k.kind === 'table') {
            inList = false;
            const C = k.xs.length - 1,
              R = k.ys.length - 1;
            const grid = Array.from({ length: R }, () => Array(C).fill(''));
            for (const cell of k.cells) grid[cell.r][cell.c] = esc(cellText(cell)).replace(/\n/g, '<br>');
            out.push(
              [
                `| ${grid[0].join(' | ')} |`,
                `| ${Array(C).fill('---').join(' | ')} |`,
                ...grid.slice(1).map((r) => `| ${r.join(' | ')} |`),
              ].join('\n'),
            );
          } else if (images) {
            inList = false;
            fs.mkdirSync(dir, { recursive: true });
            const { data, type } = pictureBytes(doc, p.index, k);
            const name = `image-${files.length + 1}.${type}`;
            fs.writeFileSync(path.join(dir, name), data);
            files.push(path.join(dir, name));
            out.push(`![](${encodeURI(path.basename(dir))}/${name})`);
          }
        }
  fs.writeFileSync(output, out.join('\n\n') + '\n');
  return { images: files.length };
}
