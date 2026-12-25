import { useEffect, useRef, useState } from 'react';
import { drawPage, schedule, usePdf, fileUrl, type Doc } from '../pdf';
import { extOf } from '../../shared/tools';

/** True once the element has been near the visible area. */
export function useNear<T extends HTMLElement>(margin = '300px'): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [near, set] = useState(false);
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => set(e.isIntersecting), { rootMargin: margin });
    if (ref.current) o.observe(ref.current);
    return () => o.disconnect();
  }, [margin]);
  return [ref, near];
}

/** One page drawn to fit a box. Draws only when it comes near the screen and frees its pixels when far away. */
export function PageThumb({
  doc,
  page,
  rotate = 0,
  size,
  w,
  h,
}: {
  doc: Doc | null;
  page: number;
  rotate?: number;
  size: number;
  w?: number;
  h?: number;
}) {
  const [ref, near] = useNear<HTMLDivElement>('500px');
  const canvas = useRef<HTMLCanvasElement>(null);
  const [dim, setDim] = useState<[number, number]>([w || 595, h || 842]);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (w && h) {
      setDim([w, h]);
      return;
    }
    let live = true;
    doc
      ?.getPage(page + 1)
      .then((p) => {
        const v = p.getViewport({ scale: 1 });
        if (live) setDim([v.width, v.height]);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [doc, page, w, h]);
  const k = size / Math.max(dim[0], dim[1]);
  const cw = Math.max(8, dim[0] * k),
    ch = Math.max(8, dim[1] * k);
  useEffect(() => {
    if (!doc || !near) return;
    let live = true;
    const off = schedule(async () => {
      if (live && canvas.current) {
        await drawPage(doc, page, canvas.current, cw, 0, () => live, cw < 60 ? 3 : cw < 170 ? 1.8 : 1).catch(
          () => {},
        );
        if (live) setDrawn(true);
      }
    });
    return () => {
      live = false;
      off();
    };
  }, [doc, page, near, cw]);
  const turn = ((rotate % 360) + 360) % 360,
    side = turn % 180 !== 0;
  return (
    <div ref={ref} className="pthumb" style={{ width: side ? ch : cw, height: side ? cw : ch }}>
      <canvas
        ref={canvas}
        style={{
          width: cw,
          height: ch,
          transform: `translate(-50%,-50%) rotate(${turn}deg)`,
          opacity: drawn ? 1 : 0,
        }}
      />
    </div>
  );
}

const LETTER: Record<string, string> = {
  doc: 'W',
  docx: 'W',
  docm: 'W',
  dotx: 'W',
  odt: 'W',
  rtf: 'W',
  txt: 'T',
  ppt: 'P',
  pptx: 'P',
  pptm: 'P',
  ppsx: 'P',
  odp: 'P',
  xls: 'X',
  xlsx: 'X',
  xlsm: 'X',
  ods: 'X',
  csv: 'X',
  html: '<>',
  htm: '<>',
  md: '#',
};
/** First page, picture, or a labelled sheet for any file. */
export function FileThumb({
  path,
  password,
  size,
  rotate = 0,
  locked,
}: {
  path: string;
  password?: string;
  size: number;
  rotate?: number;
  locked?: boolean;
}) {
  const ext = extOf(path);
  const [bad, setBad] = useState(false);
  const { doc, error } = usePdf(ext === 'pdf' && !locked ? path : undefined, password);
  if (ext === 'pdf' && !locked && !error) return <PageThumb doc={doc} page={0} size={size} rotate={rotate} />;
  if (/^(jpe?g|png|webp|gif|bmp|avif|svg)$/.test(ext) && !bad)
    return (
      <img
        className="ithumb"
        src={fileUrl(path)}
        alt=""
        draggable={false}
        style={{
          width: ext === 'svg' ? size * 0.95 : undefined,
          maxWidth: size * 0.95,
          maxHeight: size,
          transform: rotate ? `rotate(${rotate}deg)` : undefined,
        }}
        onError={() => setBad(true)}
      />
    );
  return (
    <div
      className={`sthumb x-${LETTER[ext] ?? 'f'}`}
      style={{
        width: size * 0.72,
        height: size,
        fontSize: size * 0.24,
        transform: rotate ? `rotate(${rotate}deg)` : undefined,
      }}
    >
      <b>{LETTER[ext] ?? ''}</b>
      <i>{locked ? 'Locked' : ext.toUpperCase()}</i>
    </div>
  );
}
