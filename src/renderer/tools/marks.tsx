import { hint } from '../../shared/phone';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Crop as CropIcon, Redo2, Scan, Search, Trash2, Undo2, Wand2, X } from 'lucide-react';
import { engine, plural, uid } from '../api';
import { useCommand } from '../context';
import { drawPage, usePdf } from '../pdf';
import {
  Button,
  Choice,
  Colors,
  cx,
  Field,
  Group,
  IconButton,
  Num,
  Segmented,
  Select,
  Toggle,
  toast,
} from '../ui/kit';
import { PageStack, type StackApi } from '../ui/Stack';
import { Frame, Single, type Ctx, type Item } from './core';
import { useHistory, useLines } from './Elements';

type R = [number, number, number, number];
/** Drag on a page to draw a box. */
export function Drawer({
  z,
  w,
  h,
  onDraw,
  children,
  className,
  snap,
}: {
  z: number;
  w: number;
  h: number;
  onDraw: (r: R) => void;
  children?: React.ReactNode;
  className?: string;
  snap?: (r: R) => R;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [d, setD] = useState<R | null>(null);
  const at = (e: { clientX: number; clientY: number }) => {
    const r = root.current!.getBoundingClientRect();
    return [
      Math.min(w, Math.max(0, (e.clientX - r.left) / z)),
      Math.min(h, Math.max(0, (e.clientY - r.top) / z)),
    ];
  };
  const box = (a: number[], c: number[]): R => [
    Math.min(a[0], c[0]),
    Math.min(a[1], c[1]),
    Math.max(a[0], c[0]),
    Math.max(a[1], c[1]),
  ];
  return (
    <div
      ref={root}
      className={cx('layer', className)}
      onPointerDown={(e) => {
        if (e.button || e.target !== root.current) return;
        e.preventDefault();
        (document.activeElement as HTMLElement)?.blur?.();
        const a = at(e);
        e.currentTarget.setPointerCapture(e.pointerId);
        (root.current as any).a = a;
        setD(box(a, a));
      }}
      onPointerMove={(e) => {
        const a = (root.current as any).a;
        if (a) setD(box(a, at(e)));
      }}
      onPointerUp={(e) => {
        const a = (root.current as any).a;
        if (!a) return;
        (root.current as any).a = null;
        const r = box(a, at(e));
        setD(null);
        onDraw(r);
      }}
    >
      {children}
      {d && (
        <span
          className="rubber"
          style={{
            left: (snap ? snap(d) : d)[0] * z,
            top: (snap ? snap(d) : d)[1] * z,
            width: (d[2] - d[0]) * z,
            height: (d[3] - d[1]) * z,
          }}
        />
      )}
    </div>
  );
}

type Area = { id: string; page: number; rect: R; term?: string };
const KINDS: [string, string][] = [
  ['email', 'Email addresses'],
  ['phone', 'Phone numbers'],
  ['card', 'Card numbers'],
  ['iban', 'Bank accounts (IBAN)'],
  ['date', 'Dates'],
];
export function Redact({ c }: { c: Ctx }) {
  const f = c.files[0],
    h = useHistory<Area[]>([]),
    areas = h.value;
  const [q, setQ] = useState(''),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState('');
  const [color, setColor] = useState('#000000'),
    [scrub, setScrub] = useState(true),
    [sure, setSure] = useState(false);
  const [lineMode, setLineMode] = useState<'text' | 'box'>('text');
  const stack = useRef<StackApi>(null);
  useCommand(c.active, (k) => {
    if (k === 'undo') {
      h.undo();
      return true;
    }
    if (k === 'redo') {
      h.redo();
      return true;
    }
  });
  const find = async (terms: string[], patterns: string[] = []) => {
    if (!f) return;
    setBusy(true);
    setMsg('');
    try {
      const r = await engine<{ page: number; rect: R; term: string }[]>('findText', {
        path: f.work,
        terms,
        patterns,
      });
      const has = new Set(areas.map((a) => `${a.page}:${a.rect.map((n) => n.toFixed(1))}`));
      const add = r
        .filter((x) => !has.has(`${x.page}:${x.rect.map((n) => n.toFixed(1))}`))
        .map((x) => ({
          id: uid(),
          page: x.page,
          rect: [x.rect[0] - 0.6, x.rect[1], x.rect[2] + 0.6, x.rect[3]] as R,
          term: x.term,
        }));
      if (add.length) {
        h.put((a) => [...a, ...add]);
        stack.current?.goto(add[0].page, add[0].rect[1]);
      }
      setMsg(
        r.length
          ? `${plural(add.length, 'match', 'matches')} marked${add.length < r.length ? ', the rest were already marked' : ''}.`
          : 'Nothing found. Scanned pages need OCR first.',
      );
    } catch (e: any) {
      setMsg(e.message);
    }
    setBusy(false);
  };
  const words = [...new Set(areas.map((a) => a.term).filter(Boolean))] as string[];
  return (
    <Frame
      c={c}
      why={!areas.length ? 'Mark what should be removed.' : !sure && 'Tick the box above to confirm.'}
      verb={areas.length ? `Redact ${plural(areas.length, 'area')}` : undefined}
      build={() => ({ areas: areas.map(({ page, rect }) => ({ page, rect })), terms: words, color, scrub })}
      foot={
        areas.length > 0 && (
          <Toggle checked={sure} onChange={setSure}>
            I checked every page. This can’t be undone in the new file.
          </Toggle>
        )
      }
      side={
        f?.state === 'ok' && (
          <>
            <Group label="Find words">
              <form
                className="inline"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (q.trim()) find([q.trim()]);
                }}
              >
                <input
                  type="text"
                  aria-label="Words to redact"
                  value={q}
                  placeholder="Name, number…"
                  onChange={(e) => setQ(e.target.value)}
                />
                <IconButton label="Mark every match" type="submit" disabled={!q.trim() || busy}>
                  <Search size={17} />
                </IconButton>
              </form>
            </Group>
            <Group label="Find private details">
              <div className="chips">
                {KINDS.map(([k, n]) => (
                  <button
                    type="button"
                    key={k}
                    className="chip"
                    disabled={busy}
                    onClick={() => find([], [k])}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </Group>
            {msg && (
              <p className="tip" role="status">
                {msg}
              </p>
            )}
            <Group label="Mark by hand">
              <Segmented
                label="Mark by hand"
                value={lineMode}
                onChange={setLineMode}
                options={[
                  { value: 'text', label: 'Text' },
                  { value: 'box', label: 'Any area' },
                ]}
              />
            </Group>
            <Group label="Cover color">
              <Colors
                label="Cover color"
                value={color}
                swatches={['#000000', '#5b6761', '#ffffff']}
                onChange={setColor}
              />
            </Group>
            <Toggle checked={scrub} onChange={setScrub} hint="Author, title, attachments, scripts.">
              Also remove hidden information
            </Toggle>
            {areas.length > 0 && (
              <Group label={`Marked (${areas.length})`}>
                <ul className="marklist">
                  {areas.slice(0, 200).map((a) => (
                    <li key={a.id}>
                      <button type="button" onClick={() => stack.current?.goto(a.page, a.rect[1])}>
                        {a.term ?? 'Area'}
                        <small>Page {a.page + 1}</small>
                      </button>
                      <IconButton label="Unmark" onClick={() => h.put((l) => l.filter((x) => x.id !== a.id))}>
                        <X size={14} />
                      </IconButton>
                    </li>
                  ))}
                </ul>
                <Button kind="ghost" onClick={() => h.put([])}>
                  Clear all
                </Button>
              </Group>
            )}
            <p className="fhint">
              The text and pictures under each mark are deleted from the file, not just covered.
            </p>
          </>
        )
      }
    >
      <Single c={c}>
        {(f) => (
          <PageStack
            ref={stack}
            path={f.work}
            sizes={f.sizes}
            layer={(p, z) => (
              <RedactLayer
                f={f}
                page={p}
                z={z}
                mode={lineMode}
                areas={areas.filter((a) => a.page === p)}
                add={(r) => h.put((l) => [...l, ...r.map((rect) => ({ id: uid(), page: p, rect }))])}
                drop={(id) => h.put((l) => l.filter((x) => x.id !== id))}
              />
            )}
            bar={
              <div className="ebar">
                <span className="ehint">
                  {lineMode === 'text' ? 'Drag across words to mark them' : 'Drag to draw a box'}
                </span>
                <span className="grow" />
                <IconButton label="Undo" disabled={!h.canUndo} onClick={h.undo}>
                  <Undo2 size={18} />
                </IconButton>
                <IconButton label="Redo" disabled={!h.canRedo} onClick={h.redo}>
                  <Redo2 size={18} />
                </IconButton>
              </div>
            }
          />
        )}
      </Single>
    </Frame>
  );
}
function RedactLayer({
  f,
  page,
  z,
  mode,
  areas,
  add,
  drop,
}: {
  f: Item;
  page: number;
  z: number;
  mode: 'text' | 'box';
  areas: Area[];
  add: (r: R[]) => void;
  drop: (id: string) => void;
}) {
  const lines = useLines(f.work, page, mode === 'text');
  const g = f.sizes[page];
  const cut = (r: R): R[] => {
    const hit = lines
      .filter((l) => l.y < r[3] && l.y + l.h > r[1] && l.x < r[2] && l.x + l.w > r[0])
      .sort((a, b) => a.y - b.y);
    return hit.flatMap((l): R[] => {
      const ks = l.xs.map((_, k) => k).filter((k) => l.xe[k] > r[0] && l.xs[k] < r[2]);
      return ks.length ? [[l.xs[ks[0]] - 0.6, l.y, l.xe[ks[ks.length - 1]] + 0.6, l.y + l.h]] : [];
    });
  };
  return (
    <Drawer
      z={z}
      w={g.w}
      h={g.h}
      className={mode === 'text' ? 'm-highlight' : 'm-rect'}
      onDraw={(r) => {
        if (mode === 'text') {
          let t = cut(r);
          if (r[2] - r[0] < 2) {
            const l = lines.find((q) => r[0] >= q.x && r[0] <= q.x + q.w && r[1] >= q.y && r[1] <= q.y + q.h);
            if (l) {
              let a = l.xs.findIndex((_, i) => r[0] <= l.xe[i]),
                e = a;
              while (a > 0 && l.text[a - 1] !== ' ') a--;
              while (e < l.text.length - 1 && l.text[e + 1] !== ' ') e++;
              t = [[l.xs[a] - 0.6, l.y, l.xe[e] + 0.6, l.y + l.h]];
            }
          }
          if (t.length) return add(t);
          if (r[2] - r[0] > 4) toast('No text there. Use “Any area” to cover pictures.');
          return;
        }
        if (r[2] - r[0] > 2 && r[3] - r[1] > 2) add([r]);
      }}
    >
      {areas.map((a) => (
        <button
          type="button"
          key={a.id}
          className="rmark"
          title={hint('Click to unmark')}
          aria-label={`Unmark ${a.term ?? 'area'}`}
          style={{
            left: a.rect[0] * z,
            top: a.rect[1] * z,
            width: (a.rect[2] - a.rect[0]) * z,
            height: (a.rect[3] - a.rect[1]) * z,
          }}
          onClick={() => drop(a.id)}
        />
      ))}
    </Drawer>
  );
}

/** Drag the edges of one crop frame; apply it to one page or all. */
export function Crop({ c }: { c: Ctx }) {
  const f = c.files[0],
    ok = f?.state === 'ok';
  const [rects, setRects] = useState<Record<number, R>>({});
  const [page, setPage] = useState(0);
  const [scope, setScope] = useState<'all' | 'one'>('all');
  const [unit, setUnit] = useState<'mm' | 'in' | 'pt'>('mm');
  const { doc } = usePdf(ok ? f.work : undefined);
  const g = ok ? f.sizes[page] : { w: 1, h: 1 },
    full: R = [0, 0, g.w, g.h],
    r = rects[page] ?? full;
  const U = { mm: 25.4 / 72, in: 1 / 72, pt: 1 }[unit];
  const same = useMemo(
    () => ok && f.sizes.every((s) => Math.abs(s.w - f.sizes[0].w) < 1 && Math.abs(s.h - f.sizes[0].h) < 1),
    [f],
  );
  const set = (n: R) => {
    const v: R = [
      Math.max(0, Math.min(n[0], g.w - 10)),
      Math.max(0, Math.min(n[1], g.h - 10)),
      Math.min(g.w, Math.max(n[2], n[0] + 10)),
      Math.min(g.h, Math.max(n[3], n[1] + 10)),
    ];
    if (scope === 'one') setRects((x) => ({ ...x, [page]: v }));
    else
      setRects(
        Object.fromEntries(
          f.sizes.map((s, i) => [
            i,
            [
              v[0],
              v[1],
              Math.max(v[0] + 10, s.w - (g.w - v[2])),
              Math.max(v[1] + 10, s.h - (g.h - v[3])),
            ] as R,
          ]),
        ),
      );
  };
  const auto = async () => {
    if (!doc) return;
    const out: Record<number, R> = {};
    const pages = scope === 'one' ? [page] : f.sizes.map((_, i) => i);
    for (const i of pages.slice(0, 400)) {
      const cv = document.createElement('canvas');
      await drawPage(doc, i, cv, 500 / Math.min(3, devicePixelRatio));
      const W = cv.width,
        H = cv.height,
        d = cv.getContext('2d')!.getImageData(0, 0, W, H).data;
      const bg = [d[0], d[1], d[2]];
      let x0 = W,
        y0 = H,
        x1 = 0,
        y1 = 0;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const k = (y * W + x) * 4;
          if (Math.abs(d[k] - bg[0]) + Math.abs(d[k + 1] - bg[1]) + Math.abs(d[k + 2] - bg[2]) > 36) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      const s = f.sizes[i],
        kx = s.w / W,
        ky = s.h / H,
        m = 8;
      if (x1 > x0 && y1 > y0)
        out[i] = [
          Math.max(0, x0 * kx - m),
          Math.max(0, y0 * ky - m),
          Math.min(s.w, x1 * kx + m),
          Math.min(s.h, y1 * ky + m),
        ];
    }
    // one frame for every page keeps the document even
    if (scope === 'all' && same) {
      const v = Object.values(out);
      if (v.length) {
        const u: R = [
          Math.min(...v.map((q) => q[0])),
          Math.min(...v.map((q) => q[1])),
          Math.max(...v.map((q) => q[2])),
          Math.max(...v.map((q) => q[3])),
        ];
        setRects(Object.fromEntries(f.sizes.map((_, i) => [i, u])));
      }
    } else setRects((x) => ({ ...x, ...out }));
  };
  const cut = Object.entries(rects).filter(([i, q]) => {
    const s = f.sizes[+i];
    return q[0] > 0.5 || q[1] > 0.5 || q[2] < s.w - 0.5 || q[3] < s.h - 0.5;
  });
  const side = (i: number, v: number) => {
    const n: R = [...r];
    n[i] = i < 2 ? v / U : (i === 2 ? g.w : g.h) - v / U;
    set(n);
  };
  const root = useRef<HTMLDivElement>(null);
  const grab = (e: React.PointerEvent, hx: number, hy: number, z: number) => {
    e.preventDefault();
    e.stopPropagation();
    const s = [e.clientX, e.clientY],
      o = [...r] as R;
    const mv = (m: PointerEvent) => {
      const dx = (m.clientX - s[0]) / z,
        dy = (m.clientY - s[1]) / z;
      if (!hx && !hy) {
        const mx = Math.max(-o[0], Math.min(g.w - o[2], dx)),
          my = Math.max(-o[1], Math.min(g.h - o[3], dy));
        set([o[0] + mx, o[1] + my, o[2] + mx, o[3] + my]);
      } else
        set([
          hx < 0 ? Math.min(o[0] + dx, o[2] - 10) : o[0],
          hy < 0 ? Math.min(o[1] + dy, o[3] - 10) : o[1],
          hx > 0 ? Math.max(o[2] + dx, o[0] + 10) : o[2],
          hy > 0 ? Math.max(o[3] + dy, o[1] + 10) : o[3],
        ]);
    };
    const up = () => {
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', up);
    };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
  };
  return (
    <Frame
      c={c}
      why={!cut.length && 'Drag the edges of the frame.'}
      build={() => ({ rects: Object.fromEntries(cut) })}
      side={
        ok && (
          <>
            <Choice
              label="Apply to"
              value={scope}
              onChange={setScope}
              options={[
                { value: 'all', title: 'All pages' },
                { value: 'one', title: `Only page ${page + 1}` },
              ]}
            />
            <Button icon={<Wand2 size={15} />} onClick={auto}>
              Trim empty margins
            </Button>
            <Group label="Cut from each side">
              <div className="sides">
                {(['Left', 'Top', 'Right', 'Bottom'] as const).map((n, i) => (
                  <label key={n}>
                    <span>{n}</span>
                    <Num
                      label={`${n} margin`}
                      value={
                        +((i < 2 ? r[i] : (i === 2 ? g.w : g.h) - r[i]) * U).toFixed(unit === 'in' ? 2 : 1)
                      }
                      min={0}
                      max={5000}
                      step={unit === 'in' ? 0.1 : 1}
                      onChange={(v) => side(i, v)}
                      unit={unit}
                    />
                  </label>
                ))}
              </div>
              <Segmented
                label="Unit"
                value={unit}
                onChange={setUnit}
                options={[
                  { value: 'mm', label: 'mm' },
                  { value: 'in', label: 'inches' },
                  { value: 'pt', label: 'points' },
                ]}
              />
            </Group>
            <p className="stat">
              New size: {((r[2] - r[0]) * U).toFixed(unit === 'in' ? 2 : 0)} ×{' '}
              {((r[3] - r[1]) * U).toFixed(unit === 'in' ? 2 : 0)} {unit}
            </p>
            {cut.length > 0 && (
              <Button kind="ghost" icon={<Undo2 size={15} />} onClick={() => setRects({})}>
                Reset
              </Button>
            )}
            <p className="fhint">
              Cropping hides the outside of the page. To delete private details, use Redact PDF.
            </p>
          </>
        )
      }
    >
      <Single c={c}>
        {(f) => (
          <PageStack
            path={f.work}
            sizes={f.sizes}
            only={page}
            layer={(_, z) => (
              <div className="layer cropper" ref={root}>
                <span className="shade" style={{ left: 0, top: 0, right: 0, height: r[1] * z }} />
                <span className="shade" style={{ left: 0, bottom: 0, right: 0, height: (g.h - r[3]) * z }} />
                <span
                  className="shade"
                  style={{ left: 0, top: r[1] * z, width: r[0] * z, height: (r[3] - r[1]) * z }}
                />
                <span
                  className="shade"
                  style={{ right: 0, top: r[1] * z, width: (g.w - r[2]) * z, height: (r[3] - r[1]) * z }}
                />
                <div
                  className="cropbox"
                  style={{
                    left: r[0] * z,
                    top: r[1] * z,
                    width: (r[2] - r[0]) * z,
                    height: (r[3] - r[1]) * z,
                  }}
                  onPointerDown={(e) => grab(e, 0, 0, z)}
                >
                  {[
                    [-1, -1],
                    [0, -1],
                    [1, -1],
                    [1, 0],
                    [1, 1],
                    [0, 1],
                    [-1, 1],
                    [-1, 0],
                  ].map(([hx, hy]) => (
                    <span
                      key={`${hx}${hy}`}
                      className={cx('hd big', !hx ? 'n' : !hy ? 'e' : hx === hy ? 'nw' : 'ne')}
                      style={{ left: `${(hx + 1) * 50}%`, top: `${(hy + 1) * 50}%` }}
                      onPointerDown={(e) => grab(e, hx, hy, z)}
                    />
                  ))}
                </div>
              </div>
            )}
            bar={
              <div className="ebar">
                <CropIcon size={17} />
                <span className="ehint">Page</span>
                <Select
                  label="Page"
                  value={page}
                  onChange={(v) => setPage(+v)}
                  options={f.sizes.map((_, i) => ({
                    value: i,
                    label: `${i + 1} of ${f.pages}${cut.some(([k]) => +k === i) ? ' (cropped)' : ''}`,
                  }))}
                />
              </div>
            }
          />
        )}
      </Single>
    </Frame>
  );
}

type Fld = {
  name: string;
  type: string;
  page: number;
  rect: R;
  value: string;
  checked?: boolean;
  options?: string[];
  readOnly?: boolean;
  required?: boolean;
  index: number;
  maxLen?: number;
};
type New = {
  id: string;
  type: 'text' | 'multiline' | 'checkbox' | 'radio' | 'dropdown' | 'signature';
  name: string;
  page: number;
  rect: R;
  options?: string[];
  required?: boolean;
  group?: string;
};
const TYPES: [New['type'], string][] = [
  ['text', 'Text'],
  ['multiline', 'Long text'],
  ['checkbox', 'Checkbox'],
  ['radio', 'Option'],
  ['dropdown', 'Dropdown'],
  ['signature', 'Signature'],
];
export function Forms({ c }: { c: Ctx }) {
  const f = c.files[0],
    ok = f?.state === 'ok';
  const [fields, setFields] = useState<Fld[] | null>(null);
  const [vals, setVals] = useState<Record<string, { value?: string; checked?: boolean }>>({});
  const [mode, setMode] = useState<'fill' | 'build'>('fill');
  const [flat, setFlat] = useState(false);
  const h = useHistory<New[]>([]),
    made = h.value;
  const [type, setType] = useState<New['type']>('text');
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stack = useRef<StackApi>(null);
  useEffect(() => {
    if (!ok) return;
    setFields(null);
    engine<Fld[]>('readFields', { path: f.work })
      .then((l) => {
        setFields(l);
        setMode(l.some((x) => x.type !== 'signature' && x.type !== 'button') ? 'fill' : 'build');
      })
      .catch(() => setFields([]));
  }, [f?.work, ok]);
  useCommand(c.active, (k) => {
    if (mode !== 'build') return false;
    if (k === 'undo') {
      h.undo();
      return true;
    }
    if (k === 'redo') {
      h.redo();
      return true;
    }
  });
  useEffect(() => {
    if (!c.active || !sel) return;
    const k = (e: KeyboardEvent) => {
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')
      ) {
        h.put((l) => l.filter((x) => x.id !== sel));
        setSel(null);
      }
      if (e.key === 'Escape') setSel(null);
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [sel, c.active]);
  const fill = (fields ?? []).filter((x) => x.type !== 'button' && x.type !== 'signature');
  const key = (x: Fld) => `${x.page}:${x.index}`;
  const val = (x: Fld) => vals[key(x)] ?? { value: x.value, checked: x.checked };
  const put = (x: Fld, v: { value?: string; checked?: boolean }) =>
    setVals((o) => {
      const n = { ...o, [key(x)]: v };
      if (x.type === 'radio' && v.checked)
        for (const y of fill)
          if (y.type === 'radio' && y.name === x.name && y !== x) n[key(y)] = { checked: false };
      return n;
    });
  const left = fill.filter(
    (x) =>
      x.required &&
      !x.readOnly &&
      (x.type === 'radio'
        ? !fill.some((y) => y.name === x.name && val(y).checked)
        : x.type === 'checkbox'
          ? !val(x).checked
          : !val(x).value?.trim()),
  );
  const cur = made.find((x) => x.id === sel);
  const patch = (p: Partial<New>, k = 'p') =>
    h.put((l) => l.map((x) => (x.id === sel ? { ...x, ...p } : x)), k + sel + Object.keys(p));
  const detect = async () => {
    setBusy(true);
    try {
      const l = await engine<Omit<New, 'id'>[]>('detectFields', { path: f.work });
      const n = l
        .filter(
          (a) =>
            !made.some(
              (b) =>
                b.page === a.page &&
                Math.abs(b.rect[0] - a.rect[0]) < 3 &&
                Math.abs(b.rect[1] - a.rect[1]) < 3,
            ),
        )
        .map((x) => ({ ...x, id: uid() }));
      if (n.length) {
        h.put((o) => [...o, ...n]);
        stack.current?.goto(n[0].page, n[0].rect[1]);
      }
      toast(
        n.length
          ? `${plural(n.length, 'field')} added. Check them and remove any you don’t need.`
          : 'No blanks or boxes were found. Draw the fields yourself.',
      );
    } catch (e: any) {
      toast(e.message, true);
    }
    setBusy(false);
  };
  const count = Object.keys(vals).length;
  return (
    <Frame
      c={c}
      why={
        mode === 'fill'
          ? !count && !flat && 'Fill in at least one field.'
          : !made.length && 'Add at least one field.'
      }
      verb={mode === 'fill' ? 'Save filled form' : 'Save form'}
      build={() =>
        mode === 'fill'
          ? {
              mode,
              flatten: flat,
              values: Object.entries(vals).map(([k, v]) => {
                const [page, index] = k.split(':').map(Number);
                return { page, index, ...v };
              }),
            }
          : { mode, fields: made.map(({ id: _, ...x }) => x) }
      }
      side={
        ok &&
        fields && (
          <>
            {fill.length > 0 && (
              <Segmented
                label="What to do"
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'fill', label: 'Fill in' },
                  { value: 'build', label: 'Add fields' },
                ]}
              />
            )}
            {mode === 'fill' ? (
              <>
                <p className="tip">
                  {hint('Click a field on the page and type. Tab moves to the next one.')}
                </p>
                <p className="stat">
                  {plural(fill.length, 'field')}
                  {left.length ? `, ${left.length} required still empty` : ''}
                </p>
                {left.length > 0 && (
                  <Button
                    onClick={() => {
                      stack.current?.goto(left[0].page, left[0].rect[1]);
                      setTimeout(
                        () =>
                          document
                            .querySelector<HTMLElement>(`[data-fld="${f.id}:${key(left[0])}"]`)
                            ?.focus(),
                        350,
                      );
                    }}
                  >
                    Go to the next required field
                  </Button>
                )}
                <Toggle checked={flat} onChange={setFlat} hint="The answers become part of the page.">
                  Flatten the form
                </Toggle>
              </>
            ) : (
              <>
                <Button icon={<Wand2 size={15} />} disabled={busy} onClick={detect}>
                  {busy ? 'Looking…' : 'Find blanks automatically'}
                </Button>
                <Group label="Field to add" hint="Drag on the page to place it.">
                  <div className="typegrid">
                    {TYPES.map(([t, n]) => (
                      <button
                        type="button"
                        key={t}
                        className={type === t ? 'on' : ''}
                        aria-pressed={type === t}
                        onClick={() => {
                          setType(t);
                          setSel(null);
                        }}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </Group>
                {cur ? (
                  <>
                    <Field label={cur.type === 'radio' ? 'This option' : 'Name'}>
                      <input type="text" value={cur.name} onChange={(e) => patch({ name: e.target.value })} />
                    </Field>
                    {cur.type === 'radio' && (
                      <Field label="Group" hint="Only one option in a group can be chosen.">
                        <input
                          type="text"
                          value={cur.group ?? ''}
                          onChange={(e) => patch({ group: e.target.value })}
                        />
                      </Field>
                    )}
                    {cur.type === 'dropdown' && (
                      <Field label="Choices, one per line">
                        <textarea
                          rows={4}
                          value={(cur.options ?? []).join('\n')}
                          onChange={(e) => patch({ options: e.target.value.split('\n') })}
                        />
                      </Field>
                    )}
                    {cur.type !== 'signature' && (
                      <Toggle checked={!!cur.required} onChange={(required) => patch({ required })}>
                        Required
                      </Toggle>
                    )}
                    <Button
                      icon={<Trash2 size={15} />}
                      onClick={() => {
                        h.put((l) => l.filter((x) => x.id !== sel));
                        setSel(null);
                      }}
                    >
                      Remove field
                    </Button>
                  </>
                ) : (
                  <p className="stat">{plural(made.length, 'new field')}</p>
                )}
              </>
            )}
          </>
        )
      }
    >
      <Single c={c}>
        {(f) => (
          <PageStack
            ref={stack}
            path={f.work}
            sizes={f.sizes}
            onBlank={() => setSel(null)}
            bar={
              <div className="ebar">
                <Scan size={17} />
                <span className="ehint">
                  {mode === 'fill'
                    ? f.name
                    : `Drag to add: ${TYPES.find((t) => t[0] === type)![1].toLowerCase()}`}
                </span>
                <span className="grow" />
                {mode === 'build' && (
                  <>
                    <IconButton label="Undo" disabled={!h.canUndo} onClick={h.undo}>
                      <Undo2 size={18} />
                    </IconButton>
                    <IconButton label="Redo" disabled={!h.canRedo} onClick={h.redo}>
                      <Redo2 size={18} />
                    </IconButton>
                  </>
                )}
              </div>
            }
            layer={(p, z) =>
              mode === 'fill' ? (
                <div className="layer">
                  {fill
                    .filter((x) => x.page === p)
                    .map((x) => {
                      const v = val(x),
                        st = {
                          left: x.rect[0] * z,
                          top: x.rect[1] * z,
                          width: (x.rect[2] - x.rect[0]) * z,
                          height: (x.rect[3] - x.rect[1]) * z,
                          fontSize: Math.max(7, Math.min(12, (x.rect[3] - x.rect[1]) * 0.62)) * z,
                        };
                      const a = {
                        'data-fld': `${f.id}:${key(x)}`,
                        'aria-label': x.name,
                        title: x.name,
                        disabled: x.readOnly,
                        className: cx('ff', x.required && 'req'),
                      };
                      return x.type === 'checkbox' || x.type === 'radio' ? (
                        <label key={key(x)} className={cx('fc', x.type, v.checked && 'on')} style={st}>
                          <input
                            {...a}
                            type={x.type}
                            name={`${f.id}${x.name}`}
                            checked={!!v.checked}
                            onChange={(e) => put(x, { checked: e.target.checked })}
                          />
                        </label>
                      ) : x.type === 'dropdown' || x.type === 'list' ? (
                        <select
                          key={key(x)}
                          {...a}
                          style={st}
                          value={v.value}
                          onChange={(e) => put(x, { value: e.target.value })}
                        >
                          {!x.options?.includes(v.value ?? '') && <option value={v.value}>{v.value}</option>}
                          {x.options?.map((q) => (
                            <option key={q}>{q}</option>
                          ))}
                        </select>
                      ) : x.type === 'multiline' ? (
                        <textarea
                          key={key(x)}
                          {...a}
                          style={{ ...st, fontSize: 11 * z }}
                          value={v.value ?? ''}
                          onChange={(e) => put(x, { value: e.target.value })}
                        />
                      ) : (
                        <input
                          key={key(x)}
                          {...a}
                          type="text"
                          style={st}
                          maxLength={x.maxLen}
                          value={v.value ?? ''}
                          onChange={(e) => put(x, { value: e.target.value })}
                        />
                      );
                    })}
                </div>
              ) : (
                <Drawer
                  z={z}
                  w={f.sizes[p].w}
                  h={f.sizes[p].h}
                  className="m-rect"
                  onDraw={(r) => {
                    if (sel) {
                      setSel(null);
                      if (r[2] - r[0] < 4) return;
                    }
                    const small = r[2] - r[0] < 6 || r[3] - r[1] < 5,
                      box = type === 'checkbox' || type === 'radio';
                    const n = box ? 13 : 0;
                    const rect: R = box
                      ? [
                          r[0],
                          r[1],
                          r[0] + Math.max(n, Math.min(r[2] - r[0], r[3] - r[1])),
                          r[1] + Math.max(n, Math.min(r[2] - r[0], r[3] - r[1])),
                        ]
                      : small
                        ? [
                            r[0],
                            r[1] - 9,
                            Math.min(f.sizes[p].w, r[0] + 160),
                            r[1] + (type === 'multiline' ? 60 : type === 'signature' ? 36 : 11),
                          ]
                        : r;
                    const k = made.filter((x) => x.type === type).length + 1;
                    const x: New = {
                      id: uid(),
                      type,
                      page: p,
                      rect,
                      name: `${TYPES.find((t) => t[0] === type)![1]} ${k}`,
                      ...(type === 'radio'
                        ? { group: made.filter((m) => m.type === 'radio').pop()?.group ?? 'Choice 1' }
                        : {}),
                      ...(type === 'dropdown' ? { options: ['First choice', 'Second choice'] } : {}),
                    };
                    h.put((l) => [...l, x]);
                    setSel(x.id);
                  }}
                >
                  {(fields ?? [])
                    .filter((x) => x.page === p)
                    .map((x) => (
                      <span
                        key={key(x)}
                        className="oldf"
                        style={{
                          left: x.rect[0] * z,
                          top: x.rect[1] * z,
                          width: (x.rect[2] - x.rect[0]) * z,
                          height: (x.rect[3] - x.rect[1]) * z,
                        }}
                      />
                    ))}
                  {made
                    .filter((x) => x.page === p)
                    .map((x) => (
                      <NewBox
                        key={x.id}
                        x={x}
                        z={z}
                        on={sel === x.id}
                        select={() => setSel(x.id)}
                        move={(rect, k) =>
                          h.put((l) => l.map((y) => (y.id === x.id ? { ...y, rect } : y)), k)
                        }
                      />
                    ))}
                </Drawer>
              )
            }
          />
        )}
      </Single>
    </Frame>
  );
}
function NewBox({
  x,
  z,
  on,
  select,
  move,
}: {
  x: New;
  z: number;
  on: boolean;
  select: () => void;
  move: (r: R, k: string) => void;
}) {
  const grab = (e: React.PointerEvent, size: boolean) => {
    e.preventDefault();
    e.stopPropagation();
    select();
    const s = [e.clientX, e.clientY],
      o = x.rect,
      k = `mv${uid()}`;
    const mv = (m: PointerEvent) => {
      const dx = (m.clientX - s[0]) / z,
        dy = (m.clientY - s[1]) / z;
      if (Math.hypot(dx, dy) * z > 2)
        move(
          size
            ? [o[0], o[1], Math.max(o[0] + 7, o[2] + dx), Math.max(o[1] + 7, o[3] + dy)]
            : [o[0] + dx, o[1] + dy, o[2] + dx, o[3] + dy],
          k,
        );
    };
    const up = () => {
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', up);
    };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
  };
  return (
    <div
      className={cx('newf', x.type, on && 'on')}
      style={{
        left: x.rect[0] * z,
        top: x.rect[1] * z,
        width: (x.rect[2] - x.rect[0]) * z,
        height: (x.rect[3] - x.rect[1]) * z,
      }}
      title={x.name}
      onPointerDown={(e) => grab(e, false)}
    >
      {!['checkbox', 'radio'].includes(x.type) && <span>{x.name}</span>}
      {on && (
        <i className="hd se" style={{ left: '100%', top: '100%' }} onPointerDown={(e) => grab(e, true)} />
      )}
    </div>
  );
}
