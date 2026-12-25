import { mupdf } from './mu.ts';
import { isOcrFont, scanShapes, tidyOcr } from './scan-page.ts';

export type Span = {
  text: string;
  font: string;
  family: string;
  size: number;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  serif: boolean;
  color: string;
  x0: number;
  x1: number;
  rise?: 'sup' | 'sub';
  link?: string;
};
export type Line = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  base: number;
  size: number;
  spans: Span[];
  text: string;
  upright: boolean;
  xs: number[];
  xe: number[];
};
export type Rule = { x0: number; y0: number; x1: number; y1: number; w: number; color: string };
export type Fill = { x0: number; y0: number; x1: number; y1: number; color: string };
export type Pic = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  image?: number;
  flip?: boolean;
  figure?: boolean;
};
export type Cell = {
  r: number;
  c: number;
  rs: number;
  cs: number;
  lines: Line[];
  fill?: string;
  box: [number, number, number, number];
};
export type Table = {
  kind: 'table';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  xs: number[];
  ys: number[];
  cells: Cell[];
  ruled: boolean;
  border: string;
};
export type Para = {
  kind: 'para';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  lines: Line[];
  spans: Span[];
  text: string;
  size: number;
  leading: number;
  align: 'left' | 'center' | 'right' | 'justify';
  indent: number;
  firstIndent: number;
  list?: { type: 'bullet' | 'number'; label: string; level: number };
  heading?: number;
  ruleBelow?: Rule;
};
export type Picture = { kind: 'picture'; inline: boolean } & Pic;
export type Block = Para | Table | Picture;
export type Band = { cols: { x0: number; x1: number; blocks: Block[] }[]; y0: number; y1: number };
export type PageLayout = {
  index: number;
  width: number;
  height: number;
  bands: Band[];
  lines: Line[];
  pics: Picture[];
  fills: Fill[];
  rules: Rule[];
  body: [number, number, number, number];
  header?: Line[];
  footer?: Line[];
};

const NAMES: Record<string, string> = {
  timesnewroman: 'Times New Roman',
  times: 'Times New Roman',
  timesroman: 'Times New Roman',
  nimbusroman: 'Times New Roman',
  nimbusromno9l: 'Times New Roman',
  liberationserif: 'Times New Roman',
  tinos: 'Times New Roman',
  arial: 'Arial',
  helvetica: 'Arial',
  helveticaneue: 'Arial',
  nimbussans: 'Arial',
  nimbussanl: 'Arial',
  liberationsans: 'Arial',
  arimo: 'Arial',
  arialnarrow: 'Arial Narrow',
  arialblack: 'Arial Black',
  couriernew: 'Courier New',
  courier: 'Courier New',
  nimbusmonops: 'Courier New',
  liberationmono: 'Courier New',
  cousine: 'Courier New',
  calibri: 'Calibri',
  carlito: 'Calibri',
  calibrilight: 'Calibri Light',
  cambria: 'Cambria',
  caladea: 'Cambria',
  cambriamath: 'Cambria Math',
  candara: 'Candara',
  consolas: 'Consolas',
  constantia: 'Constantia',
  corbel: 'Corbel',
  georgia: 'Georgia',
  verdana: 'Verdana',
  tahoma: 'Tahoma',
  trebuchetms: 'Trebuchet MS',
  trebuchet: 'Trebuchet MS',
  segoeui: 'Segoe UI',
  garamond: 'Garamond',
  bookantiqua: 'Book Antiqua',
  palatinolinotype: 'Palatino Linotype',
  centurygothic: 'Century Gothic',
  aptos: 'Aptos',
};

export function family(raw: string, mono: boolean, serif: boolean): string {
  let n = raw
    .replace(/^[A-Z]{6}\+/, '')
    .replace(/[,-].*$/, '')
    .replace(/(PSMT|PS|MT|Std|Pro)$/, '');
  n = n.replace(/(Bold|Italic|Oblique|Regular|Medium|SemiBold|Semibold)+$/g, '');
  const k = n.toLowerCase().replace(/[\s_]/g, '');
  if (NAMES[k]) return NAMES[k];
  if (!n || /^(F\d+|T\d+|CIDFont|GlyphLess|Type3|TT\d|CMR|CMBX|SFRM|LM)/i.test(n))
    return mono ? 'Courier New' : serif || /^(CM|SFRM|LM)/i.test(n) ? 'Times New Roman' : 'Arial';
  return n
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
}

