import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ChevronDown, ChevronUp, Minus, Plus } from 'lucide-react';
import { drawPage, schedule, usePdf, type Doc } from '../pdf';
import { IconButton } from './kit';
import { usePinch } from './pinch';
import { useNear } from './PageThumb';

export type StackApi = { goto: (page: number, y?: number) => void; zoom: number; page: number };
/** CSS pixels per PDF point when markup is written in points. */
export const PT = 96 / 72;

function Sheet({
  doc,
  index,
  w,
  h,
  z,
  back,
  children,
  className,
}: {
  doc: Doc | null;
  index: number;
  w: number;
  h: number;
  z: number;
  back?: string;
  children?: ReactNode;
  className?: string;
}) {
  const [ref, near] = useNear<HTMLDivElement>('700px');
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!near || !doc || back) return;
    let live = true,
      off = () => {};
    const t = setTimeout(
      () => {
        off = schedule(async () => {
          if (live && canvas.current) {
            await drawPage(doc, index, canvas.current, w * z, 0, () => live).catch(() => {});
            if (live) setReady(true);
          }
        });
      },
      ready ? 140 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
      off();
    };
  }, [near, doc, z, back, index]);
  // a page that scrolled far away gives its memory back
  useEffect(() => {
    if (near) return;
    const t = setTimeout(() => {
      if (canvas.current) canvas.current.width = canvas.current.height = 0;
      setReady(false);
    }, 4000);
    return () => clearTimeout(t);
  }, [near]);
  return (
    <div
      ref={ref}
      className={`sheet ${className ?? ''}`}
      data-page={index}
      style={{ width: w * z, height: h * z }}
    >
      {back ? (
        <img className="sback" src={back} alt="" draggable={false} />
      ) : (
        <canvas ref={canvas} className="sback" />
      )}
      {near && children}
    </div>
  );
}

/** All pages in one scrolling column, each with a layer of controls on top. */
export const PageStack = forwardRef<
  StackApi,
  {
    path: string;
    password?: string;
    sizes: { w: number; h: number }[];
    layer: (page: number, z: number) => ReactNode;
    backs?: Record<number, string>;
    only?: number;
    onPage?: (n: number) => void;
    bar?: ReactNode;
    className?: string;
    onBlank?: () => void;
  }
