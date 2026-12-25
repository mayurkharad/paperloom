/** Markup shared by the on-screen preview and the final PDF, so what you see is what is saved. Units are PDF points. */
export type ElBase = {
  id: string;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
  opacity?: number;
};
export type El = ElBase &
  (
    | {
        type: 'text';
        text: string;
        font: string;
        size: number;
        color: string;
        bold?: boolean;
        italic?: boolean;
        underline?: boolean;
        align?: 'left' | 'center' | 'right';
        bg?: string;
        lineHeight?: number;
        replaces?: { rect: [number, number, number, number]; original: string };
        nowrap?: boolean;
      }
    | { type: 'image'; src: string; kind?: string }
    | { type: 'rect' | 'ellipse'; stroke: string; fill: string; width: number }
    | { type: 'line' | 'arrow'; stroke: string; width: number; flip?: boolean; back?: boolean }
    | { type: 'path'; d: string; vw: number; vh: number; stroke: string; width: number; highlight?: boolean }
    | { type: 'highlight' | 'strike' | 'underline'; color: string }
    | { type: 'tick' | 'cross' | 'dot'; color: string }
  );

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeColor = (c: string) => (/^(#[0-9a-f]{3,8}|transparent|none)$/i.test(c) ? c : '#000000');
const safeFont = (f: string) => f.replace(/[^\p{L}\p{N} _.-]/gu, '');
export const fontStack = (f: string) =>
  `'${safeFont(f)}', ${/courier|mono|consol|menlo/i.test(f) ? "'Courier New', monospace" : /times|georgia|garamond|cambria|serif|roman|palatino|book/i.test(f) ? "'Times New Roman', serif" : 'Arial, Helvetica, sans-serif'}`;

/** Marker strokes darken what is under them, the way ink on paper does, so the words stay crisp. */
export const isMark = (e: El) => e.type === 'highlight' || (e.type === 'path' && !!e.highlight);
export function elStyle(e: El): string {
  return `position:absolute;left:${e.x}pt;top:${e.y}pt;width:${e.w}pt;height:${e.h}pt;${e.rot ? `transform:rotate(${e.rot}deg);` : ''}${e.opacity !== undefined && e.opacity < 1 ? `opacity:${e.opacity};` : ''}`;
}

export function elInner(e: El): string {
  const svg = (body: string, vb = `0 0 ${e.w} ${e.h}`, extra = '') =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" preserveAspectRatio="none" style="display:block;width:100%;height:100%;overflow:visible;${extra}">${body}</svg>`;
  switch (e.type) {
    case 'text':
      return `<div style="font:${e.italic ? 'italic ' : ''}${e.bold ? 700 : 400} ${e.size}pt/${e.lineHeight ?? 1.2} ${esc(fontStack(e.font))};color:${safeColor(e.color)};text-align:${e.align ?? 'left'};white-space:${e.nowrap ? 'pre' : 'pre-wrap'};overflow-wrap:break-word;${e.underline ? 'text-decoration:underline;' : ''}${e.bg && e.bg !== 'transparent' ? `background:${safeColor(e.bg)};` : ''}min-height:100%">${esc(e.text)}</div>`;
    case 'image':
      return `<img src="${esc(e.src)}" style="display:block;width:100%;height:100%;object-fit:fill">`;
    case 'rect': {
      const i = e.width / 2;
      return svg(
        `<rect x="${i}" y="${i}" width="${Math.max(0, e.w - e.width)}" height="${Math.max(0, e.h - e.width)}" fill="${safeColor(e.fill)}" stroke="${e.width ? safeColor(e.stroke) : 'none'}" stroke-width="${e.width}"/>`,
      );
    }
    case 'ellipse':
      return svg(
        `<ellipse cx="${e.w / 2}" cy="${e.h / 2}" rx="${Math.max(0, (e.w - e.width) / 2)}" ry="${Math.max(0, (e.h - e.width) / 2)}" fill="${safeColor(e.fill)}" stroke="${e.width ? safeColor(e.stroke) : 'none'}" stroke-width="${e.width}"/>`,
      );
    case 'line':
    case 'arrow': {
      let a = [0, e.flip ? e.h : 0],
        b = [e.w, e.flip ? 0 : e.h];
      if (e.back) [a, b] = [b, a];
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]),
        L = Math.max(7, e.width * 4);
      const p = (t: number) => `${b[0] - L * Math.cos(ang + t)},${b[1] - L * Math.sin(ang + t)}`;
      const end = e.type === 'arrow' ? [b[0] - L * 0.7 * Math.cos(ang), b[1] - L * 0.7 * Math.sin(ang)] : b;
      return svg(
        `<line x1="${a[0]}" y1="${a[1]}" x2="${end[0]}" y2="${end[1]}" stroke="${safeColor(e.stroke)}" stroke-width="${e.width}" stroke-linecap="${e.type === 'arrow' ? 'butt' : 'round'}"/>${e.type === 'arrow' ? `<polygon points="${b[0]},${b[1]} ${p(0.42)} ${p(-0.42)}" fill="${safeColor(e.stroke)}"/>` : ''}`,
      );
    }
    case 'path':
      return svg(
        `<path d="${e.d.replace(/[^MLQCZ0-9.,\s-]/g, '')}" fill="none" stroke="${safeColor(e.stroke)}" stroke-width="${e.width}" stroke-linecap="round" stroke-linejoin="round"/>`,
        `0 0 ${e.vw} ${e.vh}`,
      );
    case 'highlight':
      return `<div style="width:100%;height:100%;background:${safeColor(e.color)}"></div>`;
    case 'strike':
      return svg(
        `<line x1="0" y1="${e.h * 0.55}" x2="${e.w}" y2="${e.h * 0.55}" stroke="${safeColor(e.color)}" stroke-width="${Math.max(0.8, e.h * 0.07)}"/>`,
      );
    case 'underline':
      return svg(
        `<line x1="0" y1="${e.h * 0.95}" x2="${e.w}" y2="${e.h * 0.95}" stroke="${safeColor(e.color)}" stroke-width="${Math.max(0.8, e.h * 0.07)}"/>`,
      );
    case 'tick':
      return svg(
        `<path d="M8 54 L38 84 L92 18" fill="none" stroke="${safeColor(e.color)}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`,
        '0 0 100 100',
      );
    case 'cross':
      return svg(
        `<path d="M16 16 L84 84 M84 16 L16 84" fill="none" stroke="${safeColor(e.color)}" stroke-width="13" stroke-linecap="round"/>`,
        '0 0 100 100',
      );
    case 'dot':
      return svg(`<circle cx="50" cy="50" r="34" fill="${safeColor(e.color)}"/>`, '0 0 100 100');
  }
}
export const elHtml = (e: El) => `<div style="${elStyle(e)}">${elInner(e)}</div>`;