const hex = (c: any): string => {
  if (typeof c === 'number') return '#' + (c & 0xffffff).toString(16).padStart(6, '0');
  if (!c) return '#000000';
  const a =
    c.length === 1 ? [c[0], c[0], c[0]] : c.length === 4 ? [0, 1, 2].map((i) => (1 - c[i]) * (1 - c[3])) : c;
  return (
    '#' +
    a
      .slice(0, 3)
      .map((v: number) =>
        Math.max(0, Math.min(255, Math.round(v * 255)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
};
const PUA: Record<string, string> = {
  '\uf0b7': '•',
  '\uf0a7': '▪',
  '\uf0d8': '➢',
  '\uf0fc': '✓',
  '\uf076': '❖',
  '\uf0a8': '◻',
  '\uf06f': '○',
  '\uf02d': '–',
};
const LIG: Record<string, string> = {
  '\ufb00': 'ff',
  '\ufb01': 'fi',
  '\ufb02': 'fl',
  '\ufb03': 'ffi',
  '\ufb04': 'ffl',
  '\u00a0': ' ',
  '\u00ad': '-',
};

export function pageLines(page: any): Line[] {
  const st = page.toStructuredText('preserve-whitespace,accurate-bboxes');
  try {
    return linesIn(st);
  } finally {
    st.destroy();
  }
}
function linesIn(st: any): Line[] {
  const out: Line[] = [];
  type Ch = {
    c: string;
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    base: number;
    font: any;
    name: string;
    size: number;
    color: string;
  };
  let cur: Ch[] = [],
    upright = true;
  const names = new Map<
    any,
    { name: string; family: string; bold: boolean; italic: boolean; mono: boolean; serif: boolean }
  >();
  const facts = (f: any) => {
    let v = names.get(f.pointer);
    if (!v) {
      const name = f.getName();
      const mono = f.isMono() || /mono|courier|consol/i.test(name),
        serif = f.isSerif();
      v = {
        name,
        mono,
        serif,
        family: family(name, mono, serif),
        bold: f.isBold() || /bold|black|heavy|semib|demi/i.test(name),
        italic: f.isItalic() || /ital|obli/i.test(name),
      };
      names.set(f.pointer, v);
    }
    return v;
  };
  const flush = () => {
    if (!cur.length) return;
    // split at wide gaps so table columns and tabbed text become separate segments
    let seg: Ch[] = [];
    const segs: Ch[][] = [];
    let prev: Ch | null = null;
    for (const ch of cur) {
      if (ch.c.trim() && prev && upright && ch.x0 - prev.x1 > Math.max(ch.size, prev.size) * 1.6) {
        segs.push(seg);
        seg = [];
      }
      seg.push(ch);
      if (ch.c.trim()) prev = ch;
    }
    segs.push(seg);
    for (const s of segs) {
      const l = toLine(s, upright);
      if (l) out.push(l);
    }
    cur = [];
  };
  const toLine = (chs: Ch[], up: boolean): Line | null => {
    while (chs.length && !chs[0].c.trim()) chs.shift();
    while (chs.length && !chs[chs.length - 1].c.trim()) chs.pop();
    if (!chs.length) return null;
    const weight = new Map<number, number>();
    for (const c of chs) weight.set(c.size, (weight.get(c.size) ?? 0) + 1);
    const size = [...weight].sort((a, b) => b[1] - a[1])[0][0];
    const main = chs.filter((c) => Math.abs(c.size - size) < 0.01);
    const base = main.map((c) => c.base).sort((a, b) => a - b)[main.length >> 1];
    const spans: Span[] = [];
    let last: Ch | null = null;
    for (const c of chs) {
      const f = facts(c.font);
      const rise =
        c.size < size * 0.8
          ? c.base < base - size * 0.15
            ? 'sup'
            : c.base > base + size * 0.08
              ? 'sub'
              : undefined
          : undefined;
      const s = spans[spans.length - 1];
      const same =
        s &&
        last &&
        ((s.font === f.name && s.size === c.size && s.color === c.color && s.rise === rise) || !c.c.trim());
      if (same) {
        s.text += c.c;
        s.x1 = c.x1;
      } else
        spans.push({
          text: c.c,
          font: f.name,
          family: f.family,
          size: c.size,
          bold: f.bold,
          italic: f.italic,
          mono: f.mono,
          serif: f.serif,
          color: c.color,
          x0: c.x0,
          x1: c.x1,
          rise,
        });
      last = c;
    }
    const y0 = Math.min(...main.map((c) => c.y0)),
      y1 = Math.max(...main.map((c) => c.y1));
    return {
      x0: Math.min(...chs.map((c) => c.x0)),
      x1: Math.max(...chs.map((c) => c.x1)),
      y0,
      y1,
      base,
      size,
      spans,
      text: spans.map((s) => s.text).join(''),
      upright: up,
      xs: chs.map((c) => c.x0),
      xe: chs.map((c) => c.x1),
    };
  };
  let lineBase = NaN;
  st.walk({
    beginLine(_b: any, _w: any, dir: any) {
      flush();
      upright = dir[0] > 0.98;
      lineBase = NaN;
    },
    onChar(c: string, o: any, font: any, size: number, q: any, color: any) {
      const xs = [q[0], q[2], q[4], q[6]],
        ys = [q[1], q[3], q[5], q[7]];
      const ch = PUA[c] ?? LIG[c] ?? c;
      if (ch < ' ' && ch !== '\t') return;
      if (upright && Number.isNaN(lineBase)) lineBase = o[1];
      const y0 = Math.min(...ys),
        y1 = Math.max(...ys);
      // recognized text stretches each word to fit, so only its height says how large it is
      const real = isOcrFont(facts(font).name) ? Math.round(y1 - y0) || size : size;
      cur.push({
        c: ch,
        x0: Math.min(...xs),
        x1: Math.max(...xs),
        y0,
        y1,
        base: o[1],
        font,
        name: '',
        size: Math.round(real * 20) / 20,
        color: hex(color),
      });
    },
    endLine: flush,
  } as any);
  flush();
  return joinMarkers(dropDoubles(joinOcr(out)));
}

/** Part of a line, by character range. */
function sliceLine(l: Line, a: number, b: number): Line | null {
  while (a < b && !l.text[a].trim()) a++;
  while (b > a && !l.text[b - 1].trim()) b--;
  if (a >= b) return null;
  const spans: Span[] = [];
  let at = 0;
  for (const s of l.spans) {
    const from = Math.max(a, at),
      to = Math.min(b, at + s.text.length);
    if (to > from)
      spans.push({ ...s, text: s.text.slice(from - at, to - at), x0: l.xs[from], x1: l.xe[to - 1] });
    at += s.text.length;
  }
  return {
    ...l,
    spans,
    text: l.text.slice(a, b),
    x0: l.xs[a],
    x1: l.xe[b - 1],
    xs: l.xs.slice(a, b),
    xe: l.xe.slice(a, b),
  };
}

/** Text recognition breaks lines into pieces; put neighbours on the same baseline back together. */
function joinOcr(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (const l of lines) {
    const p = out[out.length - 1];
    // a round bullet is usually read as one of these
    if (
      p &&
      isOcrFont(l.spans[0].font) &&
      /^[e°¢©®«*o0.]$/.test(p.text) &&
      Math.abs(p.base - l.base) < l.size * 0.5 &&
      l.x0 - p.x1 > l.size * 0.45 &&
      l.x0 - p.x1 < l.size * 4
    ) {
      p.text = '•';
      p.spans = [{ ...p.spans[0], text: '•' }];
      out.push(l);
      continue;
    }
    if (
      p &&
      isOcrFont(l.spans[0].font) &&
      isOcrFont(p.spans[0].font) &&
      Math.abs(p.base - l.base) < l.size * 0.35 &&
      l.x0 >= p.x1 - 2 &&
      l.x0 - p.x1 < l.size * 1.3
    ) {
      p.spans = [{ ...p.spans[0], text: `${p.text} ${l.text}`, x1: l.x1 }];
      p.xs = [...p.xs, p.x1, ...l.xs];
      p.xe = [...p.xe, l.x0, ...l.xe];
      p.text += ` ${l.text}`;
      p.x1 = l.x1;
      p.y0 = Math.min(p.y0, l.y0);
      p.y1 = Math.max(p.y1, l.y1);
      p.size = Math.max(p.size, l.size);
    } else out.push(l);
  }
  return out;
}

/** Browsers and some editors draw list bullets as little shapes. Turn those back into characters. */
function drawnBullets(lines: Line[], shapes: Shape[]) {
  for (const s of shapes) {
    const w = s.x1 - s.x0,
      h = s.y1 - s.y0;
    if (w < 1.4 || w > 9 || h / w < 0.8 || h / w > 1.25) continue;
    const l = lines
      .filter(
        (q) =>
          q.upright &&
          w > q.size * 0.14 &&
          w < q.size * 0.62 &&
          q.x0 > s.x1 &&
          q.x0 - s.x1 < q.size * 3 &&
          (s.y0 + s.y1) / 2 < q.base &&
          (s.y0 + s.y1) / 2 > q.base - q.size * 0.7,
      )
      .sort((a, b) => a.x0 - b.x0)[0];
    // legend squares in charts carry the colour of their series, bullets the colour of the text
    if (!l || BULLET.test(l.text) || (s.fill ?? s.stroke) !== l.spans[0].color) continue;
    const f = { ...l.spans[0], text: `${s.curved ? (s.fill ? '•' : '◦') : '▪'} `, x0: s.x0, x1: l.x0 };
    l.spans = [f, ...l.spans];
    l.text = f.text + l.text;
    l.xs = [s.x0, s.x1, ...l.xs];
    l.xe = [s.x1, l.x0, ...l.xe];
    l.x0 = s.x0;
  }
}

/** Rejoin a list marker with the text it belongs to. */
function joinMarkers(lines: Line[]): Line[] {
  const gone = new Set<Line>();
  for (const m of lines) {
    if (
      !m.upright ||
      !/^(?:[•●▪■◦○◻▫‣➢❖✓✔–—*·-]|o|\(?(?:\d{1,3}|[a-zA-Z]|[ivx]{1,5})[.)])$/.test(m.text.trim())
    )
      continue;
    const next = lines
      .filter(
        (l) =>
          l !== m &&
          !gone.has(l) &&
          l.upright &&
          Math.abs(l.base - m.base) < m.size * 0.4 &&
          l.x0 >= m.x1 - 1 &&
          l.x0 - m.x1 < l.size * 4.5,
      )
      .sort((a, b) => a.x0 - b.x0)[0];
    if (!next) continue;
    const sp: Span = { ...m.spans[m.spans.length - 1], text: ' ', x0: m.x1, x1: next.x0 };
    next.spans = [...m.spans, sp, ...next.spans];
    next.xs = [...m.xs, m.x1, ...next.xs];
    next.xe = [...m.xe, next.x0, ...next.xe];
    next.text = `${m.text} ${next.text}`;
    next.x0 = m.x0;
    gone.add(m);
  }
  return lines.filter((l) => !gone.has(l));
}

/** Some producers print text twice for a fake bold; keep one copy. */
function dropDoubles(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (const l of lines) {
    const twin = out.find(
      (o) =>
        o.text === l.text &&
        Math.abs(o.x0 - l.x0) < l.size * 0.15 &&
        Math.abs(o.base - l.base) < l.size * 0.15,
    );
    if (twin) {
      twin.spans.forEach((s) => {
        s.bold = true;
      });
      continue;
    }
    out.push(l);
  }
  return out;
}

type Shape = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  curved: boolean;
  fill?: string;
  stroke?: string;
  w: number;
};

function collectVectors(page: any, W: number, H: number) {
  const rules: Rule[] = [],
    fills: Fill[] = [],
    shapes: Shape[] = [];
  const read = (path: any, m: number[]) => {
    const subs: { pts: [number, number][]; closed: boolean; curved: boolean }[] = [];
    let s: any = null;
    const P = (x: number, y: number): [number, number] => [
      m[0] * x + m[2] * y + m[4],
      m[1] * x + m[3] * y + m[5],
    ];
    path.walk({
      moveTo(x: number, y: number) {
        s = { pts: [P(x, y)], closed: false, curved: false };
        subs.push(s);
      },
      lineTo(x: number, y: number) {
        s?.pts.push(P(x, y));
      },
      curveTo(a: number, b: number, c: number, d: number, x: number, y: number) {
        if (s) {
          s.curved = true;
          s.pts.push(P(a, b), P(c, d), P(x, y));
        }
      },
      closePath() {
        if (s) s.closed = true;
      },
    });
    return subs.filter((t) => t.pts.length > 1);
  };
  const box = (pts: [number, number][]) => {
    const xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  };
  const isRect = (t: any) =>
    !t.curved &&
    t.pts.length >= 4 &&
    t.pts.length <= 6 &&
    t.pts.every((p: any, i: number) => {
      const n = t.pts[(i + 1) % t.pts.length];
      return Math.abs(p[0] - n[0]) < 0.6 || Math.abs(p[1] - n[1]) < 0.6;
    });
  const seg = (a: [number, number], b: [number, number], w: number, color: string) => {
    const dx = Math.abs(a[0] - b[0]),
      dy = Math.abs(a[1] - b[1]);
    if (dy < 0.8 && dx > 4)
      rules.push({
        x0: Math.min(a[0], b[0]),
        x1: Math.max(a[0], b[0]),
        y0: (a[1] + b[1]) / 2,
        y1: (a[1] + b[1]) / 2,
        w,
        color,
      });
    else if (dx < 0.8 && dy > 4)
      rules.push({
        x0: (a[0] + b[0]) / 2,
        x1: (a[0] + b[0]) / 2,
        y0: Math.min(a[1], b[1]),
        y1: Math.max(a[1], b[1]),
        w,
        color,
      });
    else return false;
    return true;
  };
  let hidden = 0,
    unseen = 0;
  const dev = new mupdf.Device({
    fillPath(p: any, _e: any, m: any, cs: any, col: any, alpha: number) {
      if (alpha < 0.05 || hidden) return;
      const color = hex(col);
      for (const t of read(p, m)) {
        const b = box(t.pts);
        const w = b.x1 - b.x0,
          h = b.y1 - b.y0;
        if (isRect(t)) {
          if (h < 3 && w > 4)
            rules.push({ x0: b.x0, x1: b.x1, y0: (b.y0 + b.y1) / 2, y1: (b.y0 + b.y1) / 2, w: h, color });
          else if (w < 3 && h > 4)
            rules.push({ x0: (b.x0 + b.x1) / 2, x1: (b.x0 + b.x1) / 2, y0: b.y0, y1: b.y1, w, color });
          else {
            fills.push({ ...b, color });
            if (w > 2 && h > 2) shapes.push({ ...b, curved: false, fill: color, w: 0 });
          }
        } else shapes.push({ ...b, curved: t.curved, fill: color, w: 0 });
      }
      void cs;
    },
    strokePath(p: any, st: any, m: any, _cs: any, col: any, alpha: number) {
      if (alpha < 0.05 || hidden) return;
      const color = hex(col);
      let lw = 1;
      try {
        lw = (st.getLineWidth?.() ?? 1) * Math.hypot(m[0], m[1]);
      } catch {
        /* default */
      }
      for (const t of read(p, m)) {
        const pts = t.closed ? [...t.pts, t.pts[0]] : t.pts;
        let all = !t.curved;
        if (!t.curved)
          for (let i = 1; i < pts.length; i++)
            if (Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) > 0.5)
              all = seg(pts[i - 1], pts[i], lw, color) && all;
        if (!all) shapes.push({ ...box(t.pts), curved: true, stroke: color, w: lw });
      }
    },
    ignoreText() {
      unseen++;
    },
    fillShade() {
      shapes.push({ x0: 0, y0: 0, x1: 0, y1: 0, curved: true, w: 0 });
    },
  } as any);
  try {
    page.runPageContents(dev, mupdf.Matrix.identity);
  } catch {
    /* partial vectors are fine */
  }
  try {
    dev.close();
  } catch {
    /* closed */
  }
  dev.destroy();
  const inside = (r: any) => r.x1 > -2 && r.y1 > -2 && r.x0 < W + 2 && r.y0 < H + 2;
  return {
    unseen,
    rules: rules.filter(inside),
    fills: fills.filter(inside),
    shapes: shapes.filter((s) => s.x1 > s.x0 || s.y1 > s.y0).filter(inside),
  };
}

function collectPics(page: any, W: number, H: number): Pic[] {
  // the picture itself is fetched again when it is needed: holding hundreds of them would exhaust memory
  const pics: Pic[] = [];
  let nth = 0;
  const st = page.toStructuredText('preserve-images');
  st.walk({
    onImageBlock(b: any, t: any, image: any) {
      image.destroy();
      const k = nth++;
      const x0 = Math.max(0, b[0]),
        y0 = Math.max(0, b[1]),
        x1 = Math.min(W, b[2]),
        y1 = Math.min(H, b[3]);
      if (x1 - x0 < 4 || y1 - y0 < 4) return;
      pics.push({
        x0,
        y0,
        x1,
        y1,
        image: k,
        flip:
          Math.abs(t[1]) + Math.abs(t[2]) > 0.01 * (Math.abs(t[0]) + Math.abs(t[3])) || t[0] < 0 || t[3] < 0,
      });
    },
  } as any);
  st.destroy();
  return pics;
}
/** The nth picture on a page, handed to `use` while it is in memory. */
export function withPicture<T>(page: any, nth: number, use: (image: any) => T): T | undefined {
  let k = 0,
    out: T | undefined;
  const st = page.toStructuredText('preserve-images');
  try {
    st.walk({
      onImageBlock(_b: any, _t: any, image: any) {
        try {
          if (k++ === nth) out = use(image);
        } finally {
          image.destroy();
        }
      },
    } as any);
  } finally {
    st.destroy();
  }
  return out;
}

const cluster = (vals: number[], tol: number) => {
  const s = [...vals].sort((a, b) => a - b),
    out: number[][] = [];
  for (const v of s) {
    const g = out[out.length - 1];
    if (g && v - g[g.length - 1] <= tol) g.push(v);
    else out.push([v]);
  }
  return out.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
};

/** Tables drawn with ruling lines. */
function ruledTables(
  rules: Rule[],
  lines: Line[],
  fills: Fill[],
): { tables: Table[]; usedLines: Set<Line>; usedRules: Set<Rule> } {
  const T = 3;
  const hs = rules.filter((r) => r.y0 === r.y1),
    vs = rules.filter((r) => r.y0 !== r.y1);
  const parent = new Map<Rule, Rule>();
  const find = (r: Rule): Rule => {
    let p = r;
    while (parent.get(p) !== p) p = parent.get(p)!;
    parent.set(r, p);
    return p;
  };
  rules.forEach((r) => parent.set(r, r));
  const join = (a: Rule, b: Rule) => {
    const x = find(a),
      y = find(b);
    if (x !== y) parent.set(x, y);
  };
  for (const h of hs)
    for (const v of vs)
      if (v.x0 >= h.x0 - T && v.x0 <= h.x1 + T && h.y0 >= v.y0 - T && h.y0 <= v.y1 + T) join(h, v);
  const groups = new Map<Rule, Rule[]>();
  for (const r of rules) {
    const k = find(r);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const tables: Table[] = [],
    usedLines = new Set<Line>(),
    usedRules = new Set<Rule>();
  for (const g of groups.values()) {
    const gh = g.filter((r) => r.y0 === r.y1),
      gv = g.filter((r) => r.y0 !== r.y1);
    if (gh.length < 2 || gv.length < 2) continue;
    const ys = cluster(
        gh.map((r) => r.y0),
        T,
      ),
      xs = cluster(
        gv.map((r) => r.x0),
        T,
      );
    if (ys.length < 2 || xs.length < 2 || (ys.length - 1) * (xs.length - 1) < 2) continue;
    const R = ys.length - 1,
      C = xs.length - 1;
    if (R * C > 6000) continue;
    const cover = (list: Rule[], along: 'x' | 'y', at: number, a: number, b: number) => {
      const need = (b - a) * 0.6;
      let got = 0;
      for (const r of list) {
        if (along === 'x' ? Math.abs(r.y0 - at) > T : Math.abs(r.x0 - at) > T) continue;
        const lo = Math.max(a, along === 'x' ? r.x0 : r.y0),
          hi = Math.min(b, along === 'x' ? r.x1 : r.y1);
        if (hi > lo) got += hi - lo;
      }
      return got >= need;
    };
    const id = Array.from({ length: R * C }, (_, i) => i);
    const root = (i: number): number => (id[i] === i ? i : (id[i] = root(id[i])));
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++) {
        if (c < C - 1 && !cover(gv, 'y', xs[c + 1], ys[r], ys[r + 1]))
          id[root(r * C + c + 1)] = root(r * C + c);
        if (r < R - 1 && !cover(gh, 'x', ys[r + 1], xs[c], xs[c + 1]))
          id[root((r + 1) * C + c)] = root(r * C + c);
      }
    const regions = new Map<number, [number, number, number, number, number]>();
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++) {
        const k = root(r * C + c),
          b = regions.get(k);
        if (b) {
          b[0] = Math.min(b[0], r);
          b[1] = Math.min(b[1], c);
          b[2] = Math.max(b[2], r);
          b[3] = Math.max(b[3], c);
          b[4]++;
        } else regions.set(k, [r, c, r, c, 1]);
      }
    const cells: Cell[] = [];
    for (const [r0, c0, r1, c1, n] of regions.values()) {
      const make = (a: number, b: number, c: number, d: number) =>
        cells.push({
          r: a,
          c: b,
          rs: c - a + 1,
          cs: d - b + 1,
          lines: [],
          box: [xs[b], ys[a], xs[d + 1], ys[c + 1]],
        });
      if (n === (r1 - r0 + 1) * (c1 - c0 + 1)) make(r0, c0, r1, c1);
      else
        for (let r = r0; r <= r1; r++)
          for (let c = c0; c <= c1; c++)
            if (regions.get(root(r * C + c))![0] === r0 && regions.get(root(r * C + c))![1] === c0)
              make(r, c, r, c);
    }
    if (cells.length < 2) continue;
    const inTable: Line[] = [];
    for (const l of lines) {
      const cx = (l.x0 + l.x1) / 2,
        cy = (l.y0 + l.y1) / 2;
      const cell = cells.find(
        (k) => cx >= k.box[0] - 1 && cx <= k.box[2] + 1 && cy >= k.box[1] - 1 && cy <= k.box[3] + 1,
      );
      if (cell && l.upright) {
        cell.lines.push(l);
        inTable.push(l);
      }
    }
    const filled = cells.filter((k) => k.lines.length).length;
    if (filled < 2 || filled < cells.length * 0.12) continue;
    for (const k of cells) {
      k.lines.sort((a, b) => (Math.abs(a.base - b.base) < 2 ? a.x0 - b.x0 : a.base - b.base));
      const area = (k.box[2] - k.box[0]) * (k.box[3] - k.box[1]);
      for (const f of fills) {
        const w = Math.min(f.x1, k.box[2]) - Math.max(f.x0, k.box[0]),
          h = Math.min(f.y1, k.box[3]) - Math.max(f.y0, k.box[1]);
        if (w > 0 && h > 0 && w * h > area * 0.7) k.fill = f.color;
      }
    }
    inTable.forEach((l) => usedLines.add(l));
    g.forEach((r) => usedRules.add(r));
    tables.push({
      kind: 'table',
      x0: xs[0],
      y0: ys[0],
      x1: xs[C],
      y1: ys[R],
      xs,
      ys,
      cells,
      ruled: true,
      border: gh[0].color,
    });
  }
  return { tables, usedLines, usedRules };
}

type Row = { y0: number; y1: number; base: number; segs: Line[] };
export function toRows(lines: Line[]): Row[] {
  const rows: Row[] = [];
  for (const l of [...lines].sort((a, b) => a.base - b.base || a.x0 - b.x0)) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(l.base - r.base) < Math.max(2, l.size * 0.35)) {
      r.segs.push(l);
      r.y0 = Math.min(r.y0, l.y0);
      r.y1 = Math.max(r.y1, l.y1);
    } else rows.push({ y0: l.y0, y1: l.y1, base: l.base, segs: [l] });
  }
  rows.forEach((r) => r.segs.sort((a, b) => a.x0 - b.x0));
  return rows;
}

