import fs from 'node:fs';
import { diffArrays } from 'diff';
import { mupdf, openPath, savePath, saveBytes, pageGeometry, UserError, type Progress } from './mu.ts';
import { analyse, pageLines, plainText, type Para, type Line } from './layout.ts';
import { stamp } from './overlay.ts';
import { isOcrFont } from './scan-page.ts';

/** Editable text runs for one page, used by Edit PDF. */
export function editableText({ path, page }: { path: string; page: number }) {
  const lines = pageLines(openPath(path).loadPage(page));
  return lines
    .filter((l) => l.upright)
    .map((l) => {
      const s = l.spans.reduce((a, b) => (b.text.length > a.text.length ? b : a));
      return {
        text: l.text,
        x: l.x0,
        y: l.y0,
        w: l.x1 - l.x0,
        h: l.y1 - l.y0,
        base: l.base,
        size: l.size,
        font: s.family,
        bold: s.bold,
        italic: s.italic,
        color: s.color,
        scan: isOcrFont(s.font),
        xs: l.xs,
        xe: l.xe,
        erase: eraseBand(l),
      };
    });
}
/** A thin strip through the middle of the glyphs, so neighbours above and below are not touched. */
const eraseBand = (l: Line): [number, number, number, number] => [
  l.x0 - 0.3,
  l.base - l.size * 0.55,
  l.x1 + 0.3,
  l.base - l.size * 0.08,
];

/** Paragraphs with position and style, used by Translate PDF. */
export function paragraphs({ path }: { path: string }, progress: Progress) {
  const doc = openPath(path);
  const pages = analyse(doc, { onPage: (i, n) => progress(i, n, 'Reading text') });
  if (!pages.some((p) => p.lines.length))
    throw new UserError('no-text', 'No text was found in this PDF. Run OCR first if it is a scan.');
  return pages.map((p) => {
    const out: any[] = [];
    const add = (
      k: { lines: Line[]; spans: any[]; size: number; leading: number; align: string },
      text: string,
      room: number,
    ) => {
      if (!/\p{L}/u.test(text)) return;
      const s = k.spans.reduce((a, b) => (b.text.length > a.text.length ? b : a));
      const x0 = Math.min(...k.lines.map((l) => l.x0)),
        x1 = Math.max(...k.lines.map((l) => l.x1));
      out.push({
        text,
        x: x0,
        y: k.lines[0].base - k.leading * 0.8,
        w: Math.max(x1 - x0, room - x0),
        h: k.leading * k.lines.length,
        size: k.size,
        leading: k.leading,
        align: k.align,
        font: s.family,
        bold: s.bold,
        italic: s.italic,
        color: s.color,
        lines: k.lines.length,
        erase: k.lines.map(eraseBand),
      });
    };
    for (const b of p.bands)
      for (const c of b.cols)
        for (const k of c.blocks) {
          if (k.kind === 'para') {
            if (k.text.includes('\t'))
              for (const l of k.lines)
                add(
                  { lines: [l], spans: l.spans, size: l.size, leading: l.size * 1.2, align: 'left' },
                  l.text.replace(/\t/g, ' '),
                  l.x1,
                );
            else {
              const marker = k.list ? k.lines[0].spans[0] : null;
              add(k, k.text, c.x1);
              if (marker && k.list) {
                const o = out[out.length - 1];
                if (o) {
                  const textX = k.spans[0]?.x0 ?? o.x;
                  const f = o.erase[0];
                  o.w -= textX - o.x;
                  o.x = textX;
                  f[0] = textX - 0.3;
                }
              }
            }
          } else if (k.kind === 'table')
            for (const cell of k.cells)
              for (const l of cell.lines)
                add(
                  { lines: [l], spans: l.spans, size: l.size, leading: l.size * 1.2, align: 'left' },
                  l.text,
                  Math.max(l.x1, cell.box[2] - 2),
                );
        }
    for (const l of [...(p.header ?? []), ...(p.footer ?? [])])
      add({ lines: [l], spans: l.spans, size: l.size, leading: l.size * 1.2, align: 'left' }, l.text, l.x1);
    return { width: p.width, height: p.height, paras: out };
  });
}

export function text({ path, output }: { path: string; output?: string }, progress: Progress) {
  const doc = openPath(path);
  const pages = analyse(doc, { onPage: (i, n) => progress(i, n, 'Reading text') }).map(plainText);
  if (output) fs.writeFileSync(output, pages.join('\n\n\f\n'));
  return pages;
}