export type NumberOptions = {
  position: 'tl' | 'tc' | 'tr' | 'bl' | 'bc' | 'br';
  margin: number;
  start: number;
  from: number;
  to: number;
  format: string;
  font: string;
  size: number;
  color: string;
  bold: boolean;
  mirror: boolean;
};
export const numberDefaults: NumberOptions = {
  position: 'bc',
  margin: 28,
  start: 1,
  from: 1,
  to: 0,
  format: '{n}',
  font: 'Arial',
  size: 11,
  color: '#333333',
  bold: false,
  mirror: false,
};
const roman = (n: number) => {
  let r = '';
  for (const [v, s] of [
    [1000, 'm'],
    [900, 'cm'],
    [500, 'd'],
    [400, 'cd'],
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i'],
  ] as [number, string][])
    while (n >= v) {
      r += s;
      n -= v;
    }
  return r;
};
/** Markup for page `index` (0-based) or an empty string if that page is not numbered. */
export function numberHtml(o: NumberOptions, index: number, total: number): string {
  const last = o.to > 0 ? Math.min(o.to, total) : total;
  if (index + 1 < o.from || index + 1 > last) return '';
  const n = o.start + (index + 1 - o.from),
    end = o.start + (last - o.from);
  const label = o.format
    .replace(/\{n\}/g, String(n))
    .replace(/\{N\}/g, String(end))
    .replace(/\{r\}/g, roman(n));
  let h = o.position[1];
  if (o.mirror && h !== 'c' && index % 2 === 1) h = h === 'l' ? 'r' : 'l';
  const align = h === 'l' ? 'left' : h === 'r' ? 'right' : 'center';
  return `<div style="position:absolute;left:${o.margin}pt;right:${o.margin}pt;${o.position[0] === 't' ? 'top' : 'bottom'}:${o.margin}pt;text-align:${align};font:${o.bold ? 700 : 400} ${o.size}pt/1.1 ${esc(fontStack(o.font))};color:${safeColor(o.color)};white-space:pre">${esc(label)}</div>`;
}

