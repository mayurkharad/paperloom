import { hint } from '../../shared/phone';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ArrowUpRight,
  Check,
  Circle,
  Copy,
  Eraser,
  Highlighter,
  ImagePlus,
  Minus,
  MousePointer2,
  PenLine,
  Redo2,
  Square,
  Strikethrough,
  TextCursorInput,
  Trash2,
  Type,
  Underline,
  Undo2,
  X,
  Dot,
  Brush,
} from 'lucide-react';
import type { El } from '../../shared/overlay';
import { engine, plural, uid } from '../api';
import { FontPick } from '../ui/fonts';
import { Button, Colors, cx, Field, Group, IconButton, Num, Segmented, Slider, toast } from '../ui/kit';
import { PageStack, type StackApi } from '../ui/Stack';
import { Frame, Single, type Ctx, type Item } from './core';
import {
  firstStyle,
  fitText,
  Layer,
  remove,
  useBoardKeys,
  useHistory,
  type Board,
  type Mode,
  type Style,
} from './Elements';
import { pickImage } from './options';

/** Pages whose original text was replaced are redrawn without it. */
export function useErased(path: string, els: El[], z: number): Record<number, string> {
  const [urls, set] = useState<Record<number, string>>({});
  const made = useRef<Record<number, { key: string; url: string }>>({});
  const want = useMemo(() => {
    const m: Record<number, number[][]> = {};
    for (const e of els) if (e.type === 'text' && e.replaces) (m[e.page] ??= []).push(e.replaces.rect);
    return m;
  }, [els]);
  const scale = Math.min(4, Math.max(1.5, Math.ceil(z * (devicePixelRatio || 1) * 2) / 2));
  const key = JSON.stringify([want, scale]);
  useEffect(() => {
    let live = true;
    (async () => {
      for (const p of Object.keys(want).map(Number)) {
        const k = JSON.stringify([want[p], scale]);
        if (made.current[p]?.key === k) continue;
        try {
          const png = await engine<Uint8Array>('renderPage', { path, page: p, scale, erase: want[p] });
          if (!live) return;
          const url = URL.createObjectURL(new Blob([png as any], { type: 'image/png' })),
            old = made.current[p]?.url;
          const i = new Image();
          i.src = url;
          await i.decode().catch(() => {});
          made.current[p] = { key: k, url };
          set((u) => ({ ...u, [p]: url }));
          if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
        } catch {
          /* the page keeps its earlier picture */
        }
      }
      for (const p of Object.keys(made.current).map(Number))
        if (!want[p] && live) {
          URL.revokeObjectURL(made.current[p].url);
          delete made.current[p];
          set(({ [p]: _, ...u }) => u);
        }
    })();
    return () => {
      live = false;
    };
  }, [key, path]);
  useEffect(() => () => Object.values(made.current).forEach((m) => URL.revokeObjectURL(m.url)), []);
  return urls;
}

export function useBoard(c: Ctx, f: Item | undefined, first: Mode, place?: Board['place'], keep?: boolean) {
  const h = useHistory<El[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [mode, setModeRaw] = useState<Mode>(first);
  const [style, setStyle] = useState<Style>(firstStyle);
  const stack = useRef<StackApi>(null);
  const setMode = (m: Mode) => {
    setModeRaw(m);
    if (m !== 'select') {
      setSel([]);
      end(null);
    }
  };
  // leaving an empty text box behind removes it
  const end = (id: string | null) => {
    setEditing(id);
    if (id === null)
      h.put((l) =>
        l.some((e) => e.type === 'text' && !e.replaces && !e.text.trim())
          ? l.filter((e) => !(e.type === 'text' && !e.replaces && !e.text.trim()))
          : l,
      );
  };
  const b: Board = {
    els: h.value,
    put: h.put,
    sel: sel.filter((s) => h.value.some((e) => e.id === s)),
    setSel,
    editing,
    setEditing: (id) => (id !== editing || id === null ? end(id) : undefined),
    mode,
    setMode,
    style,
    path: f?.work ?? '',
    sizes: f?.sizes ?? [],
    place,
    keep,
  };
  useBoardKeys(
    c.active,
    b,
    h,
    () => stack.current?.page ?? 0,
    async (file) => {
      const src = await new Promise<string>((ok) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.readAsDataURL(file);
      });
      const i = new Image();
      i.src = src;
      await i.decode();
      drop(src, i.naturalWidth / i.naturalHeight);
    },
  );
  const drop = (src: string, ratio: number, kind?: string) => {
    const p = stack.current?.page ?? 0,
      { w: W, h: H } = b.sizes[p];
    const w = Math.min(W * 0.5, H * 0.4 * ratio, 260);
    const e: El = {
      id: uid(),
      page: p,
      type: 'image',
      src,
      kind,
      x: (W - w) / 2,
      y: (H - w / ratio) / 2,
      w,
      h: w / ratio,
    };
    h.put((l) => [...l, e]);
    setModeRaw('select');
    setSel([e.id]);
  };
  return { b, h, stack, drop, setStyle: (p: Partial<Style>) => setStyle((s) => ({ ...s, ...p })) };
}

