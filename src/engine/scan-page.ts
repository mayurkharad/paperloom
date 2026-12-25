import { mupdf, GRAY } from './mu.ts';
import type { Line, Pic, Rule } from './layout.ts';

export const isOcrFont = (name: string) => /glyphless/i.test(name);

let helv: any;
const unit = new Map<string, number>();
const advance = (c: string) => {
  let v = unit.get(c);
  if (v === undefined) {
    helv ??= new (mupdf as any).Font('Helvetica');
    v = helv.advanceGlyph(helv.encodeCharacter(c.codePointAt(0)!)) || 0.5;
    unit.set(c, v!);
  }
  return v!;
};

/** Recognized text has a different size for every word. Give each line one honest size and the document a few. */
export function tidyOcr(pages: Line[][]): void {
  const all = pages.flat().filter((l) => isOcrFont(l.spans[0]?.font ?? ''));
  if (!all.length) return;
  const ratios = all
    .filter((l) => l.text.length > 18)
    .map((l) => (l.x1 - l.x0) / [...l.text].reduce((a, c) => a + advance(c), 0) / l.size)
    .sort((a, b) => a - b);
  const k = ratios.length ? Math.max(0.8, Math.min(1.2, ratios[ratios.length >> 1])) : 1;
  const count = new Map<number, number>();
  for (const l of all) {
    const s = Math.round(l.size * k * 2) / 2;
    count.set(s, (count.get(s) ?? 0) + l.text.length);
  }
  const kept: number[] = [];
  for (const [s] of [...count].sort((a, b) => b[1] - a[1]))
    if (!kept.some((q) => Math.abs(q - s) <= Math.max(1, q * 0.13))) kept.push(s);
  for (const l of all) {
    const s = l.size * k;
    l.size = kept.reduce((a, b) => (Math.abs(b - s) < Math.abs(a - s) ? b : a));
    l.spans = [
      {
        ...l.spans[0],
        text: l.text,
        x0: l.x0,
        x1: l.x1,
        size: l.size,
        family: 'Arial',
        mono: false,
        bold: false,
        italic: false,
        color: '#000000',
        rise: undefined,
      },
    ];
  }
}

/** 1 where a pixel is clearly darker than the paper. */
function darkness(px: ArrayLike<number>, w: number, h: number, st: number): Uint8Array {
  const hist = new Uint32Array(256);
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) hist[px[y * st + x]]++;
  let paper = 255,
    best = 0;
  for (let v = 90; v < 256; v++)
    if (hist[v] > best) {
      best = hist[v];
      paper = v;
    }
  const T = paper * 0.72;
  const dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[y * st + x] < T) dark[y * w + x] = 1;
  return dark;
}

/** Long straight strokes in a bitmap, allowing a slight tilt. Units are points. */
function pixelRules(dark: Uint8Array, w: number, h: number, S: number): Rule[] {
  const W = w / S,
    H = h / S;
  const find = (across: boolean): Rule[] => {
    const N = across ? h : w,
      M = across ? w : h,
      at = (n: number, m: number) => (across ? dark[n * w + m] : dark[m * w + n]);
    const min = (across ? 26 : 14) * S;
    type R = { a: number; b: number; n0: number; n1: number };
    let open: R[] = [];
    const done: R[] = [];
    for (let n = 0; n < N; n++) {
      const next: R[] = [];
      let start = -1,
        last = -9;
      const end = (stop: number) => {
        if (start >= 0 && stop - start >= min) next.push({ a: start, b: stop, n0: n, n1: n });
        start = -1;
      };
      for (let m = 0; m < M; m++)
        if (at(n, m)) {
          if (start < 0) start = m;
          last = m;
        } else if (start >= 0 && m - last > 3) end(last + 1);
      if (start >= 0) end(last + 1);
      const keep: R[] = [];
      for (const o of open) {
        const t = next.find((q) => q.a < o.b + 6 && q.b > o.a - 6);
        if (t) {
          t.a = Math.min(t.a, o.a);
          t.b = Math.max(t.b, o.b);
          t.n0 = Math.min(t.n0, o.n0);
        } else keep.push(o);
      }
      for (const o of keep)
        if (n - o.n1 <= 2) next.push(o);
        else done.push(o);
      open = next;
    }
    done.push(...open);
    return done
      .filter(
        (r) =>
          (r.n1 - r.n0 + 1) / S <= 4 + ((r.b - r.a) / S) * 0.012 && (r.b - r.a) / S < (across ? W : H) * 0.98,
      )
      .map((r) => {
        const c = (r.n0 + r.n1 + 1) / 2 / S,
          wd = Math.min(1.5, (r.n1 - r.n0 + 1) / S);
        return across
          ? { x0: r.a / S, x1: r.b / S, y0: c, y1: c, w: wd, color: '#000000' }
          : { x0: c, x1: c, y0: r.a / S, y1: r.b / S, w: wd, color: '#000000' };
      });
  };
  return [...find(true), ...find(false)];
}