/** Tables without lines, recognised by columns that stay aligned over several rows. */
function alignedTables(lines: Line[], fills: Fill[]): { tables: Table[]; used: Set<Line> } {
  const rows = toRows(lines.filter((l) => l.upright));
  const tables: Table[] = [],
    used = new Set<Line>();
  const channels = (rs: Row[]) => {
    const iv = rs.flatMap((r) => r.segs.map((s) => [s.x0, s.x1])).sort((a, b) => a[0] - b[0]);
    const cols: number[][] = [];
    for (const [a, b] of iv) {
      const c = cols[cols.length - 1];
      if (c && a < c[1] + 5) c[1] = Math.max(c[1], b);
      else cols.push([a, b]);
    }
    return cols;
  };
  let i = 0;
  while (i < rows.length) {
    if (rows[i].segs.length < 2) {
      i++;
      continue;
    }
    let j = i,
      best = -1,
      cols: number[][] = [];
    while (j < rows.length) {
      if (j > i && rows[j].y0 - rows[j - 1].y1 > Math.max(14, (rows[j].y1 - rows[j].y0) * 1.8)) break;
      const c = channels(rows.slice(i, j + 1));
      if (c.length < 2) break;
      if (rows[j].segs.length >= 2) {
        best = j;
        cols = c;
      }
      j++;
    }
    const block = best >= 0 ? rows.slice(i, best + 1) : [];
    if (block.length >= 4) {
      // a heading that nearly touches its neighbour can hide a column: look for gaps most rows agree on
      const words = block.flatMap((r, ri) =>
        r.segs.flatMap((l) =>
          [...l.text.matchAll(/\S+/g)].map((m) => ({
            ri,
            a: l.xs[m.index],
            b: l.xe[m.index + m[0].length - 1],
          })),
        ),
      );
      const lo = cols[0][0],
        hi = cols[cols.length - 1][1];
      const need = Math.floor(block.length * 0.12);
      const cuts: number[] = [];
      const spanOf = new Map<number, [number, number]>();
      let from = -1;
      for (let x = lo; x <= hi + 0.5; x += 0.5) {
        const crossing = new Set(words.filter((w) => w.a < x && w.b > x).map((w) => w.ri)).size;
        if (crossing <= need) {
          if (from < 0) from = x;
        } else {
          if (from > lo && x - from >= 2.5) {
            cuts.push((from + x) / 2);
            spanOf.set((from + x) / 2, [from, x]);
          }
          from = -1;
        }
      }
      const real = cuts.filter((x) => {
        const n = block.filter((r) => {
          const ws = words.filter((w) => block[w.ri] === r);
          const L = ws.filter((w) => w.b <= x + 1).at(-1),
            R = ws.find((w) => w.a >= x - 1);
          return L && R && R.a - L.b > 6;
        }).length;
        return n >= block.length * 0.6;
      });
      if (real.length + 1 > cols.length) {
        for (const r of block) {
          r.segs = r.segs.flatMap((l) => {
            const parts: Line[] = [];
            let a = 0;
            for (const x of real) {
              if (x <= l.x0 || x >= l.x1) continue;
              // break at the widest word gap that touches the empty strip between the two columns
              const [g0, g1] = spanOf.get(x)!;
              if (l.xs[a] >= g0 - 1 || l.x1 <= g1 + 1) continue; // it already starts or ends in this gap
              let k = -1,
                best = -Infinity;
              for (let q = a + 1; q < l.text.length; q++) {
                if (!l.text[q].trim() || l.text[q - 1].trim()) continue;
                let e = q - 1;
                while (e > a && !l.text[e].trim()) e--;
                const off = Math.max(0, g0 - l.xs[q], l.xe[e] - g1);
                if (off > l.size * 0.8) continue;
                const score = l.xs[q] - l.xe[e] - off * 2;
                if (score > best) {
                  best = score;
                  k = q;
                }
              }
              if (k < 0) continue;
              const part = sliceLine(l, a, k);
              if (part) {
                parts.push(part);
                a = k;
              }
            }
            const tail = sliceLine(l, a, l.text.length);
            if (tail) parts.push(tail);
            if (parts.length > 1) used.add(l);
            return parts.length > 1 ? parts : [l];
          });
        }
        const edges = [lo, ...real, hi + 1];
        cols = edges.slice(0, -1).map((e, k) => {
          const ws = words.filter((w) => (w.a + w.b) / 2 >= e && (w.a + w.b) / 2 < edges[k + 1]);
          return ws.length
            ? [
                Math.max(e, Math.min(...ws.map((w) => w.a))),
                Math.min(edges[k + 1], Math.max(...ws.map((w) => w.b))),
              ]
            : [e, edges[k + 1]];
        });
      }
    }
    const multi = block.filter((r) => r.segs.length >= 2).length;
    const segs = block.flatMap((r) => r.segs);
    const words = segs.reduce((a, s) => a + s.text.split(/\s+/).length, 0) / Math.max(1, segs.length);
    if (
      block.length >= 3 &&
      multi >= 3 &&
      multi >= block.length * 0.6 &&
      words <= 6 &&
      !(cols.length === 2 && words > 4.5)
    ) {
      const xs = [cols[0][0] - 3];
      for (let k = 1; k < cols.length; k++) xs.push((cols[k - 1][1] + cols[k][0]) / 2);
      xs.push(cols[cols.length - 1][1] + 3);
      const ys = [block[0].y0 - 1.5];
      for (let k = 1; k < block.length; k++) ys.push((block[k - 1].y1 + block[k].y0) / 2);
      ys.push(block[block.length - 1].y1 + 1.5);
      const cells: Cell[] = [];
      block.forEach((r, ri) => {
        const slot = cols.map((_, c) =>
          r.segs.filter((s) => {
            const m = (s.x0 + s.x1) / 2;
            return m >= xs[c] && m < xs[c + 1];
          }),
        );
        // a heading can sit off its own column (left-aligned over right-aligned numbers): use the empty neighbour
        for (let c = 0; c < cols.length; c++) {
          if (slot[c].length < 2) continue;
          if (c + 1 < cols.length && !slot[c + 1].length) slot[c + 1].push(slot[c].pop()!);
          else if (c > 0 && !slot[c - 1].length) slot[c - 1].push(slot[c].shift()!);
        }
        for (let c = 0; c < cols.length; c++) {
          const box: [number, number, number, number] = [xs[c], ys[ri], xs[c + 1], ys[ri + 1]];
          const fill = fills.find(
            (f) =>
              f.x0 <= box[0] + 4 &&
              f.x1 >= box[2] - 4 &&
              f.y0 <= box[1] + 4 &&
              f.y1 >= box[3] - 4 &&
              f.y1 - f.y0 < 80,
          )?.color;
          cells.push({ r: ri, c, rs: 1, cs: 1, box, fill, lines: slot[c] });
        }
      });
      segs.forEach((s) => used.add(s));
      tables.push({
        kind: 'table',
        x0: xs[0],
        y0: ys[0],
        x1: xs[xs.length - 1],
        y1: ys[ys.length - 1],
        xs,
        ys,
        cells,
        ruled: false,
        border: '#000000',
      });
      i = best + 1;
    } else i++;
  }
  return { tables, used };
}