const TOOLS: ([Mode, string, React.ReactNode] | null)[] = [
  ['select', 'Select and move', <MousePointer2 size={18} />],
  null,
  ['edit-text', 'Change existing text', <TextCursorInput size={18} />],
  ['text', 'Add text', <Type size={18} />],
  null,
  ['highlight', 'Highlight text', <Highlighter size={18} />],
  ['underline', 'Underline text', <Underline size={18} />],
  ['strike', 'Strike through text', <Strikethrough size={18} />],
  null,
  ['pen', 'Draw', <PenLine size={18} />],
  ['marker', 'Draw with a marker', <Brush size={18} />],
  null,
  ['rect', 'Rectangle', <Square size={18} />],
  ['ellipse', 'Ellipse', <Circle size={18} />],
  ['line', 'Line', <Minus size={18} style={{ transform: 'rotate(-45deg)' }} />],
  ['arrow', 'Arrow', <ArrowUpRight size={18} />],
  null,
  ['tick', 'Tick', <Check size={18} />],
  ['cross', 'Cross', <X size={18} />],
  ['dot', 'Dot', <Dot size={22} />],
  null,
  ['white', 'Cover with white', <Eraser size={18} />],
];
const HINT: Partial<Record<Mode, string>> = {
  select: 'Click something you added to change it. Hold Shift to select several.',
  'edit-text': 'Click any line of text on the page to change it.',
  text: 'Click where the text should start.',
  highlight: 'Drag across the words, or click one.',
  underline: 'Drag across the words, or click one.',
  strike: 'Drag across the words, or click one.',
  pen: 'Draw on the page. Hold Shift for a straight line.',
  marker: 'Draw on the page. Hold Shift for a straight line.',
  rect: 'Drag to draw. Hold Shift for a square.',
  ellipse: 'Drag to draw. Hold Shift for a circle.',
  line: 'Drag to draw. Hold Shift for a straight angle.',
  arrow: 'Drag towards the point of the arrow.',
  tick: 'Click where it should go.',
  cross: 'Click where it should go.',
  dot: 'Click where it should go.',
  white: 'Drag over what you want to cover. To delete private details for good, use Redact PDF.',
};
const MARKS = ['#f5d547', '#8fe3a8', '#8fd0f5', '#f7a8c4', '#f7b267', '#c9b3f5'];

