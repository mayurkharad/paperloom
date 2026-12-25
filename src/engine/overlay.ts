import {
  mupdf,
  openPath,
  savePath,
  pageGeometry,
  displayToUser,
  removeMetadata,
  readOutline,
  writeOutline,
  UserError,
  type OutlineNode,
  type Progress,
} from './mu.ts';
import { eraseText } from './images.ts';
import { pageLines, type Line } from './layout.ts';

/**
 * Stamp pages of one PDF onto another. The stamp is authored in "as displayed"
 * coordinates, so rotated and cropped pages come out upright.
 */
export function overlay(
  {
    path,
    overlayPath,
    map,
    under,
    output,
    erase,
    marks,
  }: {
    marks?: { overlayPath: string | null; map: { page: number; from: number }[] };
    path: string;
    overlayPath: string | null;
    map: { page: number; from: number }[];
    under?: boolean;
    output: string;
    erase?: Record<number, number[][]>;
  },
  progress: Progress,
) {
  const doc = openPath(path);
  for (const [p, rects] of Object.entries(erase ?? {})) if (rects.length) eraseText(doc.loadPage(+p), rects);
  if (marks?.overlayPath) stamp(doc, openPath(marks.overlayPath), marks.map, false, progress, true);
  if (overlayPath && map.length) stamp(doc, openPath(overlayPath), map, !!under, progress);
  try {
    doc.subsetFonts();
  } catch {
    /* optional */
  }
  savePath(doc, output);
}

export function stamp(
  doc: mupdf.PDFDocument,
  src: mupdf.PDFDocument,
  map: { page: number; from: number }[],
  under: boolean,
  progress: Progress = () => {},
  multiply = false,
) {
  const graft = doc.newGraftMap();
  const forms = new Map<number, { ref: mupdf.PDFObject; w: number; h: number; x: number; y: number }>();
  const q = doc.addStream('q\n', {}),
    Q = doc.addStream('\nQ\n', {});
  map.forEach(({ page, from }, k) => {
    if (k % 20 === 0) progress(k, map.length);
    let form = forms.get(from);
    if (!form) {
      const sp = src.loadPage(from);
      const so = sp.getObject();
      const g = pageGeometry(sp);
      const c = so.get('Contents');
      const buf = new mupdf.Buffer();
      if (c.isArray())
        for (let i = 0; i < c.length; i++) {
          buf.writeBuffer(c.get(i).readStream());
          buf.write('\n');
        }
      else if (!c.isNull()) buf.writeBuffer(c.readStream());
      const res = so.getInheritable('Resources');
      const ref = doc.addStream(buf, {});
      ref.put('Type', doc.newName('XObject'));
      ref.put('Subtype', doc.newName('Form'));
      ref.put('BBox', g.box);
      ref.put('Resources', res.isNull() ? doc.newDictionary() : graft.graftObject(res));
      if (multiply) {
        const group = doc.newDictionary();
        group.put('S', doc.newName('Transparency'));
        group.put('I', true);
        ref.put('Group', group);
      }
      form = { ref, w: g.width, h: g.height, x: g.box[0], y: g.box[1] };
      forms.set(from, form);
    }
    const target = doc.loadPage(page);
    const o = target.getObject();
    const g = pageGeometry(target);
    const m = displayToUser(g);
    const sx = g.width / form.w,
      sy = g.height / form.h;
    const a = [m[0] * sx, m[1] * sx, m[2] * sy, m[3] * sy];
    const mt = [...a, m[4] - a[0] * form.x - a[2] * form.y, m[5] - a[1] * form.x - a[3] * form.y].map(
      (n) => +n.toFixed(5),
    );
    // give the page its own resources so shared dictionaries are never altered
    const inherited = o.getInheritable('Resources');
    const res = doc.newDictionary();
    if (inherited.isDictionary())
      inherited.forEach((v: any, key: any) => {
        res.put(key, v);
      });
    const xo = doc.newDictionary();
    const old = res.get('XObject');
    if (old.isDictionary())
      old.forEach((v: any, key: any) => {
        xo.put(key, v);
      });
    let name = 'Rc0';
    for (let i = 0; !xo.get(name).isNull(); i++) name = `Rc${i}`;
    xo.put(name, form.ref);
    res.put('XObject', xo);
    let gs = '';
    if (multiply) {
      const states = doc.newDictionary(),
        had = res.get('ExtGState');
      if (had.isDictionary())
        had.forEach((v: any, key: any) => {
          states.put(key, v);
        });
      gs = 'RcMul0';
      for (let i = 0; !states.get(gs).isNull(); i++) gs = `RcMul${i}`;
      const state = doc.newDictionary();
      state.put('Type', doc.newName('ExtGState'));
      state.put('BM', doc.newName('Multiply'));
      states.put(gs, state);
      res.put('ExtGState', states);
    }
    o.put('Resources', res);
    const draw = doc.addStream(`q ${gs ? `/${gs} gs ` : ''}${mt.join(' ')} cm /${name} Do Q\n`, {});
    const list = doc.newArray();
    if (under) list.push(draw);
    list.push(q);
    const c = o.get('Contents');
    if (c.isArray()) for (let i = 0; i < c.length; i++) list.push(c.get(i));
    else if (!c.isNull()) list.push(c);
    list.push(Q);
    if (!under) list.push(draw);
    o.put('Contents', list);
  });
}