/** Paint table lines white: text recognition reads boxed text far better without the boxes. */
export function eraseRules(pm: any, S: number): number {
  const w = pm.getWidth(),
    h = pm.getHeight(),
    st = pm.getStride(),
    px = pm.getPixels();
  const all = pixelRules(darkness(px, w, h, st), w, h, S);
  const hs = all.filter((r) => r.y0 === r.y1 && r.x1 - r.x0 >= 40);
  // a tall stroke can also be a big letter, so upright lines must meet a horizontal one
  const vs = all.filter(
    (r) =>
      r.x0 === r.x1 &&
      (r.y1 - r.y0 > 70 ||
        hs.some(
          (q) =>
            r.x0 > q.x0 - 4 &&
            r.x0 < q.x1 + 4 &&
            (Math.abs(q.y0 - r.y0) < 5 || Math.abs(q.y0 - r.y1) < 5 || (q.y0 > r.y0 && q.y0 < r.y1)),
        )),
  );
  let n = 0;
  for (const r of [...hs, ...vs]) {
    const p = r.w / 2 + 1.1 + (r.y0 === r.y1 ? r.x1 - r.x0 : r.y1 - r.y0) * 0.003;
    const x0 = Math.max(0, Math.floor((r.x0 - (r.x0 === r.x1 ? p : 1)) * S)),
      x1 = Math.min(w, Math.ceil((r.x1 + (r.x0 === r.x1 ? p : 1)) * S)),
      y0 = Math.max(0, Math.floor((r.y0 - (r.y0 === r.y1 ? p : 1)) * S)),
      y1 = Math.min(h, Math.ceil((r.y1 + (r.y0 === r.y1 ? p : 1)) * S));
    for (let y = y0; y < y1; y++) px.fill(255, y * st + x0, y * st + x1);
    n++;
  }
  return n;
}

/** Find table lines and pictures in the pixels of a scanned page. Text areas are ignored. */
export function scanShapes(page: any, lines: Line[], W: number, H: number): { rules: Rule[]; figs: Pic[] } {
  const S = 2; // 144 dpi
  const pm = page.toPixmap([S, 0, 0, S, 0, 0], GRAY, false, true);
  const w = pm.getWidth(),
    h = pm.getHeight(),
    st = pm.getStride(),
    px = pm.getPixels();
  const dark = darkness(px, w, h, st);
  pm.destroy();

  const all = pixelRules(dark, w, h, S);
  const inText = (r: Rule) =>
    lines.some((l) =>
      r.y0 === r.y1
        ? r.y0 > l.y0 + 1 && r.y0 < l.y1 - 3 && r.x0 >= l.x0 - 2 && r.x1 <= l.x1 + 2
        : r.x0 > l.x0 && r.x0 < l.x1 && r.y0 >= l.y0 - 2 && r.y1 <= l.y1 + 2,
    );
  const rules = all.filter((r) => !inText(r));

  // what is left once text and lines are masked out is pictures, stamps and handwriting
  const C = 4,
    gw = Math.ceil(W / C),
    gh = Math.ceil(H / C);
  const mask = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = Math.max(0, Math.floor(y0 * S)); y < Math.min(h, y1 * S); y++)
      dark.fill(0, y * w + Math.max(0, Math.floor(x0 * S)), y * w + Math.min(w, Math.ceil(x1 * S)));
  };
  for (const l of lines) mask(l.x0 - 3, l.y0 - 2, l.x1 + 3, l.y1 + 3);
  for (const r of rules) mask(r.x0 - 2.5, r.y0 - 2.5, r.x1 + 2.5, r.y1 + 2.5);
  const on = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++)
    for (let gx = 0; gx < gw; gx++) {
      let c = 0;
      for (let y = gy * C * S; y < Math.min(h, (gy + 1) * C * S); y++)
        for (let x = gx * C * S; x < Math.min(w, (gx + 1) * C * S); x++) c += dark[y * w + x];
      if (c >= 5) on[gy * gw + gx] = 1;
    }
  const figs: Pic[] = [];
  const seen = new Uint8Array(gw * gh);
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || seen[i]) continue;
    const q = [i];
    seen[i] = 1;
    let x0 = gw,
      y0 = gh,
      x1 = 0,
      y1 = 0,
      n = 0;
    while (q.length) {
      const k = q.pop()!,
        x = k % gw,
        y = (k / gw) | 0;
      n++;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const X = x + dx,
            Y = y + dy;
          if (X < 0 || Y < 0 || X >= gw || Y >= gh) continue;
          const t = Y * gw + X;
          if (on[t] && !seen[t]) {
            seen[t] = 1;
            q.push(t);
          }
        }
    }
    const fw = (x1 - x0 + 1) * C,
      fh = (y1 - y0 + 1) * C;
    const edge = x0 === 0 || y0 === 0 || x1 >= gw - 1 || y1 >= gh - 1;
    if (n < 14 || fw < 24 || fh < 14 || (edge && Math.min(fw, fh) < 22) || fw * fh > W * H * 0.92) continue;
    figs.push({
      x0: Math.max(0, x0 * C - 1),
      y0: Math.max(0, y0 * C - 1),
      x1: Math.min(W, (x1 + 1) * C + 1),
      y1: Math.min(H, (y1 + 1) * C + 1),
      figure: true,
    });
  }
  return { rules, figs };
}