/** Group leftover vector art (charts, logos, diagrams) into figures. */
function figures(shapes: Shape[], tables: Table[], W: number, H: number): Pic[] {
  const free = shapes.filter((s) => {
    const w = s.x1 - s.x0,
      h = s.y1 - s.y0;
    if (w > W * 0.85 && h > H * 0.6) return false;
    return !tables.some((t) => s.x0 >= t.x0 - 4 && s.x1 <= t.x1 + 4 && s.y0 >= t.y0 - 4 && s.y1 <= t.y1 + 4);
  });
  const groups: (Shape & { n: number; curves: number; solid: number })[] = [];
  for (const s of free) {
    let g = { ...s, n: 1, curves: s.curved ? 1 : 0, solid: s.fill ? 1 : 0 };
    for (let k = groups.length - 1; k >= 0; k--) {
      const o = groups[k];
      if (g.x0 - 8 < o.x1 && g.x1 + 8 > o.x0 && g.y0 - 8 < o.y1 && g.y1 + 8 > o.y0) {
        g = {
          ...g,
          x0: Math.min(g.x0, o.x0),
          y0: Math.min(g.y0, o.y0),
          x1: Math.max(g.x1, o.x1),
          y1: Math.max(g.y1, o.y1),
          n: g.n + o.n,
          curves: g.curves + o.curves,
          solid: g.solid + o.solid,
        };
        groups.splice(k, 1);
      }
    }
    groups.push(g);
  }
  return groups
    .filter(
      (g) =>
        g.x1 - g.x0 > 18 &&
        g.y1 - g.y0 > 14 &&
        (g.curves >= 3 ||
          (g.n >= 4 && g.curves >= 1) ||
          (g.n >= 5 && g.solid >= 2 && g.x1 - g.x0 > 60 && g.y1 - g.y0 > 60) ||
          (g.n === 1 && g.curves === 1 && !!g.fill && g.x1 - g.x0 < W * 0.7)),
    )
    .map((g) => ({
      x0: Math.max(0, g.x0 - 2),
      y0: Math.max(0, g.y0 - 2),
      x1: Math.min(W, g.x1 + 2),
      y1: Math.min(H, g.y1 + 2),
      figure: true,
    }));
}