>(function PageStack({ path, password, sizes, layer, backs, only, onPage, bar, className, onBlank }, api) {
  const { doc } = usePdf(path, password);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [z, setZ] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const [text, setText] = useState('1');
  const list =
    only === undefined
      ? sizes.map((s, i) => ({ ...s, i }))
      : sizes[only]
        ? [{ ...sizes[only], i: only }]
        : [];
  const widest = Math.max(1, ...list.map((s) => s.w));
  const fit = Math.max(0.2, Math.min(1.75, (width - 72) / widest));
  const zoom = z ?? fit;
  useLayoutEffect(() => {
    const o = new ResizeObserver(([e]) => {
      if (e.contentRect.width) setWidth(e.contentRect.width);
    });
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  // keep the same spot in view while zooming
  const spot = useRef<{ page: number; frac: number } | null>(null);
  const setZoom = (n: number | null) => {
    const b = box.current!;
    const mid = b.scrollTop + b.clientHeight / 2;
    for (const el of b.querySelectorAll<HTMLElement>('.sheet'))
      if (el.offsetTop + el.offsetHeight >= mid) {
        spot.current = { page: +el.dataset.page!, frac: (mid - el.offsetTop) / el.offsetHeight };
        break;
      }
    setZ(n === null ? null : Math.min(5, Math.max(0.2, n)));
  };
  useLayoutEffect(() => {
    const s = spot.current,
      b = box.current!;
    if (!s) return;
    const el = b.querySelector<HTMLElement>(`[data-page="${s.page}"]`);
    if (el) b.scrollTop = el.offsetTop + el.offsetHeight * s.frac - b.clientHeight / 2;
    spot.current = null;
  }, [zoom]);
  const goto = useCallback(
    (n: number, y?: number) => {
      const b = box.current,
        el = b?.querySelector<HTMLElement>(`[data-page="${n}"]`);
      if (b && el)
        b.scrollTo({
          top:
            el.offsetTop -
            18 +
            (y === undefined ? 0 : Math.max(0, y * (el.offsetHeight / sizes[n].h) - b.clientHeight / 3)),
          behavior: Math.abs(n - page) > 3 ? 'auto' : 'smooth',
        });
    },
    [sizes, page],
  );
  useImperativeHandle(api, () => ({ goto, zoom, page }), [goto, zoom, page]);
  const scroll = () => {
    const b = box.current!;
    const mid = b.scrollTop + b.clientHeight / 2;
    let best = page;
    for (const el of b.querySelectorAll<HTMLElement>('.sheet'))
      if (el.offsetTop <= mid) best = +el.dataset.page!;
      else break;
    if (best !== page) {
      setPage(best);
      setText(String(best + 1));
      onPage?.(best);
    }
  };
  const zr = useRef(zoom);
  zr.current = zoom;
  useEffect(() => {
    const b = box.current!;
    const f = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoom(zr.current * Math.exp(-Math.sign(e.deltaY) * Math.min(0.18, Math.abs(e.deltaY) / 300)));
      }
    };
    b.addEventListener('wheel', f, { passive: false });
    return () => b.removeEventListener('wheel', f);
  }, []);
  usePinch(box, (k) => setZoom(zr.current * k));
  return (
    <div className={`stackwrap ${className ?? ''}`}>
      {bar}
      <div
        className="stackbox"
        ref={box}
        onScroll={scroll}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('column'))
            onBlank?.();
        }}
      >
        <div className="column">
          {width > 0 &&
            list.map((s) => (
              <Sheet key={s.i} doc={doc} index={s.i} w={s.w} h={s.h} z={zoom} back={backs?.[s.i]}>
                {layer(s.i, zoom)}
              </Sheet>
            ))}
        </div>
      </div>
      <div className="stackbar" role="toolbar" aria-label="Page and zoom">
        {only === undefined && sizes.length > 1 && (
          <>
            <IconButton label="Previous page" disabled={page <= 0} onClick={() => goto(page - 1)}>
              <ChevronUp size={16} />
            </IconButton>
            <IconButton label="Next page" disabled={page >= sizes.length - 1} onClick={() => goto(page + 1)}>
              <ChevronDown size={16} />
            </IconButton>
            <span className="pagebox">
              <input
                aria-label="Page number"
                value={text}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setText(e.target.value)}
                onBlur={() => setText(String(page + 1))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const n = parseInt(text);
                    if (n >= 1 && n <= sizes.length) goto(n - 1);
                  }
                }}
              />{' '}
              of {sizes.length}
            </span>
            <span className="vsep" />
          </>
        )}
        <IconButton label="Zoom out" onClick={() => setZoom(zoom / 1.2)}>
          <Minus size={16} />
        </IconButton>
        <button type="button" className="zoomtext" title="Fit to width" onClick={() => setZoom(null)}>
          {Math.round((zoom / PT) * 100)}%
        </button>
        <IconButton label="Zoom in" onClick={() => setZoom(zoom * 1.2)}>
          <Plus size={16} />
        </IconButton>
      </div>
    </div>
  );
});
/** Shared markup is written in points; this scales it to the screen. */
export const Ink = ({
  w,
  h,
  z,
  html,
  children,
  className,
}: {
  w: number;
  h: number;
  z: number;
  html?: string;
  children?: ReactNode;
  className?: string;
}) =>
  html !== undefined ? (
    <div
      className={`ink ${className ?? ''}`}
      style={{ width: `${w}pt`, height: `${h}pt`, transform: `scale(${z / PT})` }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  ) : (
    <div
      className={`ink ${className ?? ''}`}
      style={{ width: `${w}pt`, height: `${h}pt`, transform: `scale(${z / PT})` }}
    >
      {children}
    </div>
  );