export function Props({
  b,
  setStyle,
  sign,
}: {
  b: Board;
  setStyle: (p: Partial<Style>) => void;
  sign?: boolean;
}) {
  const chosen = b.els.filter((e) => b.sel.includes(e.id));
  const e = chosen.length === 1 ? chosen[0] : null;
  const s = b.style;
  const set = (p: any, key = 'prop') =>
    b.put(
      (l) =>
        l.map((x) => {
          if (!b.sel.includes(x.id)) return x;
          const n: any = { ...x };
          for (const k of Object.keys(p))
            if (k in x || ['opacity', 'bold', 'italic', 'underline', 'align', 'bg', 'rot'].includes(k))
              n[k] = p[k];
          return fitText(n);
        }),
      key + b.sel.join() + Object.keys(p).join(),
    );
  const layer = (top: boolean) =>
    b.put((l) => {
      const mine = l.filter((x) => b.sel.includes(x.id)),
        rest = l.filter((x) => !b.sel.includes(x.id));
      return top ? [...rest, ...mine] : [...mine, ...rest];
    });
  const kinds = new Set(chosen.map((x) => x.type));
  const textual = chosen.length > 0 && chosen.every((x) => x.type === 'text');
  const T = (e && e.type === 'text' ? e : textual ? chosen[0] : null) as Extract<El, { type: 'text' }> | null;
  const textStyle = (
    v: { font: string; size: number; color: string; bold?: boolean; italic?: boolean },
    on: (p: any) => void,
  ) => (
    <Group label="Text">
      <FontPick value={v.font} onChange={(font) => on({ font })} />
      <div className="inline">
        <Num label="Text size" value={v.size} min={3} max={400} onChange={(size) => on({ size })} unit="pt" />
        <button
          type="button"
          className={cx('tb', v.bold && 'on')}
          aria-pressed={!!v.bold}
          aria-label="Bold"
          onClick={() => on({ bold: !v.bold })}
        >
          <b>B</b>
        </button>
        <button
          type="button"
          className={cx('tb', v.italic && 'on')}
          aria-pressed={!!v.italic}
          aria-label="Italic"
          onClick={() => on({ italic: !v.italic })}
        >
          <i>I</i>
        </button>
        {T && (
          <button
            type="button"
            className={cx('tb', T.underline && 'on')}
            aria-pressed={!!T.underline}
            aria-label="Underline"
            onClick={() => on({ underline: !T.underline })}
          >
            <u>U</u>
          </button>
        )}
      </div>
      <Colors label="Text color" value={v.color} onChange={(color) => on({ color })} />
    </Group>
  );
  if (chosen.length)
    return (
      <>
        {T &&
          textStyle(T, (p) => {
            set(p);
            if (!T.replaces) setStyle(p);
          })}
        {T && (
          <Group label="Align">
            <Segmented
              label="Align"
              value={T.align ?? 'left'}
              onChange={(align) => set({ align })}
              options={[
                { value: 'left', label: 'Left' },
                { value: 'center', label: 'Center' },
                { value: 'right', label: 'Right' },
              ]}
            />
          </Group>
        )}
        {T && (
          <Group label="Background">
            <Colors
              label="Text background"
              none
              value={T.bg ?? 'transparent'}
              swatches={['#ffffff', ...MARKS]}
              onChange={(bg) => set({ bg })}
            />
          </Group>
        )}
        {T?.replaces && e && (
          <>
            <p className="fhint">Original: “{T.replaces.original.slice(0, 90)}”</p>
            <Button
              icon={<Undo2 size={15} />}
              onClick={() => {
                b.put((l) => l.filter((x) => x.id !== e.id));
                b.setSel([]);
                b.setEditing(null);
              }}
            >
              Restore original
            </Button>
          </>
        )}
        {['rect', 'ellipse', 'line', 'arrow', 'path'].some((k) => kinds.has(k as any)) && (
          <>
            <Group label="Line color">
              <Colors
                label="Line color"
                value={(chosen.find((x) => 'stroke' in x) as any)?.stroke ?? '#111111'}
                onChange={(stroke) => {
                  set({ stroke });
                  setStyle({ stroke });
                }}
              />
            </Group>
            <Field label="Line width">
              <Slider
                label="Line width"
                value={(chosen.find((x) => 'width' in x) as any)?.width ?? 2}
                min={kinds.has('rect') || kinds.has('ellipse') ? 0 : 0.5}
                max={kinds.has('path') ? 40 : 20}
                step={0.5}
                onChange={(width) => {
                  set({ width });
                  setStyle({ width });
                }}
                show={(v) => `${v} pt`}
              />
            </Field>
          </>
        )}
        {(kinds.has('rect') || kinds.has('ellipse')) && (
          <Group label="Fill">
            <Colors
              label="Fill"
              none
              value={(chosen.find((x) => 'fill' in x) as any)?.fill}
              onChange={(fill) => {
                set({ fill });
                setStyle({ fill });
              }}
            />
          </Group>
        )}
        {['highlight', 'strike', 'underline', 'tick', 'cross', 'dot'].some((k) => kinds.has(k as any)) &&
          !T && (
            <Group label="Color">
              <Colors
                label="Color"
                value={(chosen[0] as any).color ?? '#111111'}
                swatches={kinds.has('highlight') ? MARKS : undefined}
                onChange={(color) => set({ color })}
              />
            </Group>
          )}
        {!kinds.has('highlight') && !sign && (
          <Field label="Opacity">
            <Slider
              label="Opacity"
              value={Math.round((chosen[0].opacity ?? 1) * 100)}
              min={5}
              max={100}
              onChange={(v) => set({ opacity: v / 100 })}
              show={(v) => `${v}%`}
            />
          </Field>
        )}
        <Group label={e ? 'This item' : `${chosen.length} items`}>
          <div className="two">
            <Button
              icon={<Copy size={15} />}
              onClick={() => {
                const n = chosen.map((x) => {
                  const q: any = { ...x, id: uid(), x: x.x + 12, y: x.y + 12 };
                  delete q.replaces;
                  return q as El;
                });
                b.put((l) => [...l, ...n]);
                b.setSel(n.map((x) => x.id));
              }}
            >
              Duplicate
            </Button>
            <Button icon={<Trash2 size={15} />} onClick={() => remove(b)}>
              Delete
            </Button>
            {!sign && (
              <>
                <Button icon={<ArrowUpToLine size={15} />} onClick={() => layer(true)}>
                  To front
                </Button>
                <Button icon={<ArrowDownToLine size={15} />} onClick={() => layer(false)}>
                  To back
                </Button>
              </>
            )}
          </div>
          {b.sizes.length > 1 && !T?.replaces && (
            <Button
              onClick={() => {
                b.put((l) => [
                  ...l,
                  ...b.sizes.flatMap((g, p) =>
                    chosen
                      .filter((x) => x.page !== p)
                      .map((x) => {
                        const o = b.sizes[x.page];
                        return {
                          ...x,
                          id: uid(),
                          page: p,
                          x: x.x + (x.x > o.w / 2 ? g.w - o.w : 0),
                          y: x.y + (x.y > o.h / 2 ? g.h - o.h : 0),
                        } as El;
                      }),
                  ),
                ]);
                toast(`Added to all ${b.sizes.length} pages.`);
              }}
            >
              Put on every page
            </Button>
          )}
        </Group>
      </>
    );
  const m = b.mode;
  return (
    <>
      <p className="tip">{hint(HINT[m] ?? '')}</p>
      {m === 'text' && textStyle(s, setStyle)}
      {(m === 'highlight' || m === 'marker') && (
        <Group label="Color">
          <Colors
            label="Marker color"
            value={s.mark}
            swatches={MARKS}
            onChange={(mark) => setStyle({ mark })}
          />
        </Group>
      )}
      {m === 'marker' && (
        <Field label="Width">
          <Slider
            label="Width"
            value={s.markWidth}
            min={4}
            max={40}
            onChange={(markWidth) => setStyle({ markWidth })}
            show={(v) => `${v} pt`}
          />
        </Field>
      )}
      {m === 'pen' && (
        <>
          <Group label="Color">
            <Colors label="Pen color" value={s.ink} onChange={(ink) => setStyle({ ink })} />
          </Group>
          <Field label="Width">
            <Slider
              label="Width"
              value={s.inkWidth}
              min={0.5}
              max={16}
              step={0.5}
              onChange={(inkWidth) => setStyle({ inkWidth })}
              show={(v) => `${v} pt`}
            />
          </Field>
        </>
      )}
      {['rect', 'ellipse', 'line', 'arrow', 'underline', 'strike'].includes(m) && (
        <Group label="Line color">
          <Colors label="Line color" value={s.stroke} onChange={(stroke) => setStyle({ stroke })} />
        </Group>
      )}
      {['rect', 'ellipse', 'line', 'arrow'].includes(m) && (
        <Field label="Line width">
          <Slider
            label="Line width"
            value={s.width}
            min={0.5}
            max={20}
            step={0.5}
            onChange={(width) => setStyle({ width })}
            show={(v) => `${v} pt`}
          />
        </Field>
      )}
      {(m === 'rect' || m === 'ellipse') && (
        <Group label="Fill">
          <Colors label="Fill" none value={s.fill} onChange={(fill) => setStyle({ fill })} />
        </Group>
      )}
      {['tick', 'cross', 'dot'].includes(m) && (
        <Group label="Color">
          <Colors label="Mark color" value={s.tick} onChange={(tick) => setStyle({ tick })} />
        </Group>
      )}
    </>
  );
}
/** Skip anything invisible, and leave pictures as they are. */
export const finalEls = (els: El[]) =>
  els.filter((e) => !(e.type === 'text' && !e.replaces && !e.text.trim()));