type Item = { x0: number; y0: number; x1: number; y1: number; line?: Line; block?: Block };

/** Split a page into full-width bands, each with one or more columns, in reading order. */
function toBands(items: Item[]): { items: Item[][]; y0: number; y1: number }[] {
  if (!items.length) return [];
  const sorted = [...items].sort((a, b) => a.y0 - b.y0);
  const rows: { items: Item[]; y0: number; y1: number }[] = [];
  for (const it of sorted) {
    const r = rows[rows.length - 1];
    if (r && it.y0 < r.y1 - 1.5) {
      r.items.push(it);
      r.y1 = Math.max(r.y1, it.y1);
    } else rows.push({ items: [it], y0: it.y0, y1: it.y1 });
  }
  const gutter = (its: Item[]): number[] | null => {
    const iv = its.map((i) => [i.x0, i.x1]).sort((a, b) => a[0] - b[0]);
    const cuts: number[] = [];
    let end = iv[0][1];
    for (const [a, b] of iv) {
      if (a - end > 9) cuts.push((a + end) / 2);
      end = Math.max(end, b);
    }
    if (!cuts.length || cuts.length > 3) return null;
    const cols = [-Infinity, ...cuts, Infinity]
      .slice(0, -1)
      .map((c, i) => its.filter((t) => t.x0 >= c && t.x0 < [...cuts, Infinity][i]));
    const span = (c: Item[]) => Math.max(...c.map((t) => t.y1)) - Math.min(...c.map((t) => t.y0));
    const tall = Math.max(...cols.map(span));
    const ok =
      cols.every(
        (c) => (c.filter((t) => t.line).length >= 3 || c.some((t) => t.block)) && span(c) > tall * 0.25,
      ) && cols.filter((c) => c.filter((t) => t.line).length >= 3).length >= 1;
    return ok ? cuts : null;
  };
  const out: { items: Item[][]; y0: number; y1: number }[] = [];
  const push = (cols: Item[][], y0: number, y1: number) => {
    const p = out[out.length - 1];
    if (cols.length === 1 && p?.items.length === 1) {
      p.items[0].push(...cols[0]);
      p.y1 = y1;
    } else out.push({ items: cols, y0, y1 });
  };
  let i = 0;
  while (i < rows.length) {
    let hit = -1,
      cuts: number[] = [];
    const acc: Item[] = [];
    for (let j = i; j < rows.length; j++) {
      acc.push(...rows[j].items);
      const g = acc.length >= 6 || rows[j].items.length > 3 ? gutter(acc) : null;
      if (g) {
        hit = j;
        cuts = g;
      } else if (hit >= 0) break;
      else if (j - i > 40) break;
    }
    if (hit >= 0) {
      const all = rows.slice(i, hit + 1).flatMap((r) => r.items);
      const e = [...cuts, Infinity];
      push(
        [-Infinity, ...cuts].map((c, k) => all.filter((t) => t.x0 >= c && t.x0 < e[k])),
        rows[i].y0,
        rows[hit].y1,
      );
      i = hit + 1;
    } else {
      push([rows[i].items], rows[i].y0, rows[i].y1);
      i++;
    }
  }
  return out;
}

