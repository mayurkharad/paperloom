import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { elInner, elStyle, fontStack, isMark, type El } from '../../shared/overlay';
import { engine, uid } from '../api';
import { useCommand } from '../context';
import { baselineOf, textWidth } from '../ui/fonts';
import { cx } from '../ui/kit';
import { Ink, PT } from '../ui/Stack';

/** Undo history that joins quick changes of the same kind into one step. */
export function useHistory<T>(first: T) {
  const [h, set] = useState<{ all: T[]; at: number; key: string; time: number }>({
    all: [first],
    at: 0,
    key: '',
    time: 0,
  });
  const put = useCallback(
    (next: T | ((v: T) => T), key = '') =>
      set((h) => {
        const v = typeof next === 'function' ? (next as any)(h.all[h.at]) : next;
        if (v === h.all[h.at]) return h;
        const now = Date.now();
        if (key && key === h.key && now - h.time < 900)
          return { all: [...h.all.slice(0, h.at), v], at: h.at, key, time: now };
        const all = [...h.all.slice(0, h.at + 1), v].slice(-120);
        return { all, at: all.length - 1, key, time: now };
      }),
    [],
  );
  const go = (d: number) => set((h) => (h.all[h.at + d] === undefined ? h : { ...h, at: h.at + d, key: '' }));
  return {
    value: h.all[h.at],
    put,
    undo: () => go(-1),
    redo: () => go(1),
    canUndo: h.at > 0,
    canRedo: h.at < h.all.length - 1,
  };
}

export type Mode =
  | 'select'
  | 'edit-text'
  | 'text'
  | 'pen'
  | 'marker'
  | 'highlight'
  | 'underline'
  | 'strike'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'white'
  | 'tick'
  | 'cross'
  | 'dot'
  | 'place';
export type TextLine = {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  base: number;
  size: number;
  font: string;
  bold: boolean;
  italic: boolean;
  color: string;
  scan: boolean;
  xs: number[];
  xe: number[];
  erase: [number, number, number, number];
};
export type Style = {
  font: string;
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  stroke: string;
  fill: string;
  width: number;
  ink: string;
  inkWidth: number;
  mark: string;
  markWidth: number;
  tick: string;
};
export const firstStyle: Style = {
  font: 'Arial',
  size: 14,
  color: '#111111',
  bold: false,
  italic: false,
  stroke: '#c0392b',
  fill: 'transparent',
  width: 2,
  ink: '#1f5fbf',
  inkWidth: 2,
  mark: '#f5d547',
  markWidth: 14,
  tick: '#111111',
};

const caches = new Map<string, Promise<TextLine[]>>();
const linesOf = (path: string, page: number) => {
  const k = `${path}|${page}`;
  if (!caches.has(k)) {
    if (caches.size > 400) caches.clear();
    caches.set(
      k,
      engine<TextLine[]>('editableText', { path, page }).catch(() => []),
    );
  }
  return caches.get(k)!;
};
export function useLines(path: string, page: number, on: boolean): TextLine[] {
  const [l, set] = useState<TextLine[]>([]);
  useEffect(() => {
    if (!on) return;
    let live = true;
    linesOf(path, page).then((x) => live && set(x));
    return () => {
      live = false;
    };
  }, [path, page, on]);
  return l;
}

const lineHeightOf = (e: Extract<El, { type: 'text' }>) => e.lineHeight ?? 1.2;
export function fitText(e: El): El {
  if (e.type !== 'text' || !e.nowrap) return e;
  return {
    ...e,
    w: Math.max(4, textWidth(e.text || ' ', fontStack(e.font), e.size, e.bold, e.italic) + 1),
    h: Math.max(1, e.text.split('\n').length) * e.size * lineHeightOf(e),
  };
}