export function Edit({ c }: { c: Ctx }) {
  const f = c.files[0];
  const { b, h, stack, drop, setStyle } = useBoard(c, f, 'edit-text');
  const [z, setZ] = useState(1.3);
  const backs = useErased(b.path, b.els, z);
  const n = finalEls(b.els).length;
  useEffect(() => {
    const t = setInterval(() => {
      const v = stack.current?.zoom;
      if (v && Math.abs(v - z) > 0.05) setZ(v);
    }, 500);
    return () => clearInterval(t);
  }, [z]);
  return (
    <Frame
      c={c}
      why={!n && 'Make a change on the page first.'}
      build={() => ({ elements: finalEls(b.els) })}
      side={
        f?.state === 'ok' && (
          <>
            <Props b={b} setStyle={setStyle} />
            {n > 0 && !b.sel.length && <p className="stat">{plural(n, 'change')} so far.</p>}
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
            backs={backs}
            onBlank={() => {
              b.setSel([]);
              b.setEditing(null);
            }}
            layer={(p, z) => <Layer b={b} page={p} z={z} />}
            bar={
              <div className="ebar" role="toolbar" aria-label="Editing tools">
                {TOOLS.map((t, i) =>
                  t ? (
                    <IconButton
                      key={t[0]}
                      label={t[1]}
                      active={b.mode === t[0]}
                      onClick={() => b.setMode(t[0])}
                    >
                      {t[2]}
                    </IconButton>
                  ) : (
                    <span key={i} className="vsep" />
                  ),
                )}
                <IconButton
                  label="Add an image"
                  onClick={async () => {
                    const r = await pickImage();
                    if (r) drop(r.src, r.ratio);
                  }}
                >
                  <ImagePlus size={18} />
                </IconButton>
                <span className="grow" />
                <IconButton
                  label="Undo"
                  disabled={!h.canUndo}
                  onClick={() => {
                    b.setEditing(null);
                    h.undo();
                  }}
                >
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