const BULLET = /^([•●▪■◦○◻▫‣➢❖✓✔–—*·-]|o(?=\s))\s*/;
const NUMBER = /^(\(?(?:\d{1,3}|[a-zA-Z]|[ivxIVX]{1,5})[.)])\s+/;

function buildParas(lines: Line[], x0: number, x1: number): Para[] {
  const rows = toRows(lines);
  type Merged = Line & { segs: number };
  const ls: Merged[] = rows.map((r) => {
    if (r.segs.length === 1) return { ...r.segs[0], segs: 1 };
    const spans: Span[] = [];
    r.segs.forEach((s, i) => {
      if (i)
        spans.push({
          ...s.spans[0],
          text: BULLET.test(r.segs[0].text) && r.segs[0].text.length < 4 && i === 1 ? ' ' : '\t',
        });
      spans.push(...s.spans);
    });
    const big = r.segs.reduce((a, b) => (b.text.length > a.text.length ? b : a));
    return {
      ...big,
      x0: r.segs[0].x0,
      x1: Math.max(...r.segs.map((s) => s.x1)),
      y0: r.y0,
      y1: r.y1,
      spans,
      text: spans.map((s) => s.text).join(''),
      segs: r.segs.length,
    };
  });
  const width = x1 - x0;
  const paras: Para[] = [];
  let cur: Merged[] = [];
  const isBold = (l: Line) => l.spans.every((s) => s.bold || !s.text.trim());
  const flush = () => {
    if (cur.length) paras.push(makePara(cur, x0, x1));
    cur = [];
  };
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i],
      p = cur[cur.length - 1];
    if (p) {
      const gap = l.base - p.base;
      const lead =
        cur.length > 1 ? (p.base - cur[0].base) / (cur.length - 1) : Math.max(l.size, p.size) * 1.2;
      const starts = BULLET.test(l.text) || NUMBER.test(l.text);
      const shortPrev = p.x1 < x1 - Math.max(width * 0.14, l.size * 3);
      const firstWord = l.spans[0] ? l.text.split(/\s/)[0].length * l.size * 0.5 : 0;
      const roomy = p.x1 + firstWord + l.size * 0.5 < x1;
      const centered = Math.abs((p.x0 + p.x1) / 2 - (l.x0 + l.x1) / 2) < 2 && Math.abs(p.x0 - l.x0) > 3;
      const brk =
        l.upright !== p.upright ||
        gap > Math.max(lead * 1.32, l.size * 1.2 * 1.25 + (cur.length > 1 ? 0 : l.size * 0.35)) ||
        Math.abs(l.size - p.size) > Math.max(l.size, p.size) * 0.09 ||
        (isBold(l) !== isBold(p) && (isBold(p) ? roomy || cur.every(isBold) : isBold(l))) ||
        starts ||
        l.segs > 1 ||
        p.segs > 1 ||
        (shortPrev &&
          roomy &&
          !centered &&
          (/[.!?:;”"')]$/.test(p.text.trim()) || (/^[A-Z0-9]/.test(l.text) && p.x1 < x1 - width * 0.3))) ||
        (l.x0 - Math.min(...cur.map((c) => c.x0)) > l.size * 1.1 &&
          !centered &&
          /[.!?:”"]$/.test(p.text.trim()) &&
          cur.length > 0 &&
          !(cur.length === 1 && (BULLET.test(p.text) || NUMBER.test(p.text))));
      if (brk) flush();
    }
    cur.push(l);
  }
  flush();
  return paras;
}

function makePara(ls: (Line & { segs: number })[], x0: number, x1: number): Para {
  const size = ls.reduce((a, l) => a + l.size, 0) / ls.length;
  const leading = ls.length > 1 ? (ls[ls.length - 1].base - ls[0].base) / (ls.length - 1) : size * 1.2;
  const spans: Span[] = [];
  let list: Para['list'];
  let textX = ls[0].x0;
  ls.forEach((l, i) => {
    let ss = l.spans.map((s) => ({ ...s }));
    if (i === 0) {
      const b = BULLET.exec(l.text),
        n = NUMBER.exec(l.text);
      const m = b && l.text.length > b[0].length && !/^[-–—*]\S/.test(l.text) ? b : n;
      if (m && l.text.length > m[0].length) {
        list = { type: m === b ? 'bullet' : 'number', label: m[1], level: 0 };
        let cut = m[0].length;
        while (cut > 0 && ss.length) {
          if (ss[0].text.length <= cut) {
            cut -= ss[0].text.length;
            ss.shift();
          } else {
            const f = cut / ss[0].text.length;
            ss[0].x0 += (ss[0].x1 - ss[0].x0) * f;
            ss[0].text = ss[0].text.slice(cut);
            cut = 0;
          }
        }
        if (ss[0]) {
          ss[0].text = ss[0].text.replace(/^\s+/, '');
          textX = ss[0].x0;
        }
      }
    } else if (spans.length) {
      const last = spans[spans.length - 1];
      if (/[a-z]-$/.test(last.text) && /^[a-z]/.test(ss[0]?.text ?? ''))
        last.text = last.text.slice(0, -1) + '\u00ad';
      else if (!/\s$/.test(last.text) && !(isCjk(last.text.slice(-1)) && isCjk(ss[0]?.text[0] ?? '')))
        last.text += ' ';
    }
    ss = ss.filter((s) => s.text);
    for (const s of ss) {
      const p = spans[spans.length - 1];
      if (
        p &&
        p.family === s.family &&
        p.bold === s.bold &&
        p.italic === s.italic &&
        p.color === s.color &&
        p.rise === s.rise &&
        p.link === s.link &&
        Math.abs(p.size - s.size) < 0.3
      ) {
        p.text += s.text;
        p.x1 = s.x1;
      } else spans.push(s);
    }
  });
  const near = (a: number, b: number, t = 3) => Math.abs(a - b) <= t;
  const body = ls.slice(0, -1);
  const mid = (l: Line) => (l.x0 + l.x1) / 2,
    cm = (x0 + x1) / 2;
  const w = x1 - x0;
  let align: Para['align'] = 'left';
  if (ls.length > 1) {
    const lefts = ls.slice(1).every((l) => near(l.x0, ls[1].x0));
    const rights = body.every((l) => near(l.x1, body[0].x1, 2.5));
    if (ls.every((l) => near(mid(l), mid(ls[0]), 3)) && !ls.every((l) => near(l.x0, ls[0].x0)))
      align = 'center';
    else if (lefts && rights && body.length > 1 && near(body[0].x1, x1, w * 0.06)) align = 'justify';
    else if (!lefts && ls.every((l) => near(l.x1, ls[0].x1))) align = 'right';
  } else {
    const l = ls[0];
    if (list) {
      /* list items keep their own indent */
    } else if (l.segs === 1 && near(mid(l), cm, Math.max(4, w * 0.015)) && l.x0 > x0 + w * 0.06)
      align = 'center';
    else if (l.segs === 1 && near(l.x1, x1, 3) && l.x0 > x0 + w * 0.45) align = 'right';
  }
  const rest = ls.length > 1 ? Math.min(...ls.slice(1).map((l) => l.x0)) : textX;
  const indent = align === 'center' || align === 'right' ? 0 : Math.max(0, (list ? textX : rest) - x0);
  const firstIndent =
    align === 'center' || align === 'right' || list
      ? 0
      : Math.max(-indent, ls[0].x0 - (ls.length > 1 ? rest : ls[0].x0));
  return {
    kind: 'para',
    lines: ls,
    spans,
    text: spans
      .map((s) => s.text)
      .join('')
      .replace(/\u00ad/g, ''),
    size,
    leading,
    align,
    indent,
    firstIndent,
    list,
    x0: Math.min(...ls.map((l) => l.x0)),
    x1: Math.max(...ls.map((l) => l.x1)),
    y0: ls[0].y0,
    y1: ls[ls.length - 1].y1,
  };
}
const isCjk = (c: string) => /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/.test(c);

export type LayoutOptions = {
  looseTables?: boolean;
  pages?: number[];
  onPage?: (i: number, n: number) => void;
};

export function analyse(doc: any, opt: LayoutOptions = {}): PageLayout[] {
  const n = doc.countPages();
  const list = opt.pages ?? Array.from({ length: n }, (_, i) => i);
  const raw = list.map((i, k) => {
    opt.onPage?.(k, list.length);
    const page = doc.loadPage(i);
    const b = page.getBounds();
    const width = b[2] - b[0],
      height = b[3] - b[1];
    const lines = pageLines(page);
    let links: { b: number[]; uri: string }[] = [];
    try {
      links = page
        .getLinks()
        .filter((l: any) => /^(https?|mailto):/i.test(l.getURI()))
        .map((l: any) => ({ b: l.getBounds(), uri: l.getURI() }));
    } catch {
      /* no links */
    }
    for (const l of lines)
      for (const s of l.spans) {
        const m = (s.x0 + s.x1) / 2,
          y = (l.y0 + l.y1) / 2;
        const k2 = links.find((q) => m >= q.b[0] && m <= q.b[2] && y >= q.b[1] - 1 && y <= q.b[3] + 1);
        if (k2) s.link = k2.uri;
      }
    const vec = collectVectors(page, width, height);
    drawnBullets(lines, vec.shapes);
    let pics = collectPics(page, width, height);
    // a scan with a text layer: keep the text, and only the parts of the picture that are not text
    const mid = (l: Line, q: Pic) =>
      (l.x0 + l.x1) / 2 > q.x0 &&
      (l.x0 + l.x1) / 2 < q.x1 &&
      (l.y0 + l.y1) / 2 > q.y0 &&
      (l.y0 + l.y1) / 2 < q.y1;
    const back =
      vec.unseen || lines.some((l) => isOcrFont(l.spans[0].font))
        ? pics.filter(
            (q) =>
              (q.x1 - q.x0) * (q.y1 - q.y0) > width * height * 0.3 &&
              lines.filter((l) => mid(l, q)).length > lines.length * 0.5,
          )
        : [];
    if (back.length) {
      const found = scanShapes(page, lines, width, height);
      vec.rules.push(...found.rules);
      const figs = found.figs.filter((f) => {
        const own = lines.filter((l) => mid(l, f));
        return (
          own.reduce((a, l) => a + (l.x1 - l.x0) * (l.y1 - l.y0), 0) < (f.x1 - f.x0) * (f.y1 - f.y0) * 0.3
        );
      });
      const drop = new Set(lines.filter((l) => figs.some((f) => mid(l, f))));
      lines.splice(0, lines.length, ...lines.filter((l) => !drop.has(l)));
      pics = [...pics.filter((q) => !back.includes(q)), ...figs];
    }
    page.destroy();
    return { index: i, width, height, lines, pics, ...vec };
  });
  tidyOcr(raw.map((p) => p.lines));
  const weights = new Map<number, number>();
  for (const p of raw)
    for (const l of p.lines) {
      const k = Math.round(l.size * 2) / 2;
      weights.set(k, (weights.get(k) ?? 0) + l.text.length);
    }
  const bodySize = [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11;
  const running = findRunning(raw, bodySize);
  const vocab = new Set(
    raw.flatMap((p) => p.lines.flatMap((l) => l.text.toLowerCase().match(/[a-z]{4,}/g) ?? [])),
  );

  return raw.map((p) => {
    const header = p.lines.filter((l) => running.has(l) && l.y0 < p.height / 2),
      footer = p.lines.filter((l) => running.has(l) && l.y0 >= p.height / 2);
    let lines = p.lines.filter(
      (l) => !running.has(l) && l.x1 > 0 && l.y1 > 0 && l.x0 < p.width && l.y0 < p.height,
    );
    // slanted oversized text is a watermark, not content
    lines = lines.filter((l) => l.upright || l.size < 28);
    const { tables, usedLines, usedRules } = ruledTables(p.rules, lines, p.fills);
    lines = lines.filter((l) => !usedLines.has(l));
    const scan = p.pics.some((q) => (q.x1 - q.x0) * (q.y1 - q.y0) > p.width * p.height * 0.8);
    const loose: Shape[] = p.rules
      .filter((r) => !usedRules.has(r))
      .map((r) => ({ x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1, curved: false, w: r.w }));
    const figs = scan ? [] : figures([...p.shapes, ...loose], tables, p.width, p.height);
    const within = (l: { x0: number; y0: number; x1: number; y1: number }, f: Pic) =>
      (l.x0 + l.x1) / 2 > f.x0 &&
      (l.x0 + l.x1) / 2 < f.x1 &&
      (l.y0 + l.y1) / 2 > f.y0 &&
      (l.y0 + l.y1) / 2 < f.y1;
    for (const f of figs)
      for (const l of lines)
        if (
          within(l, f) ||
          (l.text.length < 24 &&
            l.x1 > f.x0 - 26 &&
            l.x0 < f.x1 + 6 &&
            l.y1 > f.y0 - 12 &&
            l.y0 < f.y1 + 16 &&
            (l.size < bodySize * 0.95 || l.text.length < 9) &&
            f.x1 - f.x0 > 100)
        ) {
          f.x0 = Math.min(f.x0, l.x0 - 1);
          f.x1 = Math.max(f.x1, l.x1 + 1);
          f.y0 = Math.min(f.y0, l.y0 - 1);
          f.y1 = Math.max(f.y1, l.y1 + 1);
        }
    lines = lines.filter((l) => !figs.some((f) => within(l, f)));
    const pics: Pic[] = [...p.pics.filter((q) => !figs.some((f) => within(q, f))), ...figs];
    const at =
      opt.looseTables === false ? { tables: [], used: new Set<Line>() } : alignedTables(lines, p.fills);
    lines = lines.filter((l) => !at.used.has(l));
    const allTables = [...tables, ...at.tables];
    const pictures: Picture[] = pics.map((q) => {
      const big = (q.x1 - q.x0) * (q.y1 - q.y0) > p.width * p.height * 0.6;
      const beside = [...lines, ...allTables].some((l) => l.y1 > q.y0 + 2 && l.y0 < q.y1 - 2);
      return { kind: 'picture', inline: !big && !beside, ...q };
    });
    const items: Item[] = [
      ...lines.map((l) => ({ x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, line: l })),
      ...allTables.map((t) => ({ x0: t.x0, y0: t.y0, x1: t.x1, y1: t.y1, block: t as Block })),
      ...pictures
        .filter((q) => q.inline)
        .map((q) => ({ x0: q.x0, y0: q.y0, x1: q.x1, y1: q.y1, block: q as Block })),
    ];
    const bands: Band[] = toBands(items).map((b) => ({
      y0: b.y0,
      y1: b.y1,
      cols: b.items.map((its) => {
        const x0 = Math.min(...its.map((t) => t.x0)),
          x1 = Math.max(...its.map((t) => t.x1));
        const blocks: Block[] = its.filter((t) => t.block).map((t) => t.block!);
        // paragraphs never run across a table or picture
        const stops = blocks.map((k) => k.y0).sort((a, c) => a - c);
        const groups = new Map<number, Line[]>();
        for (const t of its)
          if (t.line) {
            const k = stops.filter((s) => s < t.y0 + 1).length;
            groups.set(k, [...(groups.get(k) ?? []), t.line]);
          }
        for (const g of groups.values()) blocks.push(...buildParas(g, x0, x1));
        blocks.sort((a, c) => a.y0 - c.y0);
        return { x0, x1, blocks };
      }),
    }));
    for (const b of bands)
      for (const c of b.cols)
        for (const k of c.blocks) {
          if (k.kind !== 'para') continue;
          for (const s of k.spans)
            s.text = s.text
              .replace(/([A-Za-z]+)\u00ad([a-z]+)/g, (_m, a, z) =>
                vocab.has((a + z).toLowerCase()) || !(vocab.has(a.toLowerCase()) && vocab.has(z))
                  ? a + z
                  : `${a}-${z}`,
              )
              .replace(/\u00ad/g, '');
          k.text = k.spans.map((s) => s.text).join('');
          const bold = k.spans.every((s) => s.bold || !s.text.trim());
          const ratio = k.size / bodySize;
          if (
            k.list?.type === 'number' &&
            k.lines.length === 1 &&
            (ratio >= 1.12 || (bold && k.text.length < 80 && !/[.;,]$/.test(k.text)))
          ) {
            // a numbered heading keeps its number as text
            k.spans[0].text = `${k.list.label} ${k.spans[0].text}`;
            k.text = `${k.list.label} ${k.text}`;
            k.list = undefined;
            k.indent = 0;
          }
          if (k.text.length < 200 && !k.list && k.lines.length <= 3 && /\p{L}/u.test(k.text)) {
            if (ratio >= 1.7) k.heading = 1;
            else if (ratio >= 1.3) k.heading = 2;
            else if (ratio >= 1.12) k.heading = 3;
            else if (bold && k.lines.length === 1 && k.text.length < 90 && !/[.,;]$/.test(k.text.trim()))
              k.heading = 4;
          }
          const under = p.rules.find(
            (r) =>
              r.y0 === r.y1 &&
              !usedRules.has(r) &&
              r.y0 > k.y1 - 3 &&
              r.y0 < k.y1 + 10 &&
              r.x1 - r.x0 > (c.x1 - c.x0) * 0.6,
          );
          if (under) k.ruleBelow = under;
        }
    const xs0 = items.map((t) => t.x0),
      xs1 = items.map((t) => t.x1),
      ys0 = items.map((t) => t.y0),
      ys1 = items.map((t) => t.y1);
    const body: PageLayout['body'] = items.length
      ? [Math.min(...xs0), Math.min(...ys0), Math.max(...xs1), Math.max(...ys1)]
      : [72, 72, p.width - 72, p.height - 72];
    return {
      index: p.index,
      width: p.width,
      height: p.height,
      bands,
      lines: p.lines,
      pics: pictures,
      fills: p.fills,
      rules: p.rules,
      body,
      header,
      footer,
    };
  });
}

/** Lines that repeat at the same place on most pages: running heads, page numbers. */
function findRunning(pages: { height: number; lines: Line[] }[], bodySize: number): Set<Line> {
  const out = new Set<Line>();
  // a bare page number in the margin is a footer even in a one-page file
  for (const p of pages)
    for (const l of p.lines)
      if (
        l.upright &&
        (l.y1 < p.height * 0.07 || l.y0 > p.height * 0.92) &&
        /^(?:page\s*)?[-–]?\s*\d{1,4}\s*[-–]?(?:\s*(?:of|\/)\s*\d{1,4})?$/i.test(l.text.trim())
      )
        out.add(l);
  if (pages.length < 3) return out;
  const seen = new Map<string, Line[]>();
  for (const p of pages)
    for (const l of p.lines) {
      if (!l.upright || (l.y1 > p.height * 0.1 && l.y0 < p.height * 0.9)) continue;
      const k = `${l.text.trim().replace(/\d+/g, '#')}|${Math.round(l.base / 4)}`;
      seen.set(k, [...(seen.get(k) ?? []), l]);
    }
  for (const ls of seen.values()) {
    // "Chapter 1", "Chapter 2" in large type are titles that happen to sit at the top
    const titles = ls[0].size > bodySize * 1.3 && new Set(ls.map((l) => l.text.trim())).size > 1;
    if (!titles && ls.length >= Math.max(3, pages.length * 0.6)) ls.forEach((l) => out.add(l));
  }
  return out;
}

export function plainText(p: PageLayout): string {
  return p.bands
    .flatMap((b) =>
      b.cols.flatMap((c) =>
        c.blocks.map((k) =>
          k.kind === 'para'
            ? (k.list ? `${k.list.label} ` : '') + k.text
            : k.kind === 'table'
              ? tableText(k)
              : '',
        ),
      ),
    )
    .filter(Boolean)
    .join('\n\n');
}
export function cellText(c: Cell): string {
  const rows = toRows(c.lines);
  return rows.map((r) => r.segs.map((s) => s.text.trim()).join(' ')).join('\n');
}
function tableText(t: Table) {
  return t.ys
    .slice(0, -1)
    .map((_, r) =>
      t.cells
        .filter((c) => c.r === r)
        .sort((a, b) => a.c - b.c)
        .map((c) => cellText(c).replace(/\n/g, ' '))
        .join('\t'),
    )
    .join('\n');
}