function View({
  e,
  editing,
  onText,
  onDown,
  onOpen,
}: {
  e: El;
  editing: boolean;
  onText: (id: string, text: string, h: number) => void;
  onDown: (ev: React.PointerEvent, e: El) => void;
  onOpen: (e: El) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const html = elInner(e);
  useLayoutEffect(() => {
    ref.current!.style.cssText = `${elStyle(e)}cursor:${editing ? 'text' : 'move'};`;
  });
  useLayoutEffect(() => {
    const el = ref.current!;
    if (!editing) {
      el.innerHTML = html;
      return;
    }
    const cur = el.firstElementChild as HTMLElement | null;
    if (cur?.isContentEditable) {
      const t = document.createElement('div');
      t.innerHTML = html;
      cur.style.cssText = (t.firstElementChild as HTMLElement).style.cssText + ';outline:none;min-width:2pt;';
      return;
    }
    el.innerHTML = html;
    const box = el.firstElementChild as HTMLElement;
    box.contentEditable = 'plaintext-only';
    box.spellcheck = false;
    box.style.outline = 'none';
    box.style.minWidth = '2pt';
    box.setAttribute('role', 'textbox');
    box.setAttribute('aria-label', 'Text');
    box.focus();
    const r = document.createRange();
    r.selectNodeContents(box);
    if (e.type === 'text' && e.replaces) r.collapse(false);
    const s = getSelection()!;
    s.removeAllRanges();
    s.addRange(r);
    box.oninput = () => {
      const t = box.innerText.replace(/\n$/, '');
      box.style.minHeight = '0';
      const h = box.scrollHeight / PT;
      box.style.minHeight = '100%';
      onText(e.id, t, h);
    };
  }, [html, editing]);
  return (
    <div
      ref={ref}
      data-el={e.id}
      onPointerDown={(ev) => {
        if (editing) {
          ev.stopPropagation();
          return;
        }
        onDown(ev, e);
      }}
      onDoubleClick={() => onOpen(e)}
    />
  );
}

const HANDLES = [
  ['nw', -1, -1],
  ['n', 0, -1],
  ['ne', 1, -1],
  ['e', 1, 0],
  ['se', 1, 1],
  ['s', 0, 1],
  ['sw', -1, 1],
  ['w', -1, 0],
] as const;
const rad = (d = 0) => (d * Math.PI) / 180;
const ends = (e: any): [number, number][] => {
  const a: [number, number] = [e.x, e.y + (e.flip ? e.h : 0)],
    b: [number, number] = [e.x + e.w, e.y + (e.flip ? 0 : e.h)];
  return e.back ? [b, a] : [a, b];
};
const lineBox = (a: number[], b: number[]) => {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  return {
    x: Math.min(a[0], b[0]),
    y: Math.min(a[1], b[1]),
    w: Math.max(0.1, Math.abs(dx)),
    h: Math.max(0.1, Math.abs(dy)),
    flip: dx >= 0 !== dy >= 0,
    back: dx < 0,
  };
};
export const isLine = (e: El) => e.type === 'line' || e.type === 'arrow';

/** Smooth a hand-drawn stroke into curves. */
export function smooth(p: [number, number][]): string {
  if (p.length < 3)
    return `M${p[0].map((n) => n.toFixed(2))} L${(p[1] ?? [p[0][0] + 0.1, p[0][1]]).map((n) => n.toFixed(2))}`;
  let d = `M${p[0][0].toFixed(2)},${p[0][1].toFixed(2)}`;
  for (let i = 1; i < p.length - 1; i++)
    d += ` Q${p[i][0].toFixed(2)},${p[i][1].toFixed(2)} ${((p[i][0] + p[i + 1][0]) / 2).toFixed(2)},${((p[i][1] + p[i + 1][1]) / 2).toFixed(2)}`;
  const l = p[p.length - 1];
  return `${d} L${l[0].toFixed(2)},${l[1].toFixed(2)}`;
}

export type Board = {
  els: El[];
  put: (f: (l: El[]) => El[], key?: string) => void;
  sel: string[];
  setSel: (s: string[]) => void;
  editing: string | null;
  setEditing: (id: string | null) => void;
  mode: Mode;
  setMode: (m: Mode) => void;
  style: Style;
  path: string;
  sizes: { w: number; h: number }[];
  place?: () => Omit<Extract<El, { type: 'image' }>, 'page' | 'x' | 'y' | 'id'> | null;
  keep?: boolean;
  locked?: (e: El) => boolean;
};

/** Everything a person can do on top of one page. Coordinates are PDF points from the page's top-left. */
export function Layer({ b, page, z }: { b: Board; page: number; z: number }) {
  const { w: W, h: H } = b.sizes[page];
  const root = useRef<HTMLDivElement>(null);
  const marks = ['highlight', 'underline', 'strike'].includes(b.mode);
  const lines = useLines(b.path, page, b.mode === 'edit-text' || marks);
  const [draft, setDraft] = useState<El[]>([]);
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const mine = b.els.filter((e) => e.page === page);
  const at = (ev: { clientX: number; clientY: number }): [number, number] => {
    const r = root.current!.getBoundingClientRect();
    return [(ev.clientX - r.left) / z, (ev.clientY - r.top) / z];
  };
  const change = (id: string, p: any, key?: string) =>
    b.put((l) => l.map((e) => (e.id === id ? fitText({ ...e, ...p } as El) : e)), key);
  const follow = (
    ev: React.PointerEvent,
    move: (m: PointerEvent) => void,
    up?: (m: PointerEvent) => void,
  ) => {
    const id = ev.pointerId;
    const mv = (m: PointerEvent) => {
      if (m.pointerId === id) move(m);
    };
    const end = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      up?.(m);
    };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  };

  const down = (ev: React.PointerEvent, e: El) => {
    if (ev.button !== 0 || (b.mode !== 'select' && b.mode !== 'edit-text')) return;
    ev.preventDefault();
    ev.stopPropagation();
    (document.activeElement as HTMLElement | null)?.blur?.();
    b.setEditing(null);
    let ids = b.sel.includes(e.id) ? b.sel : ev.shiftKey ? [...b.sel, e.id] : [e.id];
    if (ev.shiftKey && b.sel.includes(e.id)) ids = b.sel.filter((x) => x !== e.id);
    b.setSel(ids);
    if (!ids.length) return;
    const start = at(ev),
      from = new Map(b.els.filter((x) => ids.includes(x.id)).map((x) => [x.id, x]));
    const all = [...from.values()].filter((x) => x.page === page);
    const bx = [
      Math.min(...all.map((x) => x.x)),
      Math.min(...all.map((x) => x.y)),
      Math.max(...all.map((x) => x.x + x.w)),
      Math.max(...all.map((x) => x.y + x.h)),
    ];
    const others = b.els.filter((x) => x.page === page && !ids.includes(x.id));
    const xs = [W / 2, ...others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w])],
      ys = [H / 2, ...others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h])];
    const key = `move${uid()}`;
    let moved = false;
    follow(
      ev,
      (m) => {
        const p = at(m);
        let dx = p[0] - start[0],
          dy = p[1] - start[1];
        if (!moved && Math.hypot(dx, dy) * z < 3) return;
        moved = true;
        if (m.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        const g: { x?: number; y?: number } = {};
        if (!m.altKey) {
          const near = (c: number[], t: number[]) => {
            let best: [number, number] | null = null;
            for (const a of c)
              for (const v of t)
                if (Math.abs(v - a) < 5 / z && (!best || Math.abs(v - a) < Math.abs(best[0])))
                  best = [v - a, v];
            return best;
          };
          const sx = near([bx[0] + dx, (bx[0] + bx[2]) / 2 + dx, bx[2] + dx], xs),
            sy = near([bx[1] + dy, (bx[1] + bx[3]) / 2 + dy, bx[3] + dy], ys);
          if (sx) {
            dx += sx[0];
            g.x = sx[1];
          }
          if (sy) {
            dy += sy[0];
            g.y = sy[1];
          }
        }
        setGuides(g);
        b.put(
          (l) =>
            l.map((x) => {
              const o = from.get(x.id);
              return o ? { ...x, x: o.x + dx, y: o.y + dy } : x;
            }),
          key,
        );
      },
      (m) => {
        setGuides({});
        if (!moved) return;
        // dropped on another page: it belongs there now
        const over = document
          .elementsFromPoint(m.clientX, m.clientY)
          .find((x) => (x as HTMLElement).classList?.contains('sheet')) as HTMLElement | undefined;
        const to = over ? +over.dataset.page! : page;
        if (to !== page) {
          const r = over!.getBoundingClientRect(),
            me = root.current!.getBoundingClientRect();
          const ox = (me.left - r.left) / z,
            oy = (me.top - r.top) / z;
          b.put(
            (l) =>
              l.map((x) =>
                from.has(x.id) && !(x.type === 'text' && x.replaces)
                  ? { ...x, page: to, x: x.x + ox, y: x.y + oy }
                  : x,
              ),
            key,
          );
        }
      },
    );
  };

  const resize = (ev: React.PointerEvent, e: El, hx: number, hy: number) => {
    ev.preventDefault();
    ev.stopPropagation();
    const start = at(ev),
      t = rad(e.rot),
      key = `size${uid()}`,
      corner = hx && hy,
      ratio = e.w / e.h;
    follow(ev, (m) => {
      const p = at(m),
        dx = p[0] - start[0],
        dy = p[1] - start[1];
      const lx = dx * Math.cos(t) + dy * Math.sin(t),
        ly = -dx * Math.sin(t) + dy * Math.cos(t);
      let w = Math.max(3, e.w + hx * lx),
        h = Math.max(3, e.h + hy * ly);
      const lock =
        corner &&
        (e.type === 'text' ||
          (['image', 'tick', 'cross', 'dot'].includes(e.type) ? !m.shiftKey : m.shiftKey));
      if (lock) {
        const k = Math.max(w / e.w, h / e.h);
        w = e.w * k;
        h = w / ratio;
      }
      const cx0 = e.x + e.w / 2,
        cy0 = e.y + e.h / 2,
        ox = (hx * (w - e.w)) / 2,
        oy = (hy * (h - e.h)) / 2;
      const nx = cx0 + ox * Math.cos(t) - oy * Math.sin(t),
        ny = cy0 + ox * Math.sin(t) + oy * Math.cos(t);
      const box: any = { x: nx - w / 2, y: ny - h / 2, w, h };
      if (e.type === 'text') {
        if (corner) box.size = Math.max(3, Math.round(((e.size * w) / e.w) * 10) / 10);
        else {
          box.nowrap = false;
          if (hy === 0) {
            const el = root.current!.querySelector<HTMLElement>(`[data-el="${e.id}"]>div`);
            if (el) {
              el.style.minHeight = '0';
              box.h = Math.max(e.size * 1.2, el.scrollHeight / PT);
              el.style.minHeight = '100%';
              box.y = e.y;
            }
          }
        }
      }
      change(e.id, box, key);
    });
  };
  const turn = (ev: React.PointerEvent, e: El) => {
    ev.preventDefault();
    ev.stopPropagation();
    const key = `turn${uid()}`,
      c = [e.x + e.w / 2, e.y + e.h / 2];
    follow(ev, (m) => {
      const p = at(m);
      let a = (Math.atan2(p[1] - c[1], p[0] - c[0]) * 180) / Math.PI + 90;
      const s = m.shiftKey ? 15 : 90;
      const r = Math.round(a / s) * s;
      if (m.shiftKey || Math.abs(a - r) < 3) a = r;
      change(e.id, { rot: ((Math.round(a) % 360) + 360) % 360 }, key);
    });
  };
  const endpoint = (ev: React.PointerEvent, e: El, i: number) => {
    ev.preventDefault();
    ev.stopPropagation();
    const pts = ends(e),
      key = `end${uid()}`;
    follow(ev, (m) => {
      const p = at(m);
      const o = pts[1 - i];
      if (m.shiftKey) {
        const a = Math.round(Math.atan2(p[1] - o[1], p[0] - o[0]) / (Math.PI / 12)) * (Math.PI / 12),
          d = Math.hypot(p[0] - o[0], p[1] - o[1]);
        p[0] = o[0] + d * Math.cos(a);
        p[1] = o[1] + d * Math.sin(a);
      }
      change(e.id, i ? lineBox(o, p) : lineBox(p, o), key);
    });
  };

  /** Snap a drag to the words underneath, so a highlight follows the text. */
  const over = (a: number[], c: number[]): El[] => {
    const [x0, x1] = [Math.min(a[0], c[0]), Math.max(a[0], c[0])],
      [y0, y1] = [Math.min(a[1], c[1]), Math.max(a[1], c[1])];
    const hit = lines
      .filter((l) => l.y < y1 && l.y + l.h > y0 && l.x < Math.max(x1, x0 + 1) && l.x + l.w > x0)
      .sort((p, q) => p.y - q.y);
    const color = b.mode === 'highlight' ? b.style.mark : b.style.stroke,
      type = b.mode as 'highlight';
    if (!hit.length)
      return x1 - x0 > 3 && y1 - y0 > 3 && b.mode === 'highlight'
        ? [{ id: uid(), page, type, x: x0, y: y0, w: x1 - x0, h: y1 - y0, color }]
        : [];
    const down = c[1] >= a[1],
      s = down ? a : c,
      e = down ? c : a;
    return hit.flatMap((l, i): El[] => {
      const one = hit.length === 1,
        from = one ? x0 : i === 0 ? s[0] : -1e9,
        to = one ? x1 : i === hit.length - 1 ? e[0] : 1e9;
      const ks = l.xs
        .map((_, k) => k)
        .filter((k) => (l.xs[k] + l.xe[k]) / 2 > from && (l.xs[k] + l.xe[k]) / 2 < to);
      if (!ks.length) return [];
      const lx = l.xs[ks[0]],
        rx = l.xe[ks[ks.length - 1]];
      return [{ id: uid(), page, type, x: lx, y: l.y, w: Math.max(2, rx - lx), h: l.h, color }];
    });
  };
  const blank = (ev: React.PointerEvent) => {
    if (ev.button !== 0) return;
    const m0 = b.mode,
      p = at(ev);
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (m0 === 'select' || m0 === 'edit-text') {
      b.setSel([]);
      b.setEditing(null);
      return;
    }
    ev.preventDefault();
    const done = (els: El[], stay = false) => {
      if (!els.length) return;
      b.put((l) => [...l, ...els]);
      if (!stay) {
        b.setMode('select');
        b.setSel(els.map((e) => e.id));
      }
    };
    if (m0 === 'text') {
      const s = b.style,
        stack = fontStack(s.font);
      const e: El = fitText({
        id: uid(),
        page,
        type: 'text',
        text: '',
        font: s.font,
        size: s.size,
        color: s.color,
        bold: s.bold,
        italic: s.italic,
        x: p[0],
        y: p[1] - s.size * (baselineOf(stack, s.bold, s.italic) - 0.35),
        w: 20,
        h: s.size * 1.2,
        nowrap: true,
      });
      b.put((l) => [...l, e]);
      b.setMode('select');
      b.setSel([e.id]);
      b.setEditing(e.id);
      return;
    }
    if (m0 === 'tick' || m0 === 'cross' || m0 === 'dot') {
      const s = 13;
      done(
        [{ id: uid(), page, type: m0, color: b.style.tick, x: p[0] - s / 2, y: p[1] - s / 2, w: s, h: s }],
        true,
      );
      return;
    }
    if (m0 === 'place') {
      const i = b.place?.();
      if (i) {
        const e = {
          ...i,
          id: uid(),
          page,
          x: Math.min(Math.max(0, p[0] - i.w / 2), Math.max(0, W - i.w)),
          y: Math.min(Math.max(0, p[1] - i.h / 2), Math.max(0, H - i.h)),
        } as El;
        done([e], b.keep);
        if (b.keep) b.setSel([]);
      }
      return;
    }
    if (m0 === 'pen' || m0 === 'marker') {
      const pts: [number, number][] = [p];
      const s = b.style,
        hl = m0 === 'marker',
        width = hl ? s.markWidth : s.inkWidth,
        stroke = hl ? s.mark : s.ink;
      const make = (): El => {
        const q = width / 2,
          x = Math.min(...pts.map((t) => t[0])) - q,
          y = Math.min(...pts.map((t) => t[1])) - q,
          w = Math.max(...pts.map((t) => t[0])) + q - x,
          h = Math.max(...pts.map((t) => t[1])) + q - y;
        return {
          id: 'draft',
          page,
          type: 'path',
          d: smooth(pts.map((t) => [t[0] - x, t[1] - y])),
          vw: w,
          vh: h,
          x,
          y,
          w,
          h,
          stroke,
          width,
          highlight: hl,
        };
      };
      setDraft([make()]);
      follow(
        ev,
        (m) => {
          for (const c of m.getCoalescedEvents?.() ?? [m]) {
            const n = at(c),
              l = pts[pts.length - 1];
            if (Math.hypot(n[0] - l[0], n[1] - l[1]) * z > 1.5) {
              if (m.shiftKey) pts.splice(1, pts.length, n);
              else pts.push(n);
            }
          }
          setDraft([make()]);
        },
        () => {
          setDraft([]);
          done([{ ...make(), id: uid() }], true);
        },
      );
      return;
    }
    if (marks) {
      follow(
        ev,
        (m) => setDraft(over(p, at(m)).map((e) => ({ ...e, id: `d${e.x}${e.y}` }))),
        (m) => {
          setDraft([]);
          const c = at(m);
          let l = over(p, c);
          if (!l.length || (Math.abs(c[0] - p[0]) < 2 && Math.abs(c[1] - p[1]) < 2)) {
            const t = lines.find((q) => p[0] >= q.x && p[0] <= q.x + q.w && p[1] >= q.y && p[1] <= q.y + q.h);
            if (t) {
              const k = t.xs.findIndex((_, i) => p[0] <= t.xe[i]);
              let a = k,
                e = k;
              while (a > 0 && t.text[a - 1] !== ' ') a--;
              while (e < t.text.length - 1 && t.text[e + 1] !== ' ') e++;
              if (k >= 0) l = over([t.xs[a], p[1]], [t.xe[e], p[1] + 0.1]);
            }
          }
          done(l, true);
        },
      );
      return;
    }
    const s = b.style;
    const make = (c: number[], shift: boolean): El => {
      if (m0 === 'line' || m0 === 'arrow') {
        if (shift) {
          const a = Math.round(Math.atan2(c[1] - p[1], c[0] - p[0]) / (Math.PI / 12)) * (Math.PI / 12),
            d = Math.hypot(c[0] - p[0], c[1] - p[1]);
          c = [p[0] + d * Math.cos(a), p[1] + d * Math.sin(a)];
        }
        return { id: 'draft', page, type: m0, stroke: s.stroke, width: s.width, ...lineBox(p, c) };
      }
      let w = Math.abs(c[0] - p[0]),
        h = Math.abs(c[1] - p[1]);
      if (shift) w = h = Math.max(w, h);
      const white = m0 === 'white';
      return {
        id: 'draft',
        page,
        type: m0 === 'ellipse' ? 'ellipse' : 'rect',
        stroke: white ? '#ffffff' : s.stroke,
        fill: white ? '#ffffff' : s.fill,
        width: white ? 0 : s.width,
        x: c[0] < p[0] ? p[0] - w : p[0],
        y: c[1] < p[1] ? p[1] - h : p[1],
        w: Math.max(0.5, w),
        h: Math.max(0.5, h),
      };
    };
    follow(
      ev,
      (m) => setDraft([make(at(m), m.shiftKey)]),
      (m) => {
        setDraft([]);
        const c = at(m);
        const tiny = Math.hypot(c[0] - p[0], c[1] - p[1]) < 4;
        done(
          [
            {
              ...make(
                tiny ? (isLine({ type: m0 } as El) ? [p[0] + 90, p[1]] : [p[0] + 110, p[1] + 70]) : c,
                m.shiftKey,
              ),
              id: uid(),
            },
          ],
          m0 === 'white',
        );
      },
    );
  };
  const replace = (l: TextLine) => {
    const old = b.els.find(
      (e) =>
        e.type === 'text' &&
        e.page === page &&
        e.replaces &&
        Math.abs(e.replaces.rect[0] - l.erase[0]) < 0.5 &&
        Math.abs(e.replaces.rect[1] - l.erase[1]) < 0.5,
    );
    if (old) {
      b.setSel([old.id]);
      b.setEditing(old.id);
      return;
    }
    let bg: string | undefined;
    if (l.scan) {
      bg = '#ffffff';
      const c = root.current!.parentElement?.querySelector('canvas');
      try {
        const k = c!.width / W,
          d = c!
            .getContext('2d')!
            .getImageData(Math.max(0, (l.x - 3) * k), Math.max(0, (l.y - 1) * k), 1, 1).data;
        bg = `#${[d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
      } catch {
        /* white is a safe guess */
      }
    }
    const stack = fontStack(l.font),
      text = l.text.replace(/\s+$/, '');
    const wide = textWidth(text, stack, l.size, l.bold, l.italic);
    // a stand-in font can be a little wider or narrower than the original, so match the width of the line
    const size =
      wide > 5 && Math.abs(wide / l.w - 1) > 0.02 && Math.abs(wide / l.w - 1) < 0.25 && !l.scan
        ? Math.round(((l.size * l.w) / wide) * 20) / 20
        : Math.round(l.size * 20) / 20;
    const e = fitText({
      id: uid(),
      page,
      type: 'text',
      text,
      font: l.font,
      size,
      color: l.color,
      bold: l.bold,
      italic: l.italic,
      bg,
      x: l.x,
      y: l.base - size * baselineOf(stack, l.bold, l.italic),
      w: l.w,
      h: size * 1.2,
      nowrap: true,
      replaces: { rect: l.erase, original: text },
    });
    b.put((x) => [...x, e]);
    b.setSel([e.id]);
    b.setEditing(e.id);
  };
  const taken = new Set(
    mine.flatMap((e) =>
      e.type === 'text' && e.replaces && e.text ? [e.replaces.rect.map((n) => n.toFixed(1)).join()] : [],
    ),
  );
  const chosen = mine.filter((e) => b.sel.includes(e.id));
  const onText = (id: string, text: string, h: number) =>
    b.put(
      (l) =>
        l.map((e) =>
          e.id === id && e.type === 'text'
            ? fitText({ ...e, text, h: e.nowrap ? e.h : Math.max(e.size * 1.2, h) })
            : e,
        ),
      `type${id}`,
    );
  return (
    <div className={cx('layer', `m-${b.mode}`)} ref={root} onPointerDown={blank}>
      {[true, false].map((m) => (
        <Ink key={+m} w={W} h={H} z={z} className={m ? 'marks' : undefined}>
          {mine
            .filter((e) => isMark(e) === m)
            .map((e) => (
              <View
                key={e.id}
                e={e}
                editing={b.editing === e.id}
                onText={onText}
                onDown={down}
                onOpen={(x) => {
                  if (x.type === 'text') {
                    b.setSel([x.id]);
                    b.setEditing(x.id);
                  }
                }}
              />
            ))}
          {draft
            .filter((e) => isMark(e) === m)
            .map((e) => (
              <div
                key={e.id}
                style={{ display: 'contents' }}
                dangerouslySetInnerHTML={{ __html: `<div style="${elStyle(e)}">${elInner(e)}</div>` }}
              />
            ))}
        </Ink>
      ))}
      {b.mode === 'edit-text' &&
        lines
          .filter((l) => l.text.trim() && !taken.has(l.erase.map((n) => n.toFixed(1)).join()))
          .map((l, i) => (
            <button
              type="button"
              key={i}
              className="tline"
              aria-label={`Edit “${l.text.slice(0, 60)}”`}
              style={{ left: l.x * z - 2, top: l.y * z - 1, width: l.w * z + 4, height: l.h * z + 2 }}
              onPointerDown={(ev) => ev.stopPropagation()}
              onClick={() => replace(l)}
            />
          ))}
      {chosen.map((e) => (
        <div
          key={e.id}
          className={cx('selbox', b.editing === e.id && 'typing')}
          style={{
            left: e.x * z,
            top: e.y * z,
            width: e.w * z,
            height: e.h * z,
            transform: e.rot ? `rotate(${e.rot}deg)` : undefined,
          }}
        >
          {chosen.length === 1 &&
            b.editing !== e.id &&
            !b.locked?.(e) &&
            (isLine(e) ? (
              ends(e).map((p, i) => (
                <span
                  key={i}
                  className="hd"
                  style={{ left: (p[0] - e.x) * z, top: (p[1] - e.y) * z, cursor: 'crosshair' }}
                  onPointerDown={(ev) => endpoint(ev, e, i)}
                />
              ))
            ) : (
              <>
                {HANDLES.filter(([, hx, hy]) =>
                  e.type === 'text' || ['tick', 'cross', 'dot'].includes(e.type)
                    ? e.type === 'text'
                      ? (hy !== 0 && hx !== 0) || hy === 0
                      : hx && hy
                    : (hx && hy) || (e.w * z > 40 && !hy) || (e.h * z > 40 && !hx),
                ).map(([k, hx, hy]) => (
                  <span
                    key={k}
                    className={`hd ${k}`}
                    style={{ left: `${(hx + 1) * 50}%`, top: `${(hy + 1) * 50}%` }}
                    onPointerDown={(ev) => resize(ev, e, hx, hy)}
                  />
                ))}
                {!['highlight', 'underline', 'strike'].includes(e.type) && (
                  <span className="rot" title="Turn" onPointerDown={(ev) => turn(ev, e)} />
                )}
              </>
            ))}
        </div>
      ))}
      {guides.x !== undefined && <span className="guide v" style={{ left: guides.x * z }} />}
      {guides.y !== undefined && <span className="guide h" style={{ top: guides.y * z }} />}
    </div>
  );
}

let clip: El[] = [];
/** Shortcuts shared by the editor and the signing tool. */
export function useBoardKeys(
  active: boolean,
  b: Board,
  h: { undo: () => void; redo: () => void },
  page: () => number,
  onImage?: (f: File) => void,
) {
  const ref = useRef({ b, h, page, onImage });
  ref.current = { b, h, page, onImage };
  useCommand(active, (c) => {
    if (c === 'undo') {
      ref.current.b.setEditing(null);
      ref.current.h.undo();
      return true;
    }
    if (c === 'redo') {
      ref.current.h.redo();
      return true;
    }
  });
  useEffect(() => {
    if (!active) return;
    const typing = () => {
      const e = document.activeElement as HTMLElement | null;
      return !!e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName));
    };
    const inDialog = () => !!document.querySelector('dialog[open]');
    const key = (e: KeyboardEvent) => {
      const { b } = ref.current;
      if (inDialog()) return;
      if (e.key === 'Escape') {
        if (b.editing) {
          b.setEditing(null);
          (document.activeElement as HTMLElement)?.blur();
        } else if (b.mode !== 'select') b.setMode('select');
        else b.setSel([]);
        return;
      }
      if (typing()) return;
      const mod = e.ctrlKey || e.metaKey;
      if ((e.key === 'Delete' || e.key === 'Backspace') && b.sel.length) {
        e.preventDefault();
        remove(b);
      } else if (/^Arrow/.test(e.key) && b.sel.length) {
        e.preventDefault();
        const d = e.shiftKey ? 10 : 1,
          dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0,
          dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0;
        b.put((l) => l.map((x) => (b.sel.includes(x.id) ? { ...x, x: x.x + dx, y: x.y + dy } : x)), 'nudge');
      } else if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        add(
          b,
          b.els.filter((x) => b.sel.includes(x.id)),
          12,
        );
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        b.setSel(b.els.filter((x) => x.page === ref.current.page()).map((x) => x.id));
      } else if (
        e.key === 'Enter' &&
        b.sel.length === 1 &&
        b.els.find((x) => x.id === b.sel[0])?.type === 'text'
      ) {
        e.preventDefault();
        b.setEditing(b.sel[0]);
      }
    };
    const add = (b: Board, l: El[], by: number, to?: number) => {
      const n = l.map((x) => {
        const c: any = { ...x, id: uid(), x: x.x + by, y: x.y + by, page: to ?? x.page };
        delete c.replaces;
        return c as El;
      });
      if (n.length) {
        b.put((o) => [...o, ...n]);
        b.setSel(n.map((x) => x.id));
      }
    };
    const copy = (e: ClipboardEvent) => {
      const { b } = ref.current;
      if (typing() || !b.sel.length) return;
      clip = b.els.filter((x) => b.sel.includes(x.id));
      e.clipboardData?.setData(
        'text/plain',
        clip
          .map((x) => (x.type === 'text' ? x.text : ''))
          .filter(Boolean)
          .join('\n') || 'Paperloom',
      );
      e.preventDefault();
      if (e.type === 'cut') remove(b);
    };
    const paste = (e: ClipboardEvent) => {
      const { b, page, onImage } = ref.current;
      if (typing() || inDialog()) return;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (f && onImage) {
        onImage(f);
        return;
      }
      const t = e.clipboardData?.getData('text/plain') ?? '';
      if (
        clip.length &&
        (t === 'Paperloom' ||
          t ===
            clip
              .map((x) => (x.type === 'text' ? x.text : ''))
              .filter(Boolean)
              .join('\n'))
      )
        return add(b, clip, 12, page());
      if (t.trim()) {
        const s = b.style,
          p = page(),
          W = b.sizes[p].w;
        const el: El = {
          id: uid(),
          page: p,
          type: 'text',
          text: t.replace(/\r/g, '').slice(0, 5000),
          font: s.font,
          size: s.size,
          color: s.color,
          bold: s.bold,
          italic: s.italic,
          x: W * 0.15,
          y: b.sizes[p].h * 0.2,
          w: W * 0.7,
          h: 20,
          nowrap: !t.includes('\n') && t.length < 60,
        };
        const n = fitText(el);
        b.put((l) => [...l, n]);
        b.setSel([n.id]);
      }
    };
    addEventListener('keydown', key);
    addEventListener('copy', copy);
    addEventListener('cut', copy);
    addEventListener('paste', paste);
    return () => {
      removeEventListener('keydown', key);
      removeEventListener('copy', copy);
      removeEventListener('cut', copy);
      removeEventListener('paste', paste);
    };
  }, [active]);
}
/** Deleting replaced text keeps the original erased; deleting anything else removes it. */
export function remove(b: Board) {
  b.put((l) =>
    l.flatMap((e) =>
      !b.sel.includes(e.id)
        ? [e]
        : e.type === 'text' && e.replaces && e.text
          ? [{ ...e, text: '' }]
          : e.type === 'text' && e.replaces
            ? [e]
            : [],
    ),
  );
  b.setSel([]);
  b.setEditing(null);
}