const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g;
/** The check digits of a bank account number add up. */
function realIban(s: string) {
  const t = s.replace(/\s/g, '');
  const digits = (t.slice(4) + t.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  return /^\d+$/.test(digits) && BigInt(digits) % 97n === 1n;
}

/** Kinds of private detail that can be found by their shape. */
const PATTERNS: Record<string, { re: RegExp; ok?: (s: string) => boolean }> = {
  email: { re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  phone: {
    re: /(?<![\w.])(?:\+|00)?\(?\d[\d\s().-]{7,17}\d(?!\w)/g,
    ok: (s) => {
      const n = s.replace(/\D/g, '').length;
      return n >= 9 && n <= 15 && !/^\d{1,4}([-.])\d{1,2}\1\d{1,4}$/.test(s.trim());
    },
  },
  card: {
    re: /(?<!\d)(?:\d[\s-]?){12,18}\d(?!\d)/g,
    ok: (s) => {
      const d = s.replace(/\D/g, '');
      let t = 0;
      for (let i = 0; i < d.length; i++) {
        let v = +d[d.length - 1 - i];
        if (i % 2) {
          v *= 2;
          if (v > 9) v -= 9;
        }
        t += v;
      }
      return t % 10 === 0;
    },
  },
  iban: { re: IBAN },
  date: {
    re: /\b(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}, \d{4})\b/g,
  },
};

type Detail = { term: string; parts: { l: Line; from: number; to: number }[] };

/** Private details on one page, also when a detail runs on from one line to the next. */
function privateDetails(lines: Line[], kinds: string[]): Detail[] {
  const found: Detail[] = [];
  const accounts: Detail[] = [];
  const scan = (l: Line, next: Line | undefined, kind: string, into: Detail[]) => {
    const { re, ok } = PATTERNS[kind];
    for (const m of l.text.matchAll(re))
      if (!ok || ok(m[0]))
        into.push({ term: m[0].trim(), parts: [{ l, from: m.index, to: m.index + m[0].length }] });
    if (!next) return;
    const cut = l.text.length;
    // an address breaks at a dot or an @, and no space belongs there
    const glue =
      kind === 'email' && (/@$|@[\w-]+\.$/.test(l.text) || /^(?:@\w|\.[a-z]{2,})/.test(next.text)) ? '' : ' ';
    for (const m of (l.text + glue + next.text).matchAll(re)) {
      const end = m.index + m[0].length;
      if (m.index >= cut || end <= cut + glue.length || (ok && !ok(m[0]))) continue;
      const first = l.text.slice(m.index);
      // the first line already holds a whole number, so the next line only happens to start with digits
      if (kind === 'iban' ? realIban(first) : ok?.(first)) continue;
      // figures stacked in a column are not one long number
      if (ok && !first.startsWith('+') && !/\p{L}/u.test(l.text.slice(0, m.index))) continue;
      into.push({
        term: m[0].trim(),
        parts: [
          { l, from: m.index, to: cut },
          { l: next, from: 0, to: end - cut - glue.length },
        ],
      });
    }
  };
  for (const l of lines) {
    const next = lineBelow(l, lines);
    for (const k of kinds) if (PATTERNS[k]) scan(l, next, k, found);
    scan(l, next, 'iban', accounts);
  }
  const inside = (a: Detail, b: Detail) =>
    a !== b &&
    a.parts.every((p) => b.parts.some((q) => p.l === q.l && p.from >= q.from && p.to <= q.to)) &&
    (a.parts.length < b.parts.length || a.term.length < b.term.length);
  // digits in the middle of a bank account number are neither a phone nor a card number
  const bank = accounts.filter((a) => realIban(a.term));
  return found.filter((a) => ![...found, ...bank].some((b) => inside(a, b)));
}

/** The line a sentence would run on to: just below, same type size, same column. */
function lineBelow(l: Line, lines: Line[]) {
  let best: Line | undefined;
  for (const o of lines) {
    const drop = (o.base - l.base) / l.size;
    if (!l.upright || !o.upright || drop < 0.7 || drop > 2.2 || Math.abs(o.size - l.size) > l.size * 0.1)
      continue;
    if (o.x0 >= l.x1 || o.x1 <= l.x0) continue;
    if (!best || o.base < best.base - 1 || (o.base < best.base + 1 && o.x0 < best.x0)) best = o;
  }
  return best;
}

export function findText({
  path,
  terms,
  wholeWord,
  patterns = [],
}: {
  path: string;
  terms: string[];
  wholeWord?: boolean;
  patterns?: string[];
}) {
  const doc = openPath(path);
  const hits: { page: number; rect: number[]; term: string }[] = [];
  const n = doc.countPages();
  for (let i = 0; i < n; i++) {
    const page = doc.loadPage(i);
    for (const term of terms) {
      if (!term.trim()) continue;
      for (const quads of page.search(term, 'ignore-case,ignore-diacritics' as any) ?? []) {
        for (const q of quads as any as number[][]) {
          const xs = [q[0], q[2], q[4], q[6]],
            ys = [q[1], q[3], q[5], q[7]];
          hits.push({
            page: i,
            term,
            rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
          });
        }
      }
    }
  }
  if (patterns.length)
    for (let i = 0; i < n; i++)
      for (const d of privateDetails(pageLines(doc.loadPage(i)), patterns))
        for (const { l, from, to } of d.parts)
          hits.push({ page: i, term: d.term, rect: [l.xs[from], l.y0, l.xe[to - 1], l.y1] });
  void wholeWord;
  return hits;
}

/** Permanently remove what lies under each rectangle, then paint it over. */
export function redact(
  {
    path,
    output,
    areas,
    color,
    terms,
    scrub,
  }: {
    path: string;
    output: string;
    areas: { page: number; rect: number[] }[];
    color: string;
    terms: string[];
    scrub: boolean;
  },
  progress: Progress,
) {
  if (!areas.length) throw new UserError('empty', 'Mark at least one area to redact.');
  const doc = openPath(path);
  const byPage = new Map<number, number[][]>();
  for (const a of areas) byPage.set(a.page, [...(byPage.get(a.page) ?? []), a.rect]);
  let k = 0;
  for (const [p, rects] of byPage) {
    progress(k++, byPage.size);
    const page = doc.loadPage(p);
    const hit = (b: number[]) => rects.some((r) => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1]);
    // annotations and form fields can carry the same words in hidden places
    for (const w of [...page.getWidgets()]) if (hit(w.getBounds())) page.deleteAnnotation(w);
    for (const a of [...page.getAnnotations()]) if (hit(a.getBounds())) page.deleteAnnotation(a);
    for (const l of [...page.getLinks()]) if (hit(l.getBounds())) page.deleteLink(l);
    for (const r of rects) page.createAnnotation('Redact').setRect(r as any);
    page.applyRedactions(
      false,
      mupdf.PDFPage.REDACT_IMAGE_PIXELS,
      mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED,
      mupdf.PDFPage.REDACT_TEXT_REMOVE,
    );
    paint(doc, p, rects, color);
  }
  const low = terms.map((t) => t.toLowerCase()).filter(Boolean);
  if (low.length) {
    const clean = (ns: OutlineNode[]): OutlineNode[] =>
      ns.flatMap((n) => {
        const kids = clean(n.children ?? []);
        return low.some((t) => n.title.toLowerCase().includes(t)) ? kids : [{ ...n, children: kids }];
      });
    const before = readOutline(doc);
    if (before.length) writeOutline(doc, clean(before));
  }
  if (scrub) {
    removeMetadata(doc);
    const names = doc.getTrailer().get('Root', 'Names');
    if (names.isDictionary()) {
      names.delete('EmbeddedFiles');
      names.delete('JavaScript');
    }
    doc.getTrailer().get('Root').delete('OpenAction');
    doc.getTrailer().get('Root').delete('StructTreeRoot');
  }
  savePath(doc, output, 'garbage=deduplicate,compress,clean,objstms,encrypt=none');
}

function paint(doc: mupdf.PDFDocument, index: number, rects: number[][], color: string) {
  const page = doc.loadPage(index);
  const g = pageGeometry(page);
  const hex = /^#?([0-9a-f]{6})$/i.exec(color)?.[1] ?? '000000';
  const rgb = [0, 2, 4].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const src = new mupdf.PDFDocument();
  const body = rects
    .map(
      (r) =>
        `${r[0].toFixed(2)} ${(g.height - r[3]).toFixed(2)} ${(r[2] - r[0]).toFixed(2)} ${(r[3] - r[1]).toFixed(2)} re f`,
    )
    .join('\n');
  src.insertPage(-1, src.addPage([0, 0, g.width, g.height], 0, src.newDictionary(), `${rgb} rg\n${body}\n`));
  stamp(doc, src, [{ page: index, from: 0 }], false);
}