const STOP = new Set(
  'a an and are as at be been but by can could did do does for from had has have he her his how i if in into is it its may more most no not of on one or other our out over she should so some such than that the their them then there these they this those to under up was we were what when where which who will with would you your also between each per via within about after all any because before being both during just only same through until very s t de la le les des et en un une du que el los las y del por con para una der die das und ist zu den von mit im dem ein eine auf für sich'.split(
    ' ',
  ),
);

/** Extractive summary: ranks the document's own sentences, so nothing is invented. */
export function summarize(
  { path, length }: { path: string; length: 'short' | 'medium' | 'long' },
  progress: Progress,
) {
  const doc = openPath(path);
  const pages = analyse(doc, { onPage: (i, n) => progress(i, n, 'Reading text') });
  type S = { text: string; page: number; pos: number; words: string[]; lead: boolean };
  const sents: S[] = [];
  const headings: { text: string; page: number; level: number }[] = [];
  const seg = new (Intl as any).Segmenter(undefined, { granularity: 'sentence' });
  let carry = '';
  for (const p of pages) {
    const paras = p.bands.flatMap((b) =>
      b.cols.flatMap((c) => c.blocks.filter((k): k is Para => k.kind === 'para')),
    );
    for (const k of paras) {
      if (k.heading) {
        if (k.text.length > 3) headings.push({ text: k.text.trim(), page: p.index, level: k.heading });
        continue;
      }
      let t = k.text.replace(/\s+/g, ' ').trim();
      if (carry) {
        t = `${carry} ${t}`;
        carry = '';
      }
      if (k === paras[paras.length - 1] && !/[.!?:。！？।"”)]$/.test(t) && t.length > 60) {
        carry = t;
        continue;
      }
      let first = true;
      for (const { segment } of seg.segment(t)) {
        const s = segment.trim();
        const words = (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) as string[];
        if (s.length < 30 || s.length > 600 || words.length < 5 || !/[.!?。！？।"”)]$/.test(s)) continue;
        sents.push({
          text: s,
          page: p.index,
          pos: sents.length,
          words: words.filter((w) => w.length > 2 && !STOP.has(w)),
          lead: first,
        });
        first = false;
      }
    }
  }
  const uniq: S[] = [];
  const seen = new Set<string>();
  for (const s of sents) {
    const k = s.words.join(' ');
    if (!seen.has(k)) {
      seen.add(k);
      uniq.push(s);
    }
  }
  if (uniq.length < 2)
    throw new UserError(
      'no-text',
      sents.length
        ? 'There is too little text here to summarize.'
        : 'No readable sentences were found. Run OCR first if this is a scan.',
    );
  progress(1, 2, 'Ranking sentences');
  const list = uniq.slice(0, 1500);
  const df = new Map<string, number>();
  list.forEach((s) => new Set(s.words).forEach((w) => df.set(w, (df.get(w) ?? 0) + 1)));
  const idf = (w: string) => Math.log(1 + list.length / (df.get(w) ?? 1));
  const vec = list.map((s) => {
    const m = new Map<string, number>();
    s.words.forEach((w) => m.set(w, (m.get(w) ?? 0) + idf(w)));
    const len = Math.hypot(...m.values()) || 1;
    m.forEach((v, k) => m.set(k, v / len));
    return m;
  });
  const index = new Map<string, number[]>();
  vec.forEach((v, i) =>
    v.forEach((_, w) => {
      const a = index.get(w) ?? [];
      a.push(i);
      index.set(w, a);
    }),
  );
  const sim = vec.map((v, i) => {
    const r = new Map<number, number>();
    v.forEach((x, w) => {
      const at = index.get(w)!;
      if (at.length > list.length * 0.5 && list.length > 20) return;
      for (const j of at) if (j !== i) r.set(j, (r.get(j) ?? 0) + x * vec[j].get(w)!);
    });
    return r;
  });
  const sums = sim.map((m) => [...m.values()].reduce((a, b) => a + b, 0) || 1);
  let score = list.map(() => 1 / list.length);
  for (let it = 0; it < 30; it++) {
    const next = list.map(() => 0.15 / list.length);
    sim.forEach((m, i) =>
      m.forEach((s, j) => {
        next[j] += 0.85 * (s / sums[i]) * score[i];
      }),
    );
    score = next;
  }
  const final = list.map((s, i) => ({
    s,
    i,
    v: score[i] * (s.lead ? 1.18 : 1) * (s.pos < 3 ? 1.25 : 1) * (s.words.length < 6 ? 0.7 : 1),
  }));
  const want = { short: 4, medium: 8, long: 15 }[length] ?? 8;
  const picked: typeof final = [];
  for (const c of [...final].sort((a, b) => b.v - a.v)) {
    if (picked.length >= Math.min(want, Math.ceil(list.length * 0.6))) break;
    if (picked.some((p) => (sim[c.i].get(p.i) ?? 0) > 0.55)) continue;
    picked.push(c);
  }
  picked.sort((a, b) => a.i - b.i);
  const terms = [...df]
    .filter(([w, n]) => n > 1 && w.length > 3 && !/^\d+$/.test(w))
    .sort((a, b) => b[1] * idf(b[0]) - a[1] * idf(a[0]))
    .slice(0, 10)
    .map(([w]) => w);
  return {
    points: picked.map((p) => ({ text: p.s.text, page: p.s.page })),
    headings: headings.slice(0, 24),
    terms,
    sentences: sents.length,
    words: sents.reduce((a, s) => a + s.text.split(/\s+/).length, 0),
  };
}

type Word = { t: string; page: number; r: [number, number, number, number] };
function words(doc: mupdf.PDFDocument): Word[] {
  const out: Word[] = [];
  for (let i = 0; i < doc.countPages(); i++)
    for (const l of pageLines(doc.loadPage(i)))
      for (const m of l.text.matchAll(/\S+/g))
        out.push({ t: m[0], page: i, r: [l.xs[m.index!], l.y0, l.xe[m.index! + m[0].length - 1], l.y1] });
  return out;
}
export type Change = {
  id: number;
  kind: 'added' | 'removed' | 'changed';
  before: string;
  after: string;
  a: { page: number; rects: number[][] }[];
  b: { page: number; rects: number[][] }[];
};

export function compare({ a, b }: { a: string; b: string }, progress: Progress) {
  progress(0, 3, 'Reading both files');
  const wa = words(openPath(a)),
    wb = words(openPath(b));
  if (!wa.length && !wb.length)
    throw new UserError(
      'no-text',
      'Neither PDF has readable text. Run OCR on them first, or use the overlay view.',
    );
  progress(1, 3, 'Comparing text');
  const parts: any[] | undefined = diffArrays(
    wa.map((w) => w.t),
    wb.map((w) => w.t),
    { timeout: 45000 } as any,
  ) as any;
  if (!parts)
    throw new UserError(
      'too-different',
      'These two files are too different to compare word by word. Use the overlay view instead.',
    );
  const changes: Change[] = [];
  const merge = (ws: Word[]) => {
    const out: { page: number; rects: number[][] }[] = [];
    for (const w of ws) {
      if (out[out.length - 1]?.page !== w.page) out.push({ page: w.page, rects: [] });
      const rects = out[out.length - 1].rects,
        q = rects[rects.length - 1];
      if (q && Math.abs(q[1] - w.r[1]) < 2 && w.r[0] - q[2] < 14 && w.r[0] >= q[0]) q[2] = w.r[2];
      else rects.push([...w.r]);
    }
    return out;
  };
  let i = 0,
    j = 0;
  for (let k = 0; k < parts.length; k++) {
    const p: any = parts[k];
    if (!p.added && !p.removed) {
      i += p.count;
      j += p.count;
      continue;
    }
    const other: any = parts[k + 1];
    const rem = p.removed ? p : other?.removed ? other : null,
      add = p.added ? p : other?.added ? other : null;
    const A = rem ? wa.slice(i, i + rem.count) : [],
      B = add ? wb.slice(j, j + add.count) : [];
    i += A.length;
    j += B.length;
    if (rem && add) k++;
    changes.push({
      id: changes.length,
      kind: rem && add ? 'changed' : add ? 'added' : 'removed',
      before: A.map((w) => w.t).join(' '),
      after: B.map((w) => w.t).join(' '),
      a: merge(A),
      b: merge(B),
    });
  }
  return { changes, wordsA: wa.length, wordsB: wb.length };
}

/** Side-by-side report: old on the left, new on the right, differences tinted. */
export function compareReport(
  { a, b, output, changes }: { a: string; b: string; output: string; changes: Change[] },
  progress: Progress,
) {
  const A = openPath(a),
    B = openPath(b);
  const n = Math.max(A.countPages(), B.countPages());
  const out = new mupdf.PDFDocument();
  for (let i = 0; i < n; i++) {
    progress(i, n);
    const ga = i < A.countPages() ? pageGeometry(A.loadPage(i)) : null,
      gb = i < B.countPages() ? pageGeometry(B.loadPage(i)) : null;
    const wa = ga?.width ?? gb!.width,
      wb = gb?.width ?? ga!.width,
      h = Math.max(ga?.height ?? 0, gb?.height ?? 0);
    const marks = (side: 'a' | 'b', dx: number, H: number) =>
      changes
        .flatMap((c) => c[side].filter((q) => q.page === i))
        .flatMap((c) =>
          c.rects.map(
            (r) =>
              `${side === 'a' ? '1 0.80 0.78' : '0.74 0.92 0.80'} rg ${(r[0] + dx - 1).toFixed(1)} ${(h - (h - H) - r[3] + (h - H)).toFixed(1)} ${(r[2] - r[0] + 2).toFixed(1)} ${(r[3] - r[1]).toFixed(1)} re f`,
          ),
        )
        .join('\n');
    const ya = h - (ga?.height ?? h),
      yb = h - (gb?.height ?? h);
    const body = `0.8 G ${wa + 6} 0 m ${wa + 6} ${h} l S\n${ga ? marks('a', 0, ga.height).replace(/$/gm, '') : ''}\n${gb ? marks('b', wa + 12, gb.height) : ''}`;
    out.insertPage(-1, out.addPage([0, 0, wa + 12 + wb, h], 0, out.newDictionary(), body));
    place(out, A, ga, i, 0, ya, wa + 12 + wb, h);
    place(out, B, gb, i, wa + 12, yb, wa + 12 + wb, h);
  }
  savePath(out, output);
}
function place(
  out: mupdf.PDFDocument,
  src: mupdf.PDFDocument,
  g: any,
  i: number,
  dx: number,
  dy: number,
  W: number,
  H: number,
) {
  if (!g) return;
  // wrap the page in a sheet of the final size so stamp() can lay it straight on
  const tmp = new mupdf.PDFDocument();
  tmp.insertPage(-1, tmp.addPage([0, 0, g.width, g.height], 0, tmp.newDictionary(), ''));
  const one = openOne(src, i);
  stamp(tmp, one, [{ page: 0, from: 0 }], false);
  const o = tmp.loadPage(0).getObject();
  o.put('MediaBox', [-dx, -dy, W - dx, H - dy]);
  stamp(out, tmp, [{ page: out.countPages() - 1, from: 0 }], false);
}
function openOne(src: mupdf.PDFDocument, i: number) {
  const g = pageGeometry(src.loadPage(i));
  if (!g.rotate) {
    const d = new mupdf.PDFDocument();
    d.graftPage(-1, src, i);
    return d;
  }
  // straighten rotated pages by redrawing them through a display-space wrapper
  const d = new mupdf.PDFDocument();
  d.graftPage(-1, src, i);
  const p = d.loadPage(0).getObject();
  const m =
    g.rotate === 90
      ? [0, -1, 1, 0, -g.box[1], g.box[2]]
      : g.rotate === 180
        ? [-1, 0, 0, -1, g.box[2], g.box[3]]
        : [0, 1, -1, 0, g.box[3], -g.box[0]];
  const pre = d.addStream(`q ${m.join(' ')} cm\n`, {}),
    post = d.addStream('\nQ\n', {});
  const c = p.get('Contents'),
    list = d.newArray();
  list.push(pre);
  if (c.isArray()) for (let k = 0; k < c.length; k++) list.push(c.get(k));
  else if (!c.isNull()) list.push(c);
  list.push(post);
  p.put('Contents', list);
  p.put('MediaBox', [0, 0, g.width, g.height]);
  p.delete('CropBox');
  p.put('Rotate', 0);
  return d;
}

export function setMetadata({
  path,
  output,
  meta,
}: {
  path: string;
  output: string;
  meta: Record<string, string>;
}) {
  const doc = openPath(path);
  for (const [k, v] of Object.entries(meta)) doc.setMetaData(`info:${k}`, v);
  savePath(doc, output);
}
export { saveBytes };