export type WatermarkOptions = {
  kind: 'text' | 'image';
  text: string;
  image: string;
  imageRatio: number;
  font: string;
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  opacity: number;
  rotation: number;
  position: string;
  tile: boolean;
  scale: number;
  under: boolean;
  from: number;
  to: number;
};
export const watermarkDefaults: WatermarkOptions = {
  kind: 'text',
  text: 'CONFIDENTIAL',
  image: '',
  imageRatio: 1,
  font: 'Arial',
  size: 60,
  color: '#c0392b',
  bold: true,
  italic: false,
  opacity: 0.25,
  rotation: -45,
  position: 'mc',
  tile: false,
  scale: 40,
  under: false,
  from: 1,
  to: 0,
};
export function watermarkHtml(
  o: WatermarkOptions,
  index: number,
  total: number,
  W: number,
  H: number,
): string {
  if (index + 1 < o.from || (o.to > 0 && index + 1 > Math.min(o.to, total))) return '';
  if (o.kind === 'image' && !o.image) return '';
  const inner =
    o.kind === 'text'
      ? `<div style="font:${o.italic ? 'italic ' : ''}${o.bold ? 700 : 400} ${o.size}pt/1.1 ${esc(fontStack(o.font))};color:${safeColor(o.color)};white-space:pre;text-align:center">${esc(o.text)}</div>`
      : `<img src="${esc(o.image)}" style="display:block;width:${(W * o.scale) / 100}pt">`;
  const one = (style: string) =>
    `<div style="position:absolute;opacity:${o.opacity};${style}">${inner}</div>`;
  if (o.tile) {
    const w =
      o.kind === 'text'
        ? Math.max(90, Math.max(...o.text.split('\n').map((t) => t.length)) * o.size * 0.62)
        : (W * o.scale) / 100;
    const h = o.kind === 'text' ? o.size * 1.2 * o.text.split('\n').length : w / (o.imageRatio || 1);
    const gx = w + 60,
      gy = Math.max(h + 70, Math.abs(Math.sin((o.rotation * Math.PI) / 180)) * w * 0.7 + 50);
    let s = '';
    let r = 0;
    for (let y = -gy / 2; y < H + gy; y += gy, r++)
      for (let x = r % 2 ? -gx / 2 : 0; x < W + gx; x += gx)
        s += one(`left:${x}pt;top:${y}pt;transform:translate(-50%,-50%) rotate(${o.rotation}deg)`);
    return s;
  }
  const [v, h] = o.position;
  const m = 30;
  const left = h === 'l' ? `left:${m}pt` : h === 'r' ? `right:${m}pt` : 'left:50%',
    top = v === 't' ? `top:${m}pt` : v === 'b' ? `bottom:${m}pt` : 'top:50%';
  return one(
    `${left};${top};transform:translate(${h === 'c' ? '-50%' : '0'},${v === 'm' ? '-50%' : '0'}) rotate(${o.rotation}deg)`,
  );
}
